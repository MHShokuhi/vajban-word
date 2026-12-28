// Builds tgcloud/lib/vajban.js: the vajban engine (packages/vajban/src/index.ts, the same code as the npm package and the
// site) as a plain ES module for Telegram Serverless (a V8 isolate: no npm packages, no filesystem, relative .js imports
// only, and at most 1 MiB per module). Every data file becomes tgcloud/lib/data/<name>.js, its data written as a
// JavaScript literal, cut into pieces (tgcloud/lib/data/<name>_<n>.js, each well under the limit) where it is longer.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const PKG = join(here, "../vajban"), WEB = join(here, "../web"), DICT = join(here, "../textlint-rule-preset-farhangestan/src/dict");
const version = JSON.parse(readFileSync(join(PKG, "package.json"), "utf8")).version;

const DATA = join(here, "tgcloud/lib/data");
rmSync(DATA, { recursive: true, force: true });
mkdirSync(DATA, { recursive: true });
const PIECE = 600_000; // UTF-8 bytes per piece: the module limit is 1 MiB
const made = new Set();
/**
 * Writes `value` as tgcloud/lib/data/<base>.js, a module whose default export is that value written as a JavaScript
 * literal (JSON is one), so the engine's memory holds the parsed data and the module's source only: no second copy as a
 * JSON string to parse. With that copy the first fix of a message went over Telegram Serverless's memory limit (by
 * 1.18.0; 1.16.0 still fit) and the bot answered nothing but /start; without it there is room for 4 to 8 MB more
 * (measured 2026-12-17). A value over the module limit is cut: an array into runs of items, an object into runs of
 * keys, a string into pieces, each its own module (<base>_<n>.js), put back together by <base>.js.
 */
function writeValue(value, base) {
    const text = JSON.stringify(value);
    if (Buffer.byteLength(text) <= PIECE) {
        writeFileSync(join(DATA, `${base}.js`), `export default ${text};\n`);
        return;
    }
    let n = 0;
    const parts = [];
    const part = (v) => {
        const name = `${base}_${n++}`;
        writeValue(v, name);
        parts.push(name);
        return `p${parts.length - 1}`;
    };
    let body;
    if (typeof value === "string") {
        const pieces = [];
        let cur = "", bytes = 0;
        for (const ch of value) {
            // bytes as written in the module, escapes counted, and room for the quotes
            const b = Buffer.byteLength(JSON.stringify(ch)) - 2;
            if (bytes + b > PIECE - 2) { pieces.push(cur); cur = ""; bytes = 0; }
            cur += ch; bytes += b;
        }
        pieces.push(cur);
        body = pieces.map(part).join(" + ");
    } else if (Array.isArray(value)) {
        let cur = [], bytes = 0;
        // runs of items; an item alone over the limit gets a module of its own
        const pieces = [];
        const flush = () => { if (cur.length) pieces.push(part(cur)); cur = []; bytes = 0; };
        for (const item of value) {
            const b = Buffer.byteLength(JSON.stringify(item)) + 1;
            if (b > PIECE) { flush(); pieces.push(`[${part(item)}]`); continue; }
            if (bytes + b > PIECE) flush();
            cur.push(item); bytes += b;
        }
        flush();
        body = `[].concat(${pieces.join(", ")})`;
    } else {
        // runs of keys; a key whose value alone is over the limit gets a module of its own
        const pieces = [];
        let cur = {}, bytes = 0;
        const flush = () => { if (Object.keys(cur).length) pieces.push(part(cur)); cur = {}; bytes = 0; };
        for (const [k, v] of Object.entries(value)) {
            const b = Buffer.byteLength(JSON.stringify(k) + JSON.stringify(v)) + 2;
            if (b > PIECE) { flush(); pieces.push(`{ ${JSON.stringify(k)}: ${part(v)} }`); continue; }
            if (bytes + b > PIECE) flush();
            cur[k] = v; bytes += b;
        }
        flush();
        body = `Object.assign({}, ${pieces.join(", ")})`;
    }
    const imports = parts.map((p, i) => `import p${i} from "./${p}.js";`).join("\n");
    writeFileSync(join(DATA, `${base}.js`), `${imports}\nexport default ${body};\n`);
}

/** tgcloud/lib/data/<name>.js for a JSON file, once; returns its path relative to lib/vajban.js. */
function dataModule(file) {
    // module names: letters, digits and «_» only (Serverless refuses dots, e.g. «alef-madd.0»)
    const name = file.split("/").pop().replace(/\.json$/, "").replace(/[^A-Za-z0-9]/g, "_");
    if (!made.has(name)) {
        made.add(name);
        writeValue(JSON.parse(readFileSync(file, "utf8")), name);
    }
    return `./data/${name}.js`;
}

const edge = {
    name: "vajban-edge",
    setup(b) {
        // the engine and the lexicon inside the bundle; index.ts's lexicon read becomes a no-op
        b.onResolve({ filter: /^\.\/engine\.cjs$/ }, () => ({ path: "engine", namespace: "vajban-edge" }));
        b.onLoad({ filter: /^engine$/, namespace: "vajban-edge" }, () => ({
            resolveDir: join(PKG, "src"),
            contents: `import * as page from "./page";
import lexicon from ${JSON.stringify(join(DICT, "spelling-lexicon.json"))};
page.loadSpellingLexicon(lexicon);
module.exports = { ...page, loadSpellingLexicon() {} };`
        }));
        b.onResolve({ filter: /^node:fs\/promises$/ }, () => ({ path: "fs", namespace: "vajban-edge" }));
        b.onLoad({ filter: /^fs$/, namespace: "vajban-edge" }, () => ({ contents: `export async function readFile() { return "null"; }` }));
        b.onResolve({ filter: /^node:path$/ }, () => ({ path: "path", namespace: "vajban-edge" }));
        b.onLoad({ filter: /^path$/, namespace: "vajban-edge" }, () => ({ contents: `export function join(...p) { return p.join("/"); }` }));
        // 1.30.0: the network for «کتابه من» (1.4 MB) is left out: the bot has a few MB of memory to spare; those words get no card there
        b.onResolve({ filter: /[/\\]kasra\.json$/ }, () => ({ path: join(WEB, "src/shims/empty-lexicon.json") }));
        // every data file (the dictionaries, the models, the lexicon) is a data module beside the bundle
        b.onResolve({ filter: /[/\\]dict[/\\][^/\\]+\.json$/ }, (a) => ({ path: dataModule(a.path.startsWith("/") ? a.path : join(a.resolveDir, a.path)), external: true }));
    }
};

const r = await build({
    entryPoints: [join(PKG, "src/index.ts")],
    outfile: join(here, "tgcloud/lib/vajban.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    charset: "utf8",
    conditions: ["vajban-source"],
    define: { "process.env.NODE_ENV": '"production"', VAJBAN_VERSION: JSON.stringify(version), __dirname: '"/"' },
    alias: { "node:assert": join(WEB, "src/shims/assert.js"), assert: join(WEB, "src/shims/assert.js") },
    plugins: [edge],
    legalComments: "none",
    metafile: true,
    logLevel: "warning"
});
const bytes = Object.values(r.metafile.outputs)[0].bytes;
if (bytes > 1_000_000) throw new Error(`tgcloud/lib/vajban.js is ${bytes} bytes: over the 1 MiB module limit`);
console.log(`tgcloud/lib/vajban.js: ${(bytes / 1e6).toFixed(2)} MB, and ${made.size} data modules (vajban ${version})`);
