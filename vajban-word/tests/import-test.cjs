// Runs the real Word pane (the built ui/app.js and ui/bridge.js) against a fake
// chrome.webview: a pull from Word is a load, not typing, so it must never trigger
// the page's automatic fixes (they would be written back to Word), and an RTL
// bracket pair stored as ]متن[ must never be touched - not on the pull, not while
// typing, not by a card, and not by «درست‌کن» (apply-all).
const fs = require("fs");
const path = require("path");

const { JSDOM, assert } = require("./test-util.cjs");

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

    // a long Word pull stays editable despite the public page's 1500-char cap
    const longText = "سلام دنیا ".repeat(600);
    send({ type: "word-text", id: "snap-long", mode: "document", text: longText });
    await sleep(50);
    assert(textEl.textContent === longText, "a long Word pull loads the whole text");
    const beforeInput = new w.InputEvent("beforeinput", {
        bubbles: true, cancelable: true, inputType: "insertText", data: "x"
    });
    textEl.dispatchEvent(beforeInput);
    assert(!beforeInput.defaultPrevented, "typing in a long pulled document is not blocked");
    // clear the long pull before the typing checks below
    textEl.textContent = "";
    textEl.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: "" }));
    await sleep(50);

    // ordinary typing keeps its automatic fixes: the guard must not disable them
    textEl.textContent = "سلام دنيا";
    textEl.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: "سلام دنيا" }));
    await sleep(900);
    assert(textEl.textContent === "سلام دنیا", "typing in the pane still auto-fixes");

    // an RTL bracket pair survives every path, not only the pull: ordinary typing
    // (with auto-fix on and off) and «درست‌کن» (apply-all) must leave it as stored
    textEl.textContent = sentence;
    textEl.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: sentence }));
    await sleep(900);
    assert(textEl.textContent === sentence, "typing in the pane does not re-space a reversed RTL bracket pair");

    const auto = doc.getElementById("auto-fix");
    const wasAuto = auto.checked;
    auto.checked = false;
    auto.dispatchEvent(new w.Event("change", { bubbles: true }));
    await sleep(900);
    doc.getElementById("apply-all").click();
    await sleep(900);
    assert(textEl.textContent === sentence, "«درست‌کن» does not re-space a reversed RTL bracket pair");
    assert(doc.getElementById("apply-all").disabled === true, "a reversed RTL bracket pair raises no certain error");
    auto.checked = wasAuto;
    auto.dispatchEvent(new w.Event("change", { bubbles: true }));
    await sleep(900);

    // a bracket pair in logical order still gets the normal fixes
    textEl.textContent = "سلام ( دنيا ) خوب است";
    textEl.dispatchEvent(new w.InputEvent("input", { bubbles: true, inputType: "insertText", data: "سلام ( دنيا ) خوب است" }));
    await sleep(900);
    assert(textEl.textContent === "سلام (دنیا) خوب است", "ordered brackets keep their normal fixes");

    w.close();
    console.log(process.exitCode ? "FAILURES" : "ALL OK");
})();
