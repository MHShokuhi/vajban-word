// Runs the real Word pane (the built ui/app.js and ui/bridge.js) against a fake
// chrome.webview: a pull from Word is a load, not typing, so it must never trigger
// the page's automatic fixes (they would be written back to Word), and an RTL
// bracket pair stored as ]متن[ must not be re-spaced by the punctuation rule.
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

// jsdom comes from the vajban-src workspace, wherever the repository is checked out
const repoRoot = process.argv[2] || path.resolve(__dirname, "../../vajban-src");
function loadJsdom() {
    let lastErr;
    for (const dir of [repoRoot, path.join(repoRoot, "vajban-src"), path.resolve(__dirname, "../../vajban-src")]) {
        try { return createRequire(path.resolve(dir, "package.json"))("jsdom"); }
        catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; lastErr = e; }
    }
    throw lastErr;
}
const { JSDOM } = loadJsdom();

const uiDir = path.join(__dirname, "../ui");
const html = fs.readFileSync(path.join(uiDir, "index.html"), "utf8");
const appSource = fs.readFileSync(path.join(uiDir, "app.js"), "utf8");
const bridgeSource = fs.readFileSync(path.join(uiDir, "bridge.js"), "utf8");

const dom = new JSDOM(html, { runScripts: "outside-only", pretendToBeVisual: true, url: "https://vajban.local/" });
const w = dom.window;
const doc = w.document;
const textEl = doc.getElementById("text");

let posted = [];
let listener = null;
w.chrome = { webview: { postMessage: (m) => posted.push(m), addEventListener: (t, f) => { listener = f; } } };
// the pane fetches its spelling lexicon; there is no network in the test
w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
if (!w.matchMedia) {
    w.matchMedia = () => ({ matches: false, addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { } });
}

w.eval(appSource);
w.eval(bridgeSource);

function assert(cond, what) {
    if (!cond) { console.error("FAIL: " + what); process.exitCode = 1; }
    else console.log("ok: " + what);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (msg) => listener({ data: msg });

(async () => {
    const sentence = "او همچنین ]در نامه‌ای به سال 1954[ گفته بود";
    let confirms = 0;
    w.confirm = () => { confirms++; return true; };

    send({ type: "word-text", id: "snap-import", mode: "document", text: sentence });
    await sleep(900);
    assert(textEl.textContent === sentence, "a Word pull is not auto-fixed (RTL brackets and spaces unchanged)");
    assert(doc.getElementById("autofix").hidden === true, "no auto-fix note on a Word pull");

    posted = [];
    doc.getElementById("vjb-apply").click();
    const apply = posted.find((m) => m.type === "apply-text");
    assert(apply != null && apply.text === sentence, "apply sends the pulled text unchanged");
    send({ type: "applied", ok: true, message: "انجام شد" });

    confirms = 0;
    send({ type: "word-text", id: "snap-2", mode: "document", text: sentence });
    assert(confirms === 0, "a pull after apply asks no confirmation");

    // ordinary typing keeps its automatic fixes: the guard must not disable them
    textEl.textContent = "سلام دنيا";
    textEl.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: "سلام دنيا" }));
    await sleep(900);
    assert(textEl.textContent === "سلام دنیا", "typing in the pane still auto-fixes");

    w.close();
    console.log(process.exitCode ? "FAILURES" : "ALL OK");
})();
