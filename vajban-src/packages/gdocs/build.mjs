// Build the engine of the Google Docs add-on into the site (packages/web/dist/gdocs/), so vajban.com serves it:
//   gdocs/engine.js    the checker (window.VajbanEngine: check, version), the npm package's pipeline for the browser
//   gdocs/fonts.js     the sidebar's fonts (Kahroba when built with the key, Vazirmatn) as data URLs
//   gdocs/lexicon.js   the spelling lexicon (window.VAJBAN_LEXICON), a script and not a fetch: no CORS needed
// The site's build (packages/web/build-site.mjs) runs this after its own. The Apps Script files (apps-script/) are
// pasted into script.google.com by hand.
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const WEB = join(here, "..", "web");
const out = join(WEB, "dist", "gdocs");
mkdirSync(out, { recursive: true });
const version = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")).version;

await build({
    entryPoints: [join(here, "src/engine.ts")],
    bundle: true,
    format: "iife",
    globalName: "VajbanEngine",
    platform: "browser",
    target: "es2020",
    minify: true,
    charset: "utf8",
    conditions: ["vajban-source"],
    define: { "process.env.NODE_ENV": '"production"', VAJBAN_VERSION: JSON.stringify(version) },
    alias: { "node:assert": join(WEB, "src/shims/assert.js"), assert: join(WEB, "src/shims/assert.js") },
    plugins: [
        {
            name: "lazy-lexicon",
            setup(b) {
                b.onResolve({ filter: /(?:spelling-lexicon|kasra)\.json$/ }, () => ({ path: join(WEB, "src/shims/empty-lexicon.json") }));
            }
        }
    ],
    legalComments: "eof",
    outfile: join(out, "engine.js"),
    logLevel: "warning"
});
const lexicon = readFileSync(join(here, "..", "textlint-rule-preset-farhangestan", "src", "dict", "spelling-lexicon.json"), "utf8");
// JSON.parse of a string literal is faster to load than the same object as a literal
writeFileSync(join(out, "lexicon.js"), `window.VAJBAN_LEXICON=JSON.parse(${JSON.stringify(JSON.stringify(JSON.parse(lexicon)))});\n`);
// the sidebar's fonts (gdocs/fonts.js), as data URLs, so the sidebar (on Google's domain) needs no cross-origin font
// request: Kahroba, the site's licensed face, when the build has it (dist/kahroba.woff2, decrypted by build-site.mjs
// with FONT_KEY; the owner's licence covers the add-on as part of the one product), and Vazirmatn (OFL) under it
const VZ = join(WEB, "assets", "vazirmatn");
const face = (family, weight, file) =>
    `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(file).toString("base64")}) format("woff2")}`;
let faces = [400, 500, 700].map((w) => face("Vazirmatn", w, join(VZ, `vazirmatn-arabic-${w}.woff2`))).join("");
const kahroba = join(WEB, "dist", "kahroba.woff2");
const hasKahroba = existsSync(kahroba);
if (hasKahroba) faces = face("Kahroba", "100 900", kahroba) + faces;
else console.warn("gdocs/fonts.js: dist/kahroba.woff2 not found, the sidebar falls back to Vazirmatn");
writeFileSync(
    join(out, "fonts.js"),
    `/* Vazirmatn: SIL Open Font License 1.1 (https://vajban.com/fonts/Vazirmatn-OFL.txt).${hasKahroba ? " Kahroba: licensed to vajban.com (fontiran.com); not for any other use." : ""} */\n` +
        `(function(){var s=document.createElement("style");s.textContent=${JSON.stringify(faces)};document.head.appendChild(s);${hasKahroba ? 'document.documentElement.classList.add("kahroba");' : ""}})();\n`
);
// a demo for preview builds (Cloudflare Pages sets CF_PAGES_BRANCH; never on main): /gdocs-demo.html (outside gdocs/, so
// it is not cached for an hour), the sidebar as
// the add-on shows it, beside a sample document it checks and fixes
if (process.env.CF_PAGES_BRANCH && process.env.CF_PAGES_BRANCH !== "main") {
    const sidebar = readFileSync(join(here, "apps-script", "Sidebar.html"), "utf8").replaceAll("https://vajban.com/gdocs/", "/gdocs/");
    const mock = readFileSync(join(here, "src", "demo-mock.js"), "utf8");
    writeFileSync(join(WEB, "dist", "gdocs-demo-sidebar.html"), sidebar.replace("<head>", `<head>\n<script>${mock}</script>`));
    const sample = [
        "من میخواهم این کتابها را بخوانم. این متن اشتباح دارد.",
        "خانه ما در رابطه با این موضوع بسیار بزرگ می باشد.",
        "او 25 سال دارد و دیروزصبح به کتابخانه آمد."
    ];
    writeFileSync(
        join(WEB, "dist", "gdocs-demo.html"),
        `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>واج‌بان در گوگل داکس (نمونه)</title><style>
body{margin:0;display:flex;height:100vh;background:#f0f2f5;font:16px/2 Arial,sans-serif}
#doc{flex:1;overflow:auto;padding:48px}#doc .page{background:#fff;max-width:640px;margin:0 auto;padding:56px;box-shadow:0 1px 3px #0002;min-height:70vh}
iframe{width:300px;border:0;border-right:1px solid #dadce0;background:#fff}
</style></head><body><iframe src="gdocs-demo-sidebar.html?v=${Date.now()}"></iframe><div id="doc"><div class="page" contenteditable="true">${sample.map((x) => `<p>${x}</p>`).join("")}</div></div></body></html>\n`
    );
}
console.log(`gdocs/engine.js and gdocs/lexicon.js written (version ${version})`);
