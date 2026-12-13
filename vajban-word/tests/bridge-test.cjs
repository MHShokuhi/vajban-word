// Runs the Word bridge against a fake chrome.webview + the real vajban page markup hooks.
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");
// jsdom comes from the vajban-src workspace, wherever the repository is checked out
const repoRequire = createRequire(path.resolve(__dirname, "../../vajban-src/package.json"));
const { JSDOM } = repoRequire("jsdom");

const bridgeSource = fs.readFileSync(path.join(__dirname, "../ui/bridge.js"), "utf8");
const bridgeCss = fs.readFileSync(path.join(__dirname, "../ui/bridge.css"), "utf8");
const dom = new JSDOM(
    `<!doctype html><html><body>
        <button id="review" title="review"></button>
        <div id="text" contenteditable="true"></div>
        <div class="pop" id="popover" hidden>
            <div class="pop-nav">
                <button type="button" data-nav="-1">قبلی</button><span>۱ از ۲</span><button type="button" data-nav="1">بعدی</button>
            </div>
        </div>
    </body></html>`,
    { runScripts: "outside-only", pretendToBeVisual: true }
);
const w = dom.window;

let posted = [];
let listener = null;
w.chrome = { webview: { postMessage: (m) => posted.push(m), addEventListener: (t, f) => { listener = f; } } };

let reviewClicks = 0, nextClicks = 0, prevClicks = 0;
w.document.getElementById("review").addEventListener("click", () => { reviewClicks++; w.document.getElementById("popover").hidden = false; });
w.document.querySelector('[data-nav="1"]').addEventListener("click", () => nextClicks++);
w.document.querySelector('[data-nav="-1"]').addEventListener("click", () => prevClicks++);

w.eval(bridgeSource);

function assert(cond, what) {
    if (!cond) { console.error("FAIL: " + what); process.exitCode = 1; }
    else console.log("ok: " + what);
}
function send(msg) { listener({ data: msg }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    assert(posted.length === 1 && posted[0].type === "ready", "bridge posts ready");
    assert(w.document.getElementById("vjb-bar") != null, "bar mounted");
    assert(w.document.getElementById("vjb-nav") != null, "floating navigator mounted");
    assert(w.document.getElementById("vjb-status").getAttribute("aria-live") === "polite", "status announces politely");
    assert(w.document.getElementById("vjb-settings").getAttribute("aria-label") === "تنظیمات", "settings button has a label");
    assert(!/#vjb-switch input\s*\{[^}]*display:\s*none/s.test(bridgeCss), "switch checkbox is not display:none");
    assert(/#vjb-switch input:focus/.test(bridgeCss), "switch has a visible focus style");

    send({ type: "state", enabled: true, tracked: true, version: "1.0.0", commit: "abc1234" });
    assert(w.document.getElementById("vjb-enabled").checked === true, "enabled switch reflects state");
    assert(w.document.getElementById("vjb-tracked").checked === true, "tracked switch reflects state");
    assert(w.document.getElementById("vjb-version").textContent.indexOf("abc1234") >= 0, "version shown");

    posted = [];
    w.document.getElementById("vjb-get-doc").click();
    assert(posted.length === 1 && posted[0].type === "get-text" && posted[0].mode === "document", "get from document posts get-text");

    send({ type: "word-text", id: "snap1", mode: "document", text: "سلام دنيا" });
    assert(w.document.getElementById("text").textContent === "سلام دنيا", "Word text put in the editor");
    assert(w.document.getElementById("vjb-apply").disabled === false, "apply enabled after text arrives");

    posted = [];
    w.document.getElementById("vjb-apply").click();
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap1" && m.text === "سلام دنيا"), "apply posts the editor text with the snapshot id");

    posted = [];
    send({ type: "request-apply" });
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap1"), "request-apply answers with the snapshot");

    send({ type: "applied", ok: false, message: "خطا" });
    assert(w.document.getElementById("vjb-status").textContent === "خطا", "error shown");
    assert(w.document.getElementById("vjb-apply").disabled === false, "failed apply keeps the snapshot for retry");

    // pulling again must not silently discard pane edits
    w.confirm = () => false;
    w.document.getElementById("text").textContent = "ویرایش در پنل";
    send({ type: "word-text", id: "snap2", mode: "document", text: "متن تازهٔ ورد" });
    assert(w.document.getElementById("text").textContent === "ویرایش در پنل", "cancelled pull keeps pane edits");
    w.confirm = () => true;
    send({ type: "word-text", id: "snap2", mode: "document", text: "متن تازهٔ ورد" });
    assert(w.document.getElementById("text").textContent === "متن تازهٔ ورد", "confirmed pull replaces pane text");

    send({ type: "applied", ok: true, message: "انجام شد" });
    assert(w.document.getElementById("vjb-apply").disabled === true, "successful apply disables the button until the next pull");

    send({ type: "release-status", kind: "ok", message: "به‌روز است" });
    assert(w.document.getElementById("vjb-release-status").textContent === "به‌روز است", "release status shown");

    posted = [];
    w.document.getElementById("vjb-check-release").click();
    assert(posted.some((m) => m.type === "check-release"), "release check posts check-release");

    send({ type: "release", version: "1.1.0", url: "https://github.com/MHShokuhi/vajban-word/releases/tag/v1.1.0" });
    const releaseOpen = w.document.getElementById("vjb-release-open");
    assert(releaseOpen.hidden === false, "release button shown");
    assert(w.document.getElementById("vjb-release-status").textContent.indexOf("install.ps1") >= 0, "update instructions shown");
    posted = [];
    releaseOpen.click();
    assert(posted.some((m) => m.type === "open-url" && m.url.indexOf("github.com/MHShokuhi/vajban-word") >= 0), "release button posts open-url");

    // floating navigator: opens the review note, then moves through it, by button and by keyboard
    w.document.getElementById("vjb-next").click();
    assert(reviewClicks === 1, "next opens the review note when none is open");
    w.document.getElementById("vjb-next").click();
    assert(nextClicks === 1, "next clicks the note's next button");
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true }));
    assert(prevClicks === 1, "Alt+ArrowUp goes to the previous issue");

    await sleep(10);
    assert(w.document.getElementById("vjb-count").textContent === "۱ از ۲", "counter mirrors the note");

    posted = [];
    w.document.getElementById("vjb-enabled").checked = false;
    w.document.getElementById("vjb-enabled").onchange();
    assert(posted.some((m) => m.type === "set-enabled" && m.enabled === false), "disable posts set-enabled");

    // Highlight-API nav path (jsdom has none: stub CSS.highlights + Highlight)
    function fakeRange(s) {
        const rect = { left: 10, top: 100, right: 30, bottom: 110, width: 20, height: 10 };
        return { startOffset: s, endOffset: s + 2, getClientRects: () => [rect], getBoundingClientRect: () => rect };
    }
    w.Highlight = function () { };
    w.CSS = { highlights: { get: (name) => (name === "vb-red" ? [fakeRange(0), fakeRange(5)] : null) } };
    w.document.getElementById("vjb-next").click();
    assert(w.document.getElementById("vjb-count").textContent === "۱ از ۲", "highlight nav: first issue");
    w.document.getElementById("vjb-next").click();
    assert(w.document.getElementById("vjb-count").textContent === "۲ از ۲", "highlight nav: second issue");
    w.document.getElementById("vjb-prev").click();
    assert(w.document.getElementById("vjb-count").textContent === "۱ از ۲", "highlight nav: back to first");

    console.log(process.exitCode ? "FAILURES" : "ALL OK");
})();
