// The API as npm users get it: the built dist/, through require and import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { corpus } from "./corpus.mjs";

const require = createRequire(import.meta.url);
const vajban = require("../dist/index.cjs");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const SAMPLE = "او ميرود و کتاب ها را مي خواند. با این وجود او گفت که خیلی خسته ام.";
const brief = (issues) => issues.map((i) => [i.text, i.severity, i.replacements, i.rule]);

test("exports: the same module through require and import", async () => {
    const esm = await import("../dist/index.mjs");
    for (const name of ["check", "fix", "ocr", "ready", "editingRules", "version"]) assert.equal(esm[name], vajban[name], name);
    assert.deepEqual(Object.keys(esm).sort(), ["check", "editingRules", "fix", "ocr", "ocrFix", "ready", "version"]);
    assert.equal(vajban.version, pkg.version);
    assert.equal(vajban.editingRules.length, 11);
    assert.ok(Object.isFrozen(vajban.editingRules));
});

test("ready() loads once, and may be called again", async () => {
    await Promise.all([vajban.ready(), vajban.ready()]);
    await vajban.ready();
});

test("check(): the site's cards for a sentence", async () => {
    const issues = await vajban.check(SAMPLE);
    assert.deepEqual(issues[0], {
        start: 3,
        end: 8,
        text: "ميرود",
        severity: "error",
        message: "«ي» حرف عربی است؛ باید «ی» فارسی نوشته شود",
        rule: "normalize-characters",
        source: "دستور خط، جدول‌های ۱ و ۲ (نشانه‌های خط فارسی)، ص ۲۹–۳۳",
        replacements: ["میرود"],
        auto: true
    });
    assert.deepEqual(brief(issues), [
        ["ميرود", "error", ["میرود"], "normalize-characters"],
        ["کتاب ها", "error", ["کتاب‌ها"], "plural-ha"],
        ["مي", "error", ["می"], "normalize-characters"],
        ["با این وجود", "error", ["باوجوداین"], "phrases"],
        ["خسته ام", "error", ["خسته‌ام"], "copula-attachment"]
    ]);
    // the typing fixes are silent on the site; a book's editing error and «خسته ام» are cards
    assert.deepEqual(issues.map((i) => i.auto), [true, true, true, false, false]);
});

test("check(): text with nothing to report, and the empty text", async () => {
    assert.deepEqual(await vajban.check("این متن درست است."), []);
    assert.deepEqual(await vajban.check(""), []);
});

test("check(): yellow with a model's confidence, blue for a recommendation", async () => {
    const issues = await vajban.check("او یک خانه دار است و این موضوع مورد بررسی قرار گرفت.");
    assert.deepEqual(brief(issues), [
        ["خانه دار", "warning", ["خانه‌دار"], "spaced-compounds"],
        ["مورد بررسی قرار گرفت", "suggestion", ["بررسی شد"], "redundant-verbs"]
    ]);
});

test("check(): a card with two answers", async () => {
    const [ra] = await vajban.check("این کتاب رو خوندم و خیلی خوشم اومد.");
    assert.deepEqual([ra.text, ra.replacements, ra.rule], ["رو", ["را", "روی"], "spoken-ra"]);
});

test("options: plural", async () => {
    const t = "کتابها را خواندم.";
    assert.deepEqual(brief(await vajban.check(t)), [["کتابها", "suggestion", ["کتاب‌ها"], "plural-ha"]]);
    assert.deepEqual(brief(await vajban.check(t, { plural: "recommended" })), brief(await vajban.check(t)));
    const apart = await vajban.check(t, { plural: "apart" });
    assert.deepEqual(brief(apart), [["کتابها", "error", ["کتاب‌ها"], "plural-ha"]]);
    assert.equal(apart[0].auto, true);
    assert.deepEqual(await vajban.check(t, { plural: "required-only" }), []);
});

test("options: colloquial and register", async () => {
    const t = "این کتاب رو خوندم و خیلی خوشم اومد.";
    assert.deepEqual(await vajban.check(t, { colloquial: true }), []);
    assert.deepEqual(brief(await vajban.check(t, { register: "formal" })).map((x) => x[0]), ["رو", "خوندم", "اومد"]);
    assert.deepEqual(brief(await vajban.check("این متن درست است.", { register: "spoken" })), [["درست است", "suggestion", ["درسته"], "may-break"]]);
    assert.deepEqual(brief(await vajban.check("متن این گزارش دیگه منتشر شد.")), []);
});

test("options: editing", async () => {
    const t = "با این وجود، آنچه که گفت مثمر ثمر بود.";
    const all = await vajban.check(t);
    assert.ok(all.some((i) => i.rule === "phrases"));
    assert.ok(!(await vajban.check(t, { editing: false })).some((i) => vajban.editingRules.includes(i.rule)));
    const some = await vajban.check(t, { editing: { phrases: false } });
    assert.ok(!some.some((i) => i.rule === "phrases"));
    assert.deepEqual(await vajban.check(t, { editing: true }), all);
    assert.deepEqual(await vajban.check(t, { editing: { phrases: true } }), all);
});

test("fix(): «درست‌کن», and the typing fixes alone", async () => {
    assert.equal((await vajban.fix(SAMPLE)).text, "او می‌رود و کتاب‌ها را می‌خواند. باوجوداین او گفت که خیلی خسته‌ام.");
    assert.equal((await vajban.fix(SAMPLE, { level: "certain" })).text, (await vajban.fix(SAMPLE)).text);
    assert.equal((await vajban.fix(SAMPLE, { level: "auto" })).text, "او می‌رود و کتاب‌ها را می‌خواند. با این وجود او گفت که خیلی خسته ام.");
    // never a yellow or blue card, never a card with two answers
    assert.equal((await vajban.fix("او یک خانه دار است و این موضوع مورد بررسی قرار گرفت.")).text, "او یک خانه دار است و این موضوع مورد بررسی قرار گرفت.");
    assert.equal((await vajban.fix("این کتاب رو خوندم.")).text, "این کتاب رو خوندم.");
    assert.deepEqual(await vajban.fix(""), { text: "", applied: [] });
});

test("fix(): digits", async () => {
    assert.equal((await vajban.fix("سال 1402 ساخته شد.")).text, "سال 1402 ساخته شد.");
    assert.equal((await vajban.fix("سال 1402 ساخته شد.", { digits: true })).text, "سال ۱۴۰۲ ساخته شد.");
});

test("fix(): `applied`, made one after another, gives the text", async () => {
    const texts = [SAMPLE, ...corpus().filter((_, i) => i % 60 === 0).map((c) => c.text)];
    for (const t of texts) {
        for (const options of [{}, { level: "auto" }, { digits: true }]) {
            const { text, applied } = await vajban.fix(t, options);
            let cur = t;
            for (const a of applied) {
                assert.equal(cur.slice(a.start, a.end), a.text);
                cur = cur.slice(0, a.start) + a.replacements[0] + cur.slice(a.end);
            }
            assert.equal(cur, text);
            if (options.level === "auto") assert.ok(applied.every((a) => a.auto));
        }
    }
});

test("issues are well formed over a sample of the corpus", async () => {
    const SEVERITIES = ["error", "warning", "suggestion"];
    for (const { text } of corpus().filter((_, i) => i % 25 === 0)) {
        let last = -1;
        for (const i of await vajban.check(text)) {
            assert.equal(text.slice(i.start, i.end), i.text);
            assert.ok(SEVERITIES.includes(i.severity));
            assert.ok(i.message && typeof i.message === "string" && !/[⁢-⁤]/.test(i.message));
            assert.ok(Array.isArray(i.replacements) && i.replacements.every((r) => typeof r === "string"));
            assert.equal(typeof i.auto, "boolean");
            if (i.auto) assert.equal(i.replacements.length, 1);
            assert.ok(i.start >= last - 1000);
            last = i.start;
        }
    }
});

test("calls at once give what calls one by one give", async () => {
    const texts = corpus().filter((_, i) => i % 97 === 0).map((c) => c.text);
    const one = [];
    for (const t of texts) one.push(await vajban.check(t, { plural: "apart" }), await vajban.check(t));
    const all = await Promise.all(texts.flatMap((t) => [vajban.check(t, { plural: "apart" }), vajban.check(t)]));
    assert.deepEqual(all, one);
});

test("invalid arguments are a TypeError", async () => {
    for (const args of [[1], [null], [undefined], ["x", { plural: "x" }], ["x", { foo: 1 }], ["x", { editing: { nope: false } }], ["x", { editing: "no" }], ["x", { colloquial: "yes" }], ["x", { level: "auto" }], ["x", "options"]]) {
        await assert.rejects(vajban.check(...args), TypeError, JSON.stringify(args));
    }
    await assert.rejects(vajban.fix("x", { level: "all" }), TypeError);
    await assert.rejects(vajban.fix("x", { digits: 1 }), TypeError);
    // a failed call does not stop the next
    assert.deepEqual(await vajban.check("این متن درست است."), []);
});

test("dist: minified, no source maps", () => {
    const dist = new URL("../dist/", import.meta.url);
    const files = readdirSync(dist, { recursive: true }).map(String);
    assert.ok(!files.some((f) => f.endsWith(".map")));
    for (const f of files.filter((f) => f.endsWith(".cjs"))) {
        const js = readFileSync(new URL(f, dist), "utf8");
        assert.ok(!/sourceMappingURL/.test(js), f);
        // (minified: the line breaks left are those inside template strings)
        assert.ok(js.length / js.split("\n").length > 150 && !/\n {4}\S/.test(js.replace(/`[^`]*`/g, "")), `${f} is not minified`);
    }
});

test("ocr(): the words of an OCR text the checker cannot read, each with what it may be", async () => {
    // from the OCR of a book (بوف کور): a word cut by a space, words run together, letters OCR confuses, an «س» too
    // many, a last letter lost, «ب» joined as old books print it, a word nothing accounts for
    const text = "من شرو ع کردم ازارتباط و دادهکه جادوثی خسودم ترسنا چراع بدیوار خنزر در ختهای جلور فتم. این متن درست است.";
    const got = (await vajban.ocr(text)).map((s) => [s.text, s.kind, s.suggestions[0]]);
    assert.deepEqual(got, [
        ["شرو ع", "broken", "شروع"],
        ["ازارتباط", "joined", "از ارتباط"],
        ["دادهکه", "joined", "داده که"],
        ["جادوثی", "letters", "جادویی"],
        ["خسودم", "letters", "خودم"],
        ["ترسنا", "letters", "ترسناک"],
        ["چراع", "letters", "چراغ"],
        ["بدیوار", "old", "به دیوار"],
        ["خنزر", "unknown", undefined],
        ["در ختهای", "broken", "درختهای"],
        ["جلور فتم", "broken", "جلو رفتم"]
    ]);
    for (const s of await vajban.ocr(text)) assert.equal(text.slice(s.start, s.end), s.text);
    // words the lexicon has from its corpus, which has OCR's errors too; a space printed as a ZWNJ; «می» run into the word
    // before its verb; words run together as old books print them; and verbs with «بر/در», compounds, «به» kept
    const known = "آنچه راکه دیدم درحالت خواب استاد حمامی‌که آب ریخت سرمیکشیدم رانمیدانستم یکنفر آمد. برداشتم و درآمد، قدیمی‌ترین شبکه‌ها و آب‌وهوای باهوش.";
    assert.deepEqual((await vajban.ocr(known)).map((s) => [s.text, s.kind, s.suggestions[0]]), [
        ["راکه", "joined", "را که"],
        ["درحالت", "joined", "در حالت"],
        ["حمامی‌که", "joined", "حمامی که"],
        ["سرمیکشیدم", "joined", "سر می‌کشیدم"],
        ["رانمیدانستم", "joined", "را نمی‌دانستم"],
        ["یکنفر", "old", "یک نفر"]
    ]);
    // a clean text: nothing; spoken words, names and words with affixes are known
    assert.deepEqual(await vajban.ocr("این متن درست است و من کتاب‌هایم را برداشتم. گفتم نمیدونم."), []);
    // a verb with its prefix («درمی‌داد», not «در می‌داد»); «ها» and a possessive after a ZWNJ
    assert.deepEqual(await vajban.ocr("تن درمی‌داد و درنمی‌آمد و تن درمیداد. شقیقه‌هایش و سنبه‌هایش."), []);
    await assert.rejects(vajban.ocr(1), TypeError);
});

test("ocrFix(): the sure kinds' first suggestion put in, the rest returned; a second run changes nothing", async () => {
    const text = "من شرو ع کردم ازارتباط و آنچه راکه دیدم وجسود. استاد حمامی‌که آب ریخت بدیوار.";
    const r = await vajban.ocrFix(text);
    // 1.14.0: with the certain spelling, also an old book's joined «ب» («بدیوار»)
    assert.equal(r.text, "من شروع کردم از ارتباط و آنچه را که دیدم وجسود. استاد حمامی که آب ریخت به دیوار.");
    assert.deepEqual(r.applied.map((s) => [s.text, s.kind]), [["شرو ع", "broken"], ["ازارتباط", "joined"], ["راکه", "joined"], ["حمامی‌که", "joined"], ["بدیوار", "old"]]);
    assert.deepEqual(r.skipped.map((s) => [s.text, s.kind]), [["وجسود", "letters"]]);
    for (const s of [...r.applied, ...r.skipped]) assert.equal(text.slice(s.start, s.end), s.text);
    assert.equal((await vajban.ocrFix(r.text)).text, r.text);
    // other kinds when asked; a clean text unchanged
    assert.equal((await vajban.ocrFix(text, { kinds: ["letters", "old"], spelling: "auto" })).text, text);
    assert.equal((await vajban.ocrFix(text, { kinds: ["letters", "old"], loose: true, spelling: "auto" })).text, "من شرو ع کردم ازارتباط و آنچه راکه دیدم وجود. استاد حمامی‌که آب ریخت به دیوار.");
    // careful (the default): two letters that join not set apart; loose: every first guess
    const joining = "من منکه دیدم بهمین خاطر آمدم.";
    const kept = await vajban.ocrFix(joining, { spelling: false });
    assert.equal(kept.text, joining);
    assert.deepEqual(kept.skipped.map((s) => s.text), ["منکه", "بهمین"]);
    assert.equal((await vajban.ocrFix(joining, { loose: true, spelling: false })).text, "من من که دیدم به مین خاطر آمدم.");
    // the spelling after reads «بهمین» right; the certain fixes «منکه» too, the silent ones not
    assert.equal((await vajban.ocrFix(joining)).text, "من من که دیدم به همین خاطر آمدم.");
    assert.equal((await vajban.ocrFix(joining, { spelling: true })).text, "من من که دیدم به همین خاطر آمدم.");
    assert.equal((await vajban.ocrFix(joining, { spelling: "auto" })).text, "من منکه دیدم به همین خاطر آمدم.");
    // the certain red fixes, never the language-editing ones; a word the rules write their own way is theirs
    const book = await vajban.ocrFix("آنچه که اطاق را بزحمت دیدم بی اختیار گفتم.");
    assert.equal(book.text, "آنچه که اتاق را به‌زحمت دیدم بی‌اختیار گفتم.");
    assert.ok(!book.applied.length);
    assert.deepEqual(book.spelling.map((i) => i.rule).sort(), ["bi-prefix", "lexicon", "lexicon"]);
    // what the spelling step writes, OCR never takes apart again; a verb after «ب» is no «به»
    for (const t of ["پس‌از آن رفتم.", "درصورتی‌که بیاید.", "مثل آب تربت بچکانم."]) assert.equal((await vajban.ocrFix(t)).text, t, t);
    const clean = "این متن درست است و من کتاب‌هایم را برداشتم.";
    assert.deepEqual(await vajban.ocrFix(clean), { text: clean, applied: [], skipped: [], spelling: [] });
    // then the fixes the site makes by itself, unless spelling: false
    const spaced = "من شرو ع کردم ازارتباط ، میخواستم بگویم.";
    const s = await vajban.ocrFix(spaced);
    assert.equal(s.text, "من شروع کردم از ارتباط، می‌خواستم بگویم.");
    assert.deepEqual(s.spelling.map((i) => i.rule).sort(), ["mi-prefix", "punctuation"]);
    assert.ok(s.spelling.every((i) => i.auto));
    const asPrinted = await vajban.ocrFix(spaced, { spelling: false });
    assert.equal(asPrinted.text, "من شروع کردم از ارتباط ، میخواستم بگویم.");
    assert.deepEqual(asPrinted.spelling, []);
    await assert.rejects(vajban.ocrFix(spaced, { spelling: "no" }), TypeError);
    await assert.rejects(vajban.ocrFix(spaced, { spelling: "print", kinds: ["nope"] }), TypeError);
    // 1.14.0: what OCR makes of the ezafe and the tanvin, fixed as the site fixes it by itself
    const marks = await vajban.ocrFix('همۀٔ سنگها و هم ٔآنها را دیدم ولی اصلا" نفهمیدم و او گفت "اصلا" و رفت.', { kinds: [] });
    assert.equal(marks.text, "همۀ سنگها و همۀ آنها را دیدم ولی اصلاً نفهمیدم و او گفت «اصلاً» و رفت.");
    await assert.rejects(vajban.ocrFix(text, { kinds: ["nope"] }), TypeError);
    await assert.rejects(vajban.ocrFix(1), TypeError);
});

test("1.25.0: ocrFix with spelling: \"print\" keeps how the printed words look", async () => {
    const old = "اینرا بموجب قانون میتواند می کند وجواب داد خانه ها . ترا دیدم كه دوره قانون گذاری ازارتباط";
    const r = await vajban.ocrFix(old, { spelling: "print" });
    // «می کند» → «می‌کند», «خانه ها» → «خانه‌ها», « .» → «.», «ك» → «ک»; the print's own joins and spellings stay
    // («اینرا»، «بموجب»، «میتواند»، «ترا»، «دوره»، «قانون گذاری»), and no OCR split is made unless asked for
    assert.equal(r.text, "اینرا بموجب قانون میتواند می‌کند وجواب داد خانه‌ها. ترا دیدم که دوره قانون گذاری ازارتباط");
    assert.deepEqual(r.applied, []);
    assert.ok(r.skipped.some((s) => s.text === "ازارتباط"));
    assert.ok(r.spelling.every((i) => ["mi-prefix", "plural-ha", "punctuation", "normalize-characters"].includes(i.rule)));
    // the spelling list replays: each fix's offsets are into the text just before it
    let replay = old;
    for (const i of r.spelling) replay = replay.slice(0, i.start) + i.replacements[0] + replay.slice(i.end);
    assert.equal(replay, r.text);
    // given kinds, the careful splits of those kinds, as without "print"
    assert.equal((await vajban.ocrFix("ازارتباط وجواب", { spelling: "print", kinds: ["joined"] })).text, "از ارتباط و جواب");
    // loose alone: the default kinds, every first guess
    assert.equal((await vajban.ocrFix("ازارتباط وجواب", { spelling: "print", loose: true })).text, "از ارتباط و جواب");
    // a second run changes nothing
    assert.equal((await vajban.ocrFix(r.text, { spelling: "print" })).text, r.text);
    const same = async (t, want = t) => {
        const once = (await vajban.ocrFix(t, { spelling: "print" })).text;
        assert.equal(once, want, t);
        assert.equal((await vajban.ocrFix(once, { spelling: "print" })).text, once, `again: ${t}`);
    };
    // a letter, a hamza, an ezafe, a joined «ب» or «را» is never touched, not even riding on a mark's fix
    for (const t of ["آهنک", "مسئله", "رییس", "خانهٔ ما", "بدیوار", "اورا"]) await same(t);
    // the engine gives a word's fixes as one: only the mark's space is taken from it
    await same("رفت،میکند", "رفت، میکند");
    await same("رفت ،میکند", "رفت، میکند");
    await same("همین قرار،جرأت نمیکردم", "همین قرار، جرأت نمیکردم");
    await same("خنجر بشود،دگمهٔ", "خنجر بشود، دگمهٔ");
    await same("آمد ،فرمانفرما", "آمد، فرمانفرما");
    await same("نشد ،بمحض", "نشد، بمحض");
    // Arabic «ي/ك/ى» everywhere in a word, even with letters between them
    await same("كه يكي از كتابهاي كوچك", "که یکی از کتابهای کوچک");
    await same("مي‌كند", "می‌کند");
    await same("كوچك ،بزرگ", "کوچک، بزرگ");
    await same("بعضي ها و بانك ها", "بعضی‌ها و بانک‌ها");
    await same("خيلي ها", "خیلی‌ها");
    await same("رفت.\n  آمد");
    // no space between two words touched; a ZWNJ next to a space is left
    for (const t of ["کتاب  خوب", "می \u200cخواهم"]) await same(t);
    // a long run of marks with no space, done in one call
    await same("رفت.".repeat(60), Array(60).fill("رفت.").join(" "));
    // nothing apart is joined: a ZWNJ after a letter that does not join stays («و‌معلوم»), so does one by a ZWJ
    for (const t of ["و‌معلوم در‌فصول", "ﻣﯽ‌ﮐﻨﺪ", "می\u200d\u200cکند"]) await same(t);
    // no mark is changed: dashes, dot runs, Latin marks, a mirrored pair, «ﷲ»
    for (const t of ["رفت - آمد", "گفت ... بود.......... ۱۲", "»هالی« آمد", "الحمدﷲ"]) await same(t);
    // only spaces by marks moved, all in one call; a ZWNJ before «است» may become a space
    await same("می کند .می رود .می آید .", "می‌کند. می‌رود. می‌آید.");
    await same("الف ،ب ،ج ،د ،ه", "الف، ب، ج، د، ه");
    await same("رفته‌است", "رفته است");
    await same("كتاب يك", "کتاب یک");
});

test("1.14.1: a guess never rides on a certain fix's card, and no rule reads a word's piece as a word", async () => {
    const red = async (t) => (await vajban.check(t)).filter((i) => i.severity === "error").flatMap((i) => i.replacements);
    // the kashida, the RLM, the presentation forms: one red card, the character's fix, no guess for «مجب» or «موبه»
    assert.deepEqual(brief(await vajban.check("او مجبـــور شد.")), [["مجبـــور", "error", ["مجبور"], "normalize-characters"]]);
    assert.deepEqual(brief(await vajban.check("موبه‏مو گفت.")), [["موبه‏مو", "error", ["موبه‌مو"], "normalize-characters"]]);
    assert.deepEqual(brief(await vajban.check("ﻣﺷروﻋﯾﺗﯽ نظام")), [["ﻣﺷروﻋﯾﺗﯽ", "error", ["مشروعیتی"], "normalize-characters"]]);
    // the guess («دارند») stays its own blue card; the red card makes only the certain edit
    assert.deepEqual(await red("دارن؟؟؟؟"), ["دارن؟"]);
    assert.equal((await vajban.fix("دارن؟؟؟؟")).text, "دارن؟");
    assert.deepEqual(await red("يكة نان"), ["یکة"]);
    // a ZWJ between two letters does nothing: gone when the word without it is a word and a ZWNJ there cuts no two words
    assert.deepEqual(brief(await vajban.check("گ\u200Dوهر، ن\u200Dوروز")).map((b) => b.slice(1, 3)), [["error", ["گوهر،"]], ["error", ["نوروز"]]]);
    assert.equal((await vajban.fix("گ\u200Dوهر، ن\u200Dوروز")).text, "گوهر، نوروز");
    assert.deepEqual(brief(await vajban.check("او می\u200Dخواهد برود.")), [["می\u200Dخواهد", "warning", ["می\u200Cخواهد"], "invisible"]]);
});

// 1.24.0, the all-rules audit
test("check(): a text that begins with a BOM gets its fixes in the right place", async () => {
    const issues = await vajban.check("﻿ داروي سيخ");
    assert.deepEqual(issues.filter((i) => i.rule === "normalize-characters").map((i) => [i.text, i.replacements[0]]), [["داروي", "داروی"], ["سيخ", "سیخ"]]);
    assert.equal(issues[0].text, "﻿");
    assert.match(issues[0].message, /BOM/);
});

test("fix(): a second call changes nothing", async () => {
    for (const text of ["«وقتی برگشتم یخ کردم!امیدوارم خوب باشی…» میدونم میخوام برگردم!دستمو میگیری؟", "گل] زیبا ترین درو ( بخصوص کبد ) مي دادند !خدا"]) {
        const once = (await vajban.fix(text)).text;
        assert.equal((await vajban.fix(once)).text, once);
        assert.deepEqual((await vajban.check(once)).filter((i) => i.auto), []);
    }
});
