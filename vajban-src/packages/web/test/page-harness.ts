/**
 * The real page in jsdom (1.6.18): index.html without its script tag, and app.ts bundled as the build does, with a hook
 * on `window.__vajban` for the tests (only in this bundle, never on the site). Used by v1618-page-test.ts.
 */
// (node:fs, not fs: the tests' Babel would try to inline these reads)
import * as fs from "node:fs";
import path from "path";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { JSDOM } = require("jsdom");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { build } = require("esbuild");

const WEB = path.resolve(__dirname, "..");
const LEXICON = path.join(WEB, "..", "textlint-rule-preset-farhangestan", "src", "dict", "spelling-lexicon.json");
const KASRA = path.join(path.dirname(LEXICON), "kasra.json");
const HOOK = `
(window as any).__vajban = {
    check, noPingPong, applyFix, undoAuto, setCaret, caret, learn, personal, input,
    get messages() { return messages; }, get extras() { return extras; }, get history() { return history; }, get lastAuto() { return lastAuto; }
};`;

let bundle: Promise<string> | null = null;
function bundleText(): Promise<string> {
    bundle ??= build({
        stdin: { contents: fs.readFileSync(path.join(WEB, "src", "app.ts"), "utf8") + HOOK, resolveDir: path.join(WEB, "src"), sourcefile: "app.test.ts", loader: "ts" },
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2020",
        write: false,
        charset: "utf8",
        conditions: ["vajban-source"],
        define: { "process.env.NODE_ENV": '"production"' },
        alias: { "node:assert": path.join(WEB, "src/shims/assert.js"), assert: path.join(WEB, "src/shims/assert.js") },
        plugins: [{ name: "lazy-lexicon", setup(b: any) { b.onResolve({ filter: /(?:spelling-lexicon|kasra)\.json$/ }, () => ({ path: path.join(WEB, "src/shims/empty-lexicon.json") })); } }],
        logLevel: "silent"
    }).then((r: any) => r.outputFiles[0].text as string);
    return bundle!;
}

export type Msg = { ruleId: string; message: string; range: [number, number]; fix?: { range: [number, number]; text: string } };
export type Page = {
    w: any;
    $: (id: string) => any;
    v: any;
    errors: string[];
    /** Wait until no check is running (the status no longer says so). */
    idle: (ms?: number) => Promise<void>;
    /** The box's text as the writer typed it: an input event, as typing makes. */
    type: (text: string, data?: string) => void;
    close: () => void;
};

export const CHECKING = "در حال بررسی…";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openPage(opts: { draft?: string; storage?: Record<string, string>; lexicon?: boolean; kasra?: boolean | Promise<void> } = {}): Promise<Page> {
    const html = "<!doctype html><html><head></head>" + fs.readFileSync(path.join(WEB, "index.html"), "utf8").replace(/<script src="app\.js"[^>]*><\/script>/, "") + "</html>";
    const dom = new JSDOM(html, { url: "https://vajban.test/", runScripts: "outside-only", pretendToBeVisual: true });
    const w = dom.window;
    const errors: string[] = [];
    w.addEventListener("error", (e: any) => errors.push(String((e.error && e.error.stack) || e.message)));
    w.console.error = (...a: unknown[]) => errors.push(a.map(String).join(" "));
    const lexicon = opts.lexicon ? JSON.parse(fs.readFileSync(LEXICON, "utf8")) : null;
    let served: () => void = () => undefined;
    const lexiconServed = new Promise<void>((r) => (served = r));
    const kasra = opts.kasra ? JSON.parse(fs.readFileSync(KASRA, "utf8")) : null;
    w.fetch = async (u: string) => (kasra && /kasra/.test(u) ? { ok: true, json: async () => (await opts.kasra, kasra) } : lexicon && /lexicon/.test(u) ? { ok: true, json: async () => (setTimeout(served, 0), lexicon) } : { ok: false, status: 404 });
    w.vajbanLoad = { done: false, finish() { this.done = true; } };
    if (opts.draft) w.localStorage.setItem("vajban:draft", opts.draft);
    for (const [k, v] of Object.entries(opts.storage ?? {})) w.localStorage.setItem(k, v);
    w.document.execCommand = () => false;
    w.eval(await bundleText());
    const $ = (id: string) => w.document.getElementById(id);
    const idle = async (ms = 30) => {
        await sleep(ms);
        for (let i = 0; i < 2000; i++) {
            if ($("status").textContent !== CHECKING) return;
            await sleep(ms);
        }
        throw new Error("the check never finished");
    };
    const page: Page = {
        w,
        $,
        v: w.__vajban,
        errors,
        idle,
        type(text: string, data = text.slice(-1)) {
            $("text").textContent = text;
            $("text").dispatchEvent(new w.InputEvent("input", { data, inputType: "insertText" }));
        },
        close: () => w.close()
    };
    await idle();
    // the lexicon is loaded, and the page checks again, right after it is served
    if (opts.lexicon) {
        await lexiconServed;
        await sleep(0);
        await idle();
    }
    return page;
}

/** The loader script of index.html (the veil, and since 1.6.18 its error path) run on its own. */
export function loaderPage(setup?: (w: any) => void): any {
    const src = fs.readFileSync(path.join(WEB, "index.html"), "utf8");
    const html = "<!doctype html><html><head></head>" + src.replace(/<script src="app\.js"[^>]*><\/script>/, "") + "</html>";
    const dom = new JSDOM(html, { url: "https://vajban.test/", runScripts: "outside-only", pretendToBeVisual: true });
    const loader = [...dom.window.document.scripts].map((s: any) => s.textContent ?? "").find((s) => /vajbanLoad/.test(s));
    if (setup) setup(dom.window);
    dom.window.eval(loader);
    return dom.window;
}
