// Builds tgcloud/lib/vajban.js: the vajban engine (packages/vajban/src/index.ts, the same code as the npm package and the
// site) as a plain ES module for Telegram Serverless (a V8 isolate: no npm packages, no filesystem, relative .js imports
// only, and at most 1 MiB per module). Every data file becomes tgcloud/lib/data/<name>.js, which joins string pieces
// (tgcloud/lib/data/<name>_<n>.js, each well under the limit) and parses them.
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
/** tgcloud/lib/data/<name>.js for a JSON file, once; returns its path relative to lib/vajban.js. */
function dataModule(file) {
    // module names: letters, digits and «_» only (Serverless refuses dots, e.g. «alef-madd.0»)
    const name = file.split("/").pop().replace(/\.json$/, "").replace(/[^A-Za-z0-9]/g, "_");
    if (!made.has(name)) {
        made.add(name);
        const text = JSON.stringify(JSON.parse(readFileSync(file, "utf8")));
        const pieces = [];
        let cur = "", bytes = 0;
        for (const ch of text) {
            const b = Buffer.byteLength(ch);
            if (bytes + b > PIECE) { pieces.push(cur); cur = ""; bytes = 0; }
            cur += ch; bytes += b;
        }
        pieces.push(cur);
        pieces.forEach((p, i) => writeFileSync(join(DATA, `${name}_${i}.js`), `export default ${JSON.stringify(p)};\n`));
        const imports = pieces.map((_, i) => `import p${i} from "./${name}_${i}.js";`).join("\n");
        writeFileSync(join(DATA, `${name}.js`), `${imports}\nexport default JSON.parse(${pieces.map((_, i) => `p${i}`).join(" + ")});\n`);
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
