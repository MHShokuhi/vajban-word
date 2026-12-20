// Runs the Word bridge against a fake chrome.webview + the real vajban page markup hooks.
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");
// jsdom comes from the vajban-src workspace, wherever the repository is checked out
const repoRoot = process.argv[2] || path.resolve(__dirname, "../../vajban-src");
function loadJsdom() {
    let lastErr;
    for (const dir of [repoRoot, path.join(repoRoot, "vajban-src"), path.resolve(__dirname, "../../vajban-src")]) {
        try { return createRequire(path.join(dir, "package.json"))("jsdom"); }
        catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; lastErr = e; }
    }
    throw lastErr;
}
const { JSDOM } = loadJsdom();

const bridgeSource = fs.readFileSync(path.join(__dirname, "../ui/bridge.js"), "utf8");
const bridgeCss = fs.readFileSync(path.join(__dirname, "../ui/bridge.css"), "utf8");
// the bridge's timing constants, read from the source so the test follows them
function sourceNumber(name) {
    const m = new RegExp(name + "\\s*=\\s*(\\d+)").exec(bridgeSource);
    if (!m) throw new Error(name + " not found in bridge.js");
    return Number(m[1]);
}
const DRAFT_POLL_INTERVAL = sourceNumber("DRAFT_POLL_INTERVAL");
const DRAFT_POLL_WINDOW = sourceNumber("DRAFT_POLL_WINDOW");
const APPLY_TIMEOUT = sourceNumber("APPLY_TIMEOUT");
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
    // a real origin: localStorage is unavailable on about:blank
    { runScripts: "outside-only", pretendToBeVisual: true, url: "https://vajban.local/" }
);
const w = dom.window;
const doc = w.document;
const textEl = doc.getElementById("text");
const store = w.localStorage;

let posted = [];
let listener = null;
w.chrome = { webview: { postMessage: (m) => posted.push(m), addEventListener: (t, f) => { listener = f; } } };

let reviewClicks = 0, nextClicks = 0, prevClicks = 0;
doc.getElementById("review").addEventListener("click", () => { reviewClicks++; doc.getElementById("popover").hidden = false; });
doc.querySelector('[data-nav="1"]').addEventListener("click", () => nextClicks++);
doc.querySelector('[data-nav="-1"]').addEventListener("click", () => prevClicks++);

w.eval(bridgeSource);

function assert(cond, what) {
    if (!cond) { console.error("FAIL: " + what); process.exitCode = 1; }
    else console.log("ok: " + what);
}
function send(msg) { listener({ data: msg }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// poll instead of sleeping a fixed time: resolves true as soon as cond() holds
async function waitFor(cond, timeout = 3000) {
    const end = Date.now() + timeout;
    while (!cond()) {
        if (Date.now() > end) return false;
        await sleep(20);
    }
    return true;
}

(async () => {
    assert(posted.length === 1 && posted[0].type === "ready", "bridge posts ready");
    assert(doc.getElementById("vjb-bar") != null, "bar mounted");
    assert(doc.getElementById("vjb-nav") != null, "floating navigator mounted");
    assert(doc.getElementById("vjb-status").getAttribute("aria-live") === "polite", "status announces politely");
    assert(doc.getElementById("vjb-settings").getAttribute("aria-label") === "تنظیمات", "settings button has a label");
    assert(!/#vjb-switch input\s*\{[^}]*display:\s*none/s.test(bridgeCss), "switch checkbox is not display:none");
    assert(/#vjb-switch input:focus/.test(bridgeCss), "switch has a visible focus style");
    assert(doc.getElementById("vjb-nav").getAttribute("aria-label") != null, "floating navigator has a group label");
    assert(doc.getElementById("vjb-count").getAttribute("aria-live") === "polite", "counter changes are announced");
    const settingsBtn = doc.getElementById("vjb-settings");
    const settingsPop = doc.getElementById("vjb-pop");
    assert(settingsBtn.getAttribute("aria-expanded") === "false", "settings toggle starts collapsed");
    settingsBtn.click();
    assert(settingsPop.hidden === false && settingsBtn.getAttribute("aria-expanded") === "true", "settings toggle opens the popover and says so");
    settingsBtn.click();
    assert(settingsPop.hidden === true && settingsBtn.getAttribute("aria-expanded") === "false", "settings toggle closes the popover and says so");

    // input guards: malformed or unknown messages are ignored, never throw
    posted = [];
    [null, true, 42, "x", []].forEach((bad) => send(bad));
    send({ type: "no-such-type", x: 1 });
    assert(posted.length === 0, "malformed and unknown messages are ignored");

    // request-apply before any pull: warn, never post an apply
    posted = [];
    send({ type: "request-apply" });
    assert(!posted.some((m) => m.type === "apply-text"), "request-apply with no snapshot does not post an apply");
    assert(posted.some((m) => m.type === "debug" && m.event === "request-apply-no-snapshot"), "request-apply with no snapshot is reported");

    send({ type: "state", enabled: true, tracked: true, version: "1.0.0", commit: "abc1234" });
    assert(doc.getElementById("vjb-enabled").checked === true, "enabled switch reflects state");
    assert(doc.getElementById("vjb-tracked").checked === true, "tracked switch reflects state");
    assert(doc.getElementById("vjb-version").textContent.indexOf("abc1234") >= 0, "version shown");

    // state only accepts real booleans and strings: a truthy string or number is not a state
    send({ type: "state", enabled: "yes", tracked: 1, version: 5, commit: {} });
    assert(doc.getElementById("vjb-enabled").checked === true && doc.getElementById("vjb-tracked").checked === true, "non-boolean state fields are ignored");
    assert(doc.getElementById("vjb-version").textContent.indexOf("abc1234") >= 0, "non-string state fields are ignored");

    posted = [];
    doc.getElementById("vjb-get-doc").click();
    assert(posted.length === 1 && posted[0].type === "get-text" && posted[0].mode === "document", "get from document posts get-text");

    send({ type: "word-text", id: "snap1", mode: "document", text: "سلام دنيا" });
    assert(textEl.textContent === "سلام دنيا", "Word text put in the editor");
    assert(doc.getElementById("vjb-apply").disabled === false, "apply enabled after text arrives");

    // one Word round trip at a time: a pending apply blocks a duplicate
    posted = [];
    doc.getElementById("vjb-apply").click();
    const applyPosts = posted.filter((m) => m.type === "apply-text");
    assert(applyPosts.length === 1 && applyPosts[0].id === "snap1" && applyPosts[0].text === "سلام دنيا", "apply posts the editor text with the snapshot id");
    assert(doc.getElementById("vjb-apply").disabled === true, "apply disabled while the request is in flight");
    assert(doc.getElementById("vjb-get-sel").disabled === true && doc.getElementById("vjb-get-doc").disabled === true, "pull buttons disabled while applying");
    doc.getElementById("vjb-apply").click();
    assert(posted.filter((m) => m.type === "apply-text").length === 1, "double click posts no duplicate apply");
    posted = [];
    send({ type: "request-apply" });
    assert(!posted.some((m) => m.type === "apply-text"), "request-apply ignored while applying");

    send({ type: "applied", ok: false, message: "خطا" });
    assert(doc.getElementById("vjb-status").textContent === "خطا", "error shown");
    assert(doc.getElementById("vjb-apply").disabled === false, "failed apply keeps the snapshot for retry");
    assert(doc.getElementById("vjb-get-doc").disabled === false, "pull buttons re-enabled by the error reply");

    posted = [];
    send({ type: "request-apply" });
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap1"), "request-apply answers with the snapshot");
    send({ type: "applied", ok: false, message: "خطا" });

    // pulling again must not silently discard pane edits
    w.confirm = () => false;
    textEl.textContent = "ویرایش در پنل";
    send({ type: "word-text", id: "snap2", mode: "document", text: "متن تازهٔ ورد" });
    assert(textEl.textContent === "ویرایش در پنل", "cancelled pull keeps pane edits");
    w.confirm = () => true;
    send({ type: "word-text", id: "snap2", mode: "document", text: "متن تازهٔ ورد" });
    assert(textEl.textContent === "متن تازهٔ ورد", "confirmed pull replaces pane text");

    send({ type: "applied", ok: true, message: "انجام شد" });
    assert(doc.getElementById("vjb-apply").disabled === false, "spurious applied (no request pending) leaves the snapshot untouched");
    doc.getElementById("vjb-apply").click();
    send({ type: "applied", ok: true, message: "انجام شد" });
    assert(doc.getElementById("vjb-apply").disabled === true, "successful apply disables the button until the next pull");

    // unsaved-edits baseline: confirm whenever the pane differs from the last synced text
    let confirms = 0;
    w.confirm = () => { confirms++; return false; };
    send({ type: "word-text", id: "snap3", mode: "document", text: "متن ورد" });
    confirms = 0;
    send({ type: "word-text", id: "snap4", mode: "document", text: "متن ورد" });
    assert(confirms === 0, "re-pull without pane edits asks no confirmation");
    textEl.textContent = "ویرایش";
    send({ type: "word-text", id: "snap5", mode: "document", text: "متن دیگر" });
    assert(confirms === 1 && textEl.textContent === "ویرایش", "edited pane text is protected by the confirmation");

    w.confirm = () => { confirms++; return true; };
    doc.getElementById("vjb-apply").click();
    send({ type: "applied", ok: true, message: "انجام شد" });
    textEl.textContent = "ویرایش تازه";
    confirms = 0;
    send({ type: "word-text", id: "snap6", mode: "document", text: "بعد از اعمال" });
    assert(confirms === 1, "pull after apply+edit asks for confirmation");
    confirms = 0;
    send({ type: "word-text", id: "snap7", mode: "document", text: "بعد از اعمال" });
    assert(confirms === 0, "pull after apply without edits asks no confirmation");

    // privacy: Word text must not survive in localStorage
    store.setItem("vajban:draft", "متن سند");
    store.setItem("dorostnevis:draft", "متن کهن");
    send({ type: "word-text", id: "snap8", mode: "document", text: "متن تازه" });
    assert(store.getItem("vajban:draft") === null && store.getItem("dorostnevis:draft") === null, "pull clears the saved draft (current and legacy keys)");

    store.setItem("vajban:draft", "متن سند");
    send({ type: "status", text: "در حال بررسی" });
    assert(store.getItem("vajban:draft") === "متن سند", "running app keeps its draft between lifecycle points");

    doc.getElementById("vjb-apply").click();
    send({ type: "applied", ok: true, message: "انجام شد" });
    assert(store.getItem("vajban:draft") === null, "successful apply clears the saved draft");

    store.setItem("vajban:draft", "متن سند");
    store.setItem("vajban:dictionary", '["واژه"]');
    w.dispatchEvent(new w.Event("pagehide"));
    assert(store.getItem("vajban:draft") === null, "pagehide clears the saved draft");
    assert(store.getItem("vajban:dictionary") !== null, "learned-words dictionary is left alone");

    send({ type: "release-status", kind: "ok", message: "به‌روز است" });
    assert(doc.getElementById("vjb-release-status").textContent === "به‌روز است", "release status shown");

    posted = [];
    doc.getElementById("vjb-check-release").click();
    assert(posted.some((m) => m.type === "check-release"), "release check posts check-release");

    send({ type: "release", version: "1.1.0", url: "https://github.com/MHShokuhi/vajban-word/releases/tag/v1.1.0" });
    const releaseOpen = doc.getElementById("vjb-release-open");
    assert(releaseOpen.hidden === false, "release button shown");
    assert(doc.getElementById("vjb-release-status").textContent.indexOf("install.ps1") >= 0, "update instructions shown");
    posted = [];
    releaseOpen.click();
    assert(posted.some((m) => m.type === "open-url" && m.url.indexOf("github.com/MHShokuhi/vajban-word") >= 0), "release button posts open-url");

    // floating navigator: opens the review note, then moves through it, by button and by keyboard
    doc.getElementById("vjb-next").click();
    assert(reviewClicks === 1, "next opens the review note when none is open");
    doc.getElementById("vjb-next").click();
    assert(nextClicks === 1, "next clicks the note's next button");
    doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true }));
    assert(prevClicks === 1, "Alt+ArrowUp goes to the previous issue");

    assert(await waitFor(() => doc.getElementById("vjb-count").textContent === "۱ از ۲"), "counter mirrors the note");

    posted = [];
    doc.getElementById("vjb-enabled").checked = false;
    doc.getElementById("vjb-enabled").onchange();
    assert(posted.some((m) => m.type === "set-enabled" && m.enabled === false), "disable posts set-enabled");
    // the bridge learns the new state from the add-in's echo, not from the checkbox
    send({ type: "state", enabled: false, tracked: false, version: "1.0.0", commit: "" });
    doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true }));
    assert(prevClicks === 1, "Alt+Arrow is ignored while the add-in is off");
    send({ type: "state", enabled: true, tracked: false, version: "1.0.0", commit: "" });

    // Highlight-API nav path (jsdom has none: stub CSS.highlights + Highlight)
    // Multi-node editor: offsets are local to each range's own text node, so the
    // bridge must map them to global offsets before ordering/deduping.
    textEl.textContent = "";
    const n1 = doc.createTextNode("الف ");
    const wrap = doc.createElement("span");
    const n2 = doc.createTextNode("بب ");
    const wrap2 = doc.createElement("span");
    const n3 = doc.createTextNode("ججج");
    wrap2.appendChild(n3);
    wrap.appendChild(n2);
    textEl.appendChild(n1);   // offsets 0-3
    textEl.appendChild(wrap); // n2: offsets 4-6
    textEl.appendChild(wrap2); // n3: offsets 7-9
    function fakeRange(node, s, e, left) {
        const rect = { left, top: 100, right: left + 20, bottom: 110, width: 20, height: 10 };
        const r = doc.createRange();
        r.setStart(node, s);
        r.setEnd(node, e);
        r.getClientRects = () => [rect];
        r.getBoundingClientRect = () => rect;
        return r;
    }
    const opened = [];
    textEl.addEventListener("click", (ev) => opened.push(ev.clientX));
    const rA = fakeRange(n1, 1, 2, 10); // global 1:2
    const rB = fakeRange(n1, 2, 3, 20); // global 2:3
    const rC = fakeRange(n2, 1, 2, 30); // global 5:6 (same local offsets as rA)
    const rD = fakeRange(n3, 1, 2, 50); // global 8:9
    const realCSS = w.CSS;
    let hlRanges = [rD, rB, rA, rC];
    w.Highlight = function () { };
    w.CSS = { highlights: { get: (name) => (name === "vb-red" ? hlRanges : null) } };
    doc.getElementById("vjb-next").click();
    assert(doc.getElementById("vjb-count").textContent === "۱ از ۴", "highlight nav: four spans kept despite equal local offsets");
    doc.getElementById("vjb-next").click();
    doc.getElementById("vjb-next").click();
    doc.getElementById("vjb-next").click();
    assert(doc.getElementById("vjb-count").textContent === "۴ از ۴", "highlight nav: last issue in reading order");
    doc.getElementById("vjb-prev").click();
    assert(doc.getElementById("vjb-count").textContent === "۳ از ۴", "highlight nav: back one");
    assert(JSON.stringify(opened) === JSON.stringify([20, 30, 40, 60, 40]), "highlight nav opens spans by global offset");
    // the count also follows editor mutations (accepting a fix in the note rewrites the text)
    hlRanges = [];
    textEl.appendChild(doc.createTextNode("ت"));
    assert(await waitFor(() => doc.getElementById("vjb-count").textContent === ""), "counter refreshes after an editor mutation");
    w.CSS = realCSS;

    // no-op apply: a no-op reply keeps the snapshot and the synced baseline valid
    w.confirm = () => true;
    send({ type: "word-text", id: "snap-noop", mode: "document", text: "متن بدون تغییر" });
    textEl.textContent = "ویرایش پیش از ارسال";
    doc.getElementById("vjb-apply").click();
    assert(doc.getElementById("vjb-apply").disabled === true, "noop setup: apply pending");
    send({ type: "applied", ok: true, noop: true, message: "تغییری لازم نبود" });
    const noopStatus = doc.getElementById("vjb-status");
    assert(noopStatus.textContent === "تغییری لازم نبود", "no-op message shown");
    assert(noopStatus.className === "", "no-op message shown as info, not ok or error");
    assert(doc.getElementById("vjb-apply").disabled === false, "no-op applied unblocks apply");
    assert(doc.getElementById("vjb-get-doc").disabled === false && doc.getElementById("vjb-get-sel").disabled === false, "no-op applied unblocks the pull buttons");
    let noopConfirms = 0;
    w.confirm = () => { noopConfirms++; return false; };
    send({ type: "word-text", id: "snap-noop-2", mode: "document", text: "متن بدون تغییر" });
    assert(noopConfirms === 1, "no-op applied keeps the synced baseline (pane edit still asks)");
    w.confirm = () => true;
    posted = [];
    doc.getElementById("vjb-apply").click();
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap-noop"), "no-op applied keeps the snapshot for another apply");
    send({ type: "applied", ok: true, message: "انجام شد" });

    // an error reply ends the pending state too and keeps the snapshot for retry
    send({ type: "word-text", id: "snap-err", mode: "document", text: "متن خطا" });
    doc.getElementById("vjb-apply").click();
    assert(doc.getElementById("vjb-apply").disabled === true, "error setup: apply pending");
    send({ type: "status", text: "در حال پردازش", kind: "ok" });
    assert(doc.getElementById("vjb-apply").disabled === true, "a status while applying does not clear the pending state");
    send({ type: "applied", ok: false, message: "خطای ورد" });
    assert(doc.getElementById("vjb-status").textContent === "خطای ورد", "apply error shown");
    assert(doc.getElementById("vjb-apply").disabled === false, "error applied unblocks apply");
    assert(doc.getElementById("vjb-get-doc").disabled === false, "error applied unblocks the pull buttons");
    posted = [];
    doc.getElementById("vjb-apply").click();
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap-err"), "error keeps the snapshot for retry");
    send({ type: "applied", ok: true, message: "انجام شد" });

    // applied correlation: only the reply for the pending request is consumed
    send({ type: "word-text", id: "snap-corr", mode: "document", text: "متن همبستگی" });
    doc.getElementById("vjb-apply").click();
    posted = [];
    send({ type: "applied", ok: true, id: "snap-old", message: "کهنه" });
    send({ type: "request-apply" });
    assert(!posted.some((m) => m.type === "apply-text"), "a stale applied (other id) leaves the request pending");
    assert(doc.getElementById("vjb-status").textContent !== "کهنه", "a stale applied shows no message");
    send({ type: "applied", ok: true, id: "snap-corr", message: "انجام شد" });
    assert(doc.getElementById("vjb-apply").disabled === true, "the matching applied id consumes the snapshot");

    // a lost applied reply must not block the pane forever
    const realSetTimeout = w.setTimeout;
    w.setTimeout = function (fn, ms) { return realSetTimeout.call(w, fn, ms === APPLY_TIMEOUT ? 0 : ms); };
    send({ type: "word-text", id: "snap-timeout", mode: "document", text: "متن بی‌پاسخ" });
    doc.getElementById("vjb-apply").click();
    assert(doc.getElementById("vjb-apply").disabled === true, "timeout setup: apply pending");
    assert(await waitFor(() => doc.getElementById("vjb-apply").disabled === false), "the timeout frees an apply with no reply");
    w.setTimeout = realSetTimeout;
    assert(doc.getElementById("vjb-status").textContent.indexOf("پاسخی") >= 0, "the timeout is reported in the status");
    assert(doc.getElementById("vjb-get-doc").disabled === false, "the timeout re-enables the pull buttons");

    // a cancelled pull tells the add-in to forget the snapshot it stored
    textEl.textContent = "ویرایش دستی";
    w.confirm = () => false;
    posted = [];
    send({ type: "word-text", id: "snap-cancel", mode: "document", text: "متن دیگر" });
    assert(posted.some((m) => m.type === "word-text-cancelled" && m.id === "snap-cancel"), "cancelled pull tells the add-in to forget the snapshot");
    w.confirm = () => true;

    // a pull from the ribbon while an apply is in flight must not be lost
    send({ type: "word-text", id: "snap-apply", mode: "document", text: "متن اول" });
    doc.getElementById("vjb-apply").click();
    send({ type: "word-text", id: "snap-newer", mode: "document", text: "متن دوم" });
    send({ type: "applied", ok: true, message: "انجام شد" });
    posted = [];
    doc.getElementById("vjb-apply").click();
    assert(posted.some((m) => m.type === "apply-text" && m.id === "snap-newer"), "a pull during a pending apply keeps the new snapshot");
    send({ type: "applied", ok: false, message: "خطا" });

    // the pane controls follow the enabled state
    send({ type: "state", enabled: false, tracked: false, version: "1.0.0", commit: "" });
    assert(doc.getElementById("vjb-tracked").disabled === true, "tracked switch disabled while the add-in is off");
    assert(doc.getElementById("vjb-check-release").disabled === true, "release check disabled while the add-in is off");
    send({ type: "state", enabled: true, tracked: false, version: "1.0.0", commit: "" });

    // hiding the page clears the draft like pagehide; staying visible does not
    store.setItem("vajban:draft", "متن سند");
    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
    doc.dispatchEvent(new w.Event("visibilitychange"));
    assert(store.getItem("vajban:draft") === "متن سند", "visible page keeps the draft");
    store.setItem("dorostnevis:draft", "متن کهن");
    Object.defineProperty(doc, "visibilityState", { value: "hidden", configurable: true });
    doc.dispatchEvent(new w.Event("visibilitychange"));
    assert(store.getItem("vajban:draft") === null && store.getItem("dorostnevis:draft") === null, "visibilitychange hidden clears the saved draft");
    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });

    // the app re-saves its draft after input: the bridge polls for a bounded
    // window and clears the key whenever the app writes it back
    async function waitForDraftPollEnd() {
        for (let i = 0; i <= Math.ceil(DRAFT_POLL_WINDOW / DRAFT_POLL_INTERVAL) + 2; i++) {
            store.setItem("vajban:draft", "نشانه");
            await sleep(DRAFT_POLL_INTERVAL * 2);
            if (store.getItem("vajban:draft") !== null) { store.removeItem("vajban:draft"); return true; }
        }
        return false;
    }
    assert(await waitForDraftPollEnd(), "polls from earlier pulls are over"); // a sentinel draft survives two ticks
    store.setItem("vajban:draft", "پیش‌نویس");
    send({ type: "word-text", id: "snap-draft", mode: "document", text: "متن برای پیش‌نویس" });
    assert(store.getItem("vajban:draft") === null, "pull clears the saved draft immediately");
    store.setItem("vajban:draft", "ذخیرهٔ خودکار برنامه"); // the app's autosave writes it back
    assert(await waitFor(() => store.getItem("vajban:draft") === null), "the poll clears the draft re-saved by the app autosave");
    assert(await waitForDraftPollEnd(), "the poll stops after its bounded window");
    store.setItem("vajban:draft", "پس از پنجره");
    await sleep(DRAFT_POLL_INTERVAL * 2);
    assert(store.getItem("vajban:draft") === "پس از پنجره", "a draft written after the poll window survives");

    w.close();
    console.log(process.exitCode ? "FAILURES" : "ALL OK");
})();
