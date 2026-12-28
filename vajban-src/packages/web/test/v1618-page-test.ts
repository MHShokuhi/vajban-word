import assert from "assert";
import { openPage, loaderPage, CHECKING, Msg, Page } from "./page-harness";

/*
 * 1.6.18, the page itself (app.ts in jsdom, page-harness.ts): the findings of the read-only review that live in the page.
 */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// (copied into this realm: the page's arrays are the jsdom window's, which deepStrictEqual tells apart)
const shown = (p: Page) => [...(p.v.messages as Msg[])].map((m) => `${m.ruleId}:${p.v.input.value.slice(m.range[0], m.range[1])}`);
/** A tap on a card's button, as the note's own click handler gets it. */
function tap(p: Page, attr: string, value: string) {
    const b = p.w.document.createElement("button");
    b.setAttribute(attr, value);
    p.$("popover").appendChild(b);
    b.dispatchEvent(new p.w.MouseEvent("click", { bubbles: true }));
}
/** The writer is in the box (jsdom has no focus of its own for an editable div). */
function focusBox(p: Page) {
    const box = p.$("text");
    Object.defineProperty(p.w.document, "activeElement", { get: () => box, configurable: true });
}

describe("1.6.18 the page", function () {
    this.timeout(120000);

    it("I1: the no-ping-pong guard runs: a fix a higher rule takes back is not shown (its lint called itself before)", async () => {
        const p = await openPage({ storage: { "vajban:auto-fix": "off" } });
        const text = "او می‌رود.";
        // a lower rule (the spelling checker) asking for «میرود», which «می و همی» (دستور خط) puts back
        const low: Msg = { ruleId: "spelling", message: "«می‌رود» در واژه‌نامه نیست؛ شاید «میرود»", range: [3, 9], fix: { range: [3, 9], text: "میرود" } };
        assert.strictEqual((await p.v.noPingPong(text, [low])).length, 0);
        // and a fix nothing objects to stays
        const ok: Msg = { ruleId: "spelling", message: "x", range: [0, 2], fix: { range: [0, 2], text: "وی" } };
        assert.strictEqual((await p.v.noPingPong(text, [ok])).length, 1);
        assert.deepStrictEqual(p.errors.filter((e) => /call stack/.test(e)), []);
        p.close();
    });

    it("I6: a check that fails says so in a short line and never leaves «در حال بررسی…»", async () => {
        const p = await openPage({ draft: "او ميرود", storage: { "vajban:auto-fix": "off" } });
        // make the page fail after the lint: the summary line cannot be written
        Object.defineProperty(p.$("summary"), "innerHTML", { set() { throw new Error("boom"); }, configurable: true });
        assert.strictEqual(await p.v.check(), false);
        assert.notStrictEqual(p.$("status").textContent, CHECKING);
        assert.match(p.$("status").textContent, /خطا/);
        assert.strictEqual(p.v.messages.length, 0);
        assert.strictEqual(p.w.localStorage.getItem("vajban:draft"), "او ميرود");
        p.close();
    });

    it("I6: «و» × 3,500 is checked (it overflowed the stack and the status stayed «در حال بررسی…»)", async () => {
        const p = await openPage({ storage: { "vajban:auto-fix": "off" } });
        p.v.input.value = "سلام " + "و".repeat(3500) + " خوبی ميرود";
        assert.strictEqual(await p.v.check(), true);
        assert.strictEqual(p.$("status").textContent, "");
        assert.ok(shown(p).includes("normalize-characters:ي"));
        p.close();
    });

    it("I5: a newer check wins: the older one gives up after its wait and does not draw", async () => {
        const p = await openPage({ storage: { "vajban:auto-fix": "off" } });
        p.v.input.value = "او ميرود";
        const first = p.v.check();
        const second = p.v.check();
        assert.deepStrictEqual([await first, await second], [false, true]);
        assert.strictEqual(p.$("status").textContent, "");
        p.close();
    });

    it("M1: «نادیده» holds when text is typed before the word (the offset was part of the key)", async () => {
        const p = await openPage({ draft: "او ميرود", storage: { "vajban:auto-fix": "off" } });
        assert.ok(shown(p).length > 0);
        tap(p, "data-ignore", "0");
        await p.idle();
        const left = shown(p).length;
        p.v.input.value = "و " + p.v.input.value;
        await p.v.check();
        assert.strictEqual(shown(p).length, left, shown(p).join(" "));
        // the same word written again elsewhere is its own card
        p.v.input.value = p.v.input.value + " و ميرود";
        await p.v.check();
        assert.strictEqual(shown(p).length, left + 1, shown(p).join(" "));
        p.close();
    });

    it("M2: undoing an automatic batch with the caret before its fix keeps the caret in the text (setCaret threw)", async () => {
        const p = await openPage({});
        focusBox(p);
        p.type("سلام،خوبی.", ".");
        await sleep(1200);
        await p.idle();
        assert.strictEqual(p.v.input.value, "سلام، خوبی.");
        p.v.setCaret(0);
        assert.doesNotThrow(() => p.v.undoAuto(p.v.lastAuto));
        await p.idle();
        assert.strictEqual(p.v.input.value, "سلام،خوبی.");
        assert.strictEqual(p.v.caret(), 0);
        p.close();
    });

    it("M3: «درست‌کن» does not overwrite what is typed while it works", async () => {
        const p = await openPage({ draft: "او ميرود و کتابها را ميخواند.", storage: { "vajban:auto-fix": "off" } });
        p.$("apply-all").click();
        await Promise.resolve();
        const typed = p.v.input.value + " این را همین حالا تایپ کردم";
        p.$("text").textContent = typed;
        await sleep(800);
        await p.idle();
        assert.strictEqual(p.v.input.value, typed);
        p.close();
    });

    it("M4: «پاک کردن» is one step of «بازگشت»", async () => {
        const p = await openPage({ draft: "متنی که نباید از دست برود", storage: { "vajban:auto-fix": "off" } });
        p.$("clear").click();
        await p.idle();
        assert.strictEqual(p.v.input.value, "");
        assert.strictEqual(p.$("undo").disabled, false);
        p.$("undo").click();
        await p.idle();
        assert.strictEqual(p.v.input.value, "متنی که نباید از دست برود");
        assert.strictEqual(p.w.localStorage.getItem("vajban:draft"), "متنی که نباید از دست برود");
        p.close();
    });

    it("I3: «افزودن به واژه‌نامه» works for a word before «،» or «؟»", async () => {
        for (const draft of ["دانشگاح، خوب است", "این کتابخانح؟ بزرگ است"]) {
            const p = await openPage({ draft, lexicon: true, storage: { "vajban:auto-fix": "off" } });
            const i = (p.v.messages as Msg[]).findIndex((m, k) => [m, ...p.v.extras[k]].some((x: Msg) => x.ruleId === "spelling"));
            assert.ok(i >= 0, `${draft}: ${JSON.stringify(shown(p))} ${p.errors.join(" ")}`);
            tap(p, "data-learn", String(i));
            await p.idle();
            assert.deepStrictEqual(shown(p).filter((s) => s.startsWith("spelling")), [], draft);
            p.close();
        }
    });

    it("I2: «می است» stays as it is, with no card (it was joined silently, then a red card asked it back)", async () => {
        for (const draft of ["در جام او می است و بس.", "این می است که می‌نوشم"]) {
            const p = await openPage({ draft });
            assert.strictEqual(p.v.input.value, draft);
            assert.deepStrictEqual(shown(p), [], `${draft}: ${JSON.stringify(shown(p))}`);
            p.close();
        }
    });

    it("M5: «—)» does not flip on every keystroke", async () => {
        const p = await openPage({ draft: "—) سلام بر شما" });
        focusBox(p);
        for (let i = 0; i < 2; i++) {
            p.type(p.v.input.value + "!", "!");
            await sleep(1100);
            await p.idle();
        }
        assert.strictEqual(p.v.input.value, "—) سلام بر شما!!");
        assert.strictEqual(p.v.history.length, 0);
        p.close();
    });

    it("M10: app.js that fails to load or throws at the start lifts the veil and says so", () => {
        for (const fail of ["load", "throw"]) {
            const w = loaderPage();
            const veil = w.document.getElementById("loading");
            veil.hidden = false;
            if (fail === "load") {
                const s = w.document.createElement("script");
                s.src = "app.js?v=abc";
                w.document.head.appendChild(s);
                s.dispatchEvent(new w.Event("error"));
            } else w.dispatchEvent(new w.ErrorEvent("error", { message: "x", filename: "https://vajban.com/app.js?v=abc" }));
            assert.strictEqual(w.vajbanLoad.done, true, fail);
            assert.match(w.document.getElementById("status").textContent, /بار نشد/, fail);
            // another script's error is not ours
            const w2 = loaderPage();
            w2.dispatchEvent(new w2.ErrorEvent("error", { message: "x", filename: "https://vajban.com/other.js" }));
            assert.strictEqual(w2.vajbanLoad.done, false);
            w.close();
            w2.close();
        }
    });
    it("M11 (1.25.5): app.js in parts: a part that fails is asked for again; one that never comes shows «دوباره», which asks only for what is missing", async () => {
        const calls: string[] = [];
        let broken = new Set(["p1.js"]);
        const once = new Set(["p0.js"]);
        const setup = (w: any) => {
            w.vajbanParts = { parts: ["p0.js", "p1.js", "p2.js"], sizes: [3, 3, 3] };
            w.URL.createObjectURL = (b: any) => { w.__blob = b; return "blob:vb"; };
            w.fetch = (u: string) => {
                calls.push(u);
                if (once.has(u)) { once.delete(u); return Promise.reject(new Error("cut")); }
                if (broken.has(u)) return Promise.reject(new Error("cut"));
                return Promise.resolve({ ok: true, text: () => Promise.resolve(u.slice(0, 2) + ";") });
            };
        };
        const w = loaderPage(setup);
        const retry = w.document.getElementById("loading-retry");
        const until = async (f: () => boolean, ms: number) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timeout"); await sleep(50); } };
        // p1 fails four times (waits 1+2+3 s between): the card says so and offers «دوباره»
        await until(() => !retry.hidden, 10000);
        assert.strictEqual(calls.filter((c) => c === "p1.js").length, 4);
        assert.strictEqual(calls.filter((c) => c === "p0.js").length, 2, "p0 was cut once and asked for again");
        assert.strictEqual(w.document.getElementById("loading").hidden, false);
        assert.match(w.document.querySelector(".loading-text").textContent, /کامل نشد/);
        assert.ok(![...w.document.scripts].some((s: any) => s.src === "blob:vb"));
        // «دوباره» with the connection back: only p1 again, then the parts run as one script, in order
        broken = new Set();
        const before = calls.length;
        retry.click();
        await until(() => [...w.document.scripts].some((s: any) => s.src === "blob:vb"), 5000);
        assert.deepStrictEqual(calls.slice(before), ["p1.js"]);
        assert.ok(retry.hidden);
        assert.strictEqual(await w.__blob.text(), "p0;p1;p2;");
        // a throw in that script is ours: the veil goes and the line says so
        w.dispatchEvent(new w.ErrorEvent("error", { message: "x", filename: "blob:vb" }));
        assert.strictEqual(w.vajbanLoad.done, true);
        assert.match(w.document.getElementById("status").textContent, /بار نشد/);
        w.close();
    });
});
