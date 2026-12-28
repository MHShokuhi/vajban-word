// The site's own page in jsdom, for the parity test: packages/web/index.html without its script tag, and src/app.ts bundled as
// packages/web/build.mjs bundles it, with a hook on `window.__vajban` (only in this bundle, never on the site). The same
// approach as packages/web/test/page-harness.ts, with what the parity test reads: the cards, and «درست‌کن».
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const { JSDOM } = require("jsdom");

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web");
const LEXICON = join(WEB, "..", "textlint-rule-preset-farhangestan", "src", "dict", "spelling-lexicon.json");
const HOOK = `
(window as any).__vajban = {
    check, input, autoBox, setColloquial,
    get messages() { return messages; }, get extras() { return extras; }, get cards() { return cards; }, get reports() { return reports; },
    /** a paste into the box: the typing fixes run on the whole text (pendingAuto "all"), then the check */
    paste(t: string) { input.value = t; pendingAuto = "all"; autoHold = false; return check(); }
};`;

let bundle = null;
function bundleText() {
    bundle ??= build({
        stdin: { contents: readFileSync(join(WEB, "src", "app.ts"), "utf8") + HOOK, resolveDir: join(WEB, "src"), sourcefile: "app.parity.ts", loader: "ts" },
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2020",
        write: false,
        charset: "utf8",
        conditions: ["vajban-source"],
        define: { "process.env.NODE_ENV": '"production"' },
        alias: { "node:assert": join(WEB, "src/shims/assert.js"), assert: join(WEB, "src/shims/assert.js") },
        plugins: [{ name: "lazy-lexicon", setup(b) { b.onResolve({ filter: /spelling-lexicon\.json$/ }, () => ({ path: join(WEB, "src/shims/empty-lexicon.json") })); } }],
        logLevel: "silent"
    }).then((r) => r.outputFiles[0].text);
    return bundle;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The page, with the lexicon loaded (as the site has it a moment after it opens). `autoFix`: the «اصلاح خودکار» checkbox.
 * Settings as the site stores them (localStorage), e.g. { "vajban:plural-mode": "apart" }.
 */
export async function openSite({ autoFix = false, storage = {}, colloquial = false } = {}) {
    const html = "<!doctype html><html><head></head>" + readFileSync(join(WEB, "index.html"), "utf8").replace(/<script src="app\.js"[^>]*><\/script>/, "") + "</html>";
    const dom = new JSDOM(html, { url: "https://vajban.test/", runScripts: "outside-only", pretendToBeVisual: true });
    const w = dom.window;
    const errors = [];
    w.console.error = (...a) => errors.push(a.map(String).join(" "));
    const lexicon = JSON.parse(readFileSync(LEXICON, "utf8"));
    let served;
    const lexiconLoaded = new Promise((r) => (served = r));
    w.fetch = async (u) => (/lexicon/.test(u) ? { ok: true, json: async () => (setTimeout(served, 0), lexicon) } : { ok: false, status: 404 });
    w.vajbanLoad = { done: false, finish() { this.done = true; } };
    w.localStorage.setItem("vajban:auto-fix", autoFix ? "on" : "off");
    for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
    w.document.execCommand = () => false;
    w.eval(await bundleText());
    await lexiconLoaded;
    await sleep(50);
    const v = w.__vajban;
    // «کل متن محاوره‌ای است» → «بله» (the page keeps the answer with its text)
    if (colloquial) v.setColloquial(true);
    const status = () => w.document.getElementById("status").textContent;
    return {
        v,
        errors,
        /** The page's cards for `text`, with «اصلاح خودکار» as opened (the text is not changed when it is off). */
        async cards(text) {
            v.input.value = text;
            if (!(await v.check())) throw new Error("the page's check did not finish");
            return { messages: v.messages, extras: v.extras, cards: v.cards, reports: v.reports };
        },
        /** `text` pasted, then «درست‌کن» pressed (when `applyAll`) and the typing fixes after it: the text in the box after. */
        async fix(text, applyAll = true) {
            if (!(await v.paste(text))) throw new Error("the page's check did not finish");
            if (applyAll && !w.document.getElementById("apply-all").disabled) {
                w.document.getElementById("apply-all").click();
                for (let i = 0; i < 6000 && !/جایگزین شد|دوباره بزنید/.test(status()); i++) await sleep(5);
                if (!/جایگزین شد/.test(status())) throw new Error(`«درست‌کن» did not finish: ${status()}`);
                // what «درست‌کن» uncovers for the typing fixes, the page mends at the next change of the text, and fix() at
                // once (1.24.0, fixText): «آنهـا» ← «آنها» ← «آن‌ها» with the plural set apart
                if (!(await v.paste(v.input.value))) throw new Error("the page's check did not finish");
            }
            return v.input.value;
        },
        close: () => w.close()
    };
}
