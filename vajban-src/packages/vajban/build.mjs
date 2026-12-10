// Build the npm package `vajban` into dist/: the site's rules and pipeline (packages/web/src/lint-setup.ts, the three
// presets and the page's functions in src/page.ts) bundled with esbuild the way the site's build bundles them (the same
// sources, conditions, defines and shims), minified, without source maps. The site's own build is not touched.
//
//   dist/engine.cjs   the engine (loaded on the first check)      dist/index.cjs / index.mjs   the API (CJS, and ESM over it)
//   dist/cli.cjs      the command line                            dist/index.d.cts / .d.mts    the types (types/index.d.ts)
//   dist/data/*.json  the data files, each under its own licence (THIRD_PARTY_NOTICES.md)
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const at = (...p) => join(here, ...p);
const WEB = at("..", "web");
const DICT = at("..", "textlint-rule-preset-farhangestan", "src", "dict");
const pkg = JSON.parse(readFileSync(at("package.json"), "utf8"));
const site = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8"));
// the package gives the results of one version of the site, and carries its number
// the version rule (README): the site and the package share MAJOR.MINOR (the engine); the site's last number counts
// site-only changes, so the package is x.y.0 (or x.y.z for a fix to the package alone)
const mm = (v) => v.split(".").slice(0, 2).join(".");
if (mm(pkg.version) !== mm(site.version)) throw new Error(`package.json version ${pkg.version} and the site's ${site.version} (packages/web) must share MAJOR.MINOR`);

rmSync(at("dist"), { recursive: true, force: true });
mkdirSync(at("dist", "data"), { recursive: true });

// as packages/web/build.mjs: the presets' sources, production, the small node:assert stand-in of the page
const common = {
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    minify: true,
    sourcemap: false,
    // Persian word lists stay UTF-8, not \uXXXX escapes
    charset: "utf8",
    conditions: ["vajban-source"],
    define: { "process.env.NODE_ENV": '"production"', VAJBAN_VERSION: JSON.stringify(pkg.version) },
    alias: { "node:assert": join(WEB, "src/shims/assert.js"), assert: join(WEB, "src/shims/assert.js") },
    legalComments: "eof",
    logLevel: "warning"
};

// The lexicon is loaded as the site loads it: not bundled (the page fetches it, the package reads dist/data), so the
// speller starts empty and index.ts calls loadSpellingLexicon. The other data files stay JSON files beside the code.
const dataFiles = new Set(["spelling-lexicon.json"]);
const data = {
    name: "vajban-data",
    setup(b) {
        b.onResolve({ filter: /spelling-lexicon\.json$/ }, () => ({ path: join(WEB, "src/shims/empty-lexicon.json") }));
        b.onResolve({ filter: /[/\\]dict[/\\][^/\\]+\.json$/ }, (a) => {
            const name = basename(a.path);
            dataFiles.add(name);
            return { path: `./data/${name}`, external: true };
        });
    }
};
const engine = await build({ ...common, entryPoints: [at("src/page.ts")], outfile: at("dist/engine.cjs"), plugins: [data], metafile: true });
await build({ ...common, entryPoints: [at("src/index.ts")], outfile: at("dist/index.cjs"), external: ["./engine.cjs"] });
const cli = await build({ ...common, entryPoints: [at("src/cli.ts")], outfile: at("dist/cli.cjs"), external: ["./index.cjs", "./mcp.cjs"], banner: { js: "#!/usr/bin/env node" }, metafile: true });
await build({ ...common, entryPoints: [at("src/mcp.ts")], outfile: at("dist/mcp.cjs"), external: ["./index.cjs"], banner: { js: "#!/usr/bin/env node" } });

// ESM: the same module (one engine, one queue), its exports named
writeFileSync(
    at("dist/index.mjs"),
    'import vajban from "./index.cjs";\nexport const { check, fix, ocr, ocrFix, ready, editingRules, version } = vajban;\n'
);
const types = readFileSync(at("types/index.d.ts"), "utf8");
writeFileSync(at("dist/index.d.cts"), types);
writeFileSync(at("dist/index.d.mts"), types);

// the data files, without their whitespace
for (const name of dataFiles) writeFileSync(at("dist/data", name), JSON.stringify(JSON.parse(readFileSync(join(DICT, name), "utf8"))));

// the licence, and the notices: the data's (the preset's file) and the npm packages bundled into the code
copyFileSync(at("..", "..", "LICENSE"), at("LICENSE"));
const bundled = new Map();
for (const meta of [engine.metafile, cli.metafile]) {
    for (const input of Object.keys(meta.inputs)) {
        const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
        if (!m || bundled.has(m[1])) continue;
        const dir = join(here, input.slice(0, m.index), "node_modules", m[1]);
        const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        const lic = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license", "license.md", "LICENCE"].map((f) => join(dir, f)).find(existsSync);
        if (!lic) throw new Error(`${m[1]}: no licence file to include in THIRD_PARTY_NOTICES.md`);
        bundled.set(m[1], { version: p.version, license: p.license, text: readFileSync(lic, "utf8").trim() });
    }
}
const notices = readFileSync(at("..", "textlint-rule-preset-farhangestan", "THIRD_PARTY_NOTICES.md"), "utf8")
    .replace(/^# .*\n/, "")
    .replaceAll("`src/dict/", "`dist/data/")
    // (the preset's training sentences are not in this package)
    .replace("، `scripts/ezafe-model/hand-labels*.jsonl` (جمله‌های برچسب‌خورده)", "");
const sorted = [...bundled.entries()].sort(([a], [b]) => a.localeCompare(b));
writeFileSync(
    at("THIRD_PARTY_NOTICES.md"),
    `# Third-party notices / منابع و مجوز داده‌ها

<!-- generated by build.mjs from packages/textlint-rule-preset-farhangestan/THIRD_PARTY_NOTICES.md and the bundled packages -->

This package (vajban) is the engine of vajban.com: its code and rules are under the PolyForm Noncommercial License 1.0.0
(\`LICENSE\`). It includes the data files of textlint-rule-preset-farhangestan, as \`dist/data/*.json\`, each under the
terms below, and the npm packages listed at the end, bundled into \`dist/*.cjs\`, each under its own licence.

## Data

${notices.trim()}

## Bundled npm packages

| Package | Version | Licence |
| --- | --- | --- |
${sorted.map(([n, p]) => `| ${n} | ${p.version} | ${p.license} |`).join("\n")}

${sorted.map(([n, p]) => `### ${n}\n\n\`\`\`\n${p.text}\n\`\`\``).join("\n\n")}
`
);
console.log(`vajban ${pkg.version}: dist/ built (${dataFiles.size} data files, ${bundled.size} bundled packages)`);
