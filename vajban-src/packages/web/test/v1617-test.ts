import assert from "assert";
import { TextlintKernel } from "@textlint/kernel";
import { DEFAULT_SETTINGS, Msg, isCertainMsg, isAuto, isBlue, isChoice, makeLint, applyCertain, applyFix, convertDigits, digitFixes } from "../src/lint-setup";
import { pingPong } from "./ping-pong";

/*
 * 1.6.17 (the owner: «جداکننده‌ها به رسم ویکی‌پدیای فارسی»): the decimal mark is «٫», the thousands separator «٬», «/» is
 * for dates and fractions. A number whose separator is wrong in every reading is red with its one right form; «۳.۵۰۰»
 * (three thousand five hundred, or three and a half) is red with both, unless the text says which. Dates in Latin
 * digits get the blue digit card, and a date glued to the next word the missing-space card. And the nouns made from a
 * compound verb take a ZWNJ (دستور خط، تبصرۀ ۱: «تصمیم‌گیری»، «به‌کارگیری»).
 */
const kernel = new TextlintKernel();
const lint = makeLint(kernel, DEFAULT_SETTINGS);
const at = (t: string, m: Msg) => t.slice(m.range[0], m.range[1]);
const NUMBER = /جداکنندۀ|ممیز|رقم فارسی|در عدد نمی‌آید|«۰۰۰»|بخش صحیحش/;
/** The number cards on `w` in `t`. */
const numberCards = async (t: string, w: string) => (await lint(t)).filter((m) => m.ruleId === "punctuation" && m.fix && NUMBER.test(m.message) && at(t, m).includes(w));

describe("1.6.17: number separators (Persian Wikipedia)", function () {
    this.timeout(180000);
    it("red with one fix: grouping, a decimal, «۰۰۰», a zero integer part", async () => {
        const cases: Array<[string, string]> = [
            ["۱٫۲۵۰٫۰۰۰", "۱٬۲۵۰٬۰۰۰"],
            ["1.250.000", "۱٬۲۵۰٬۰۰۰"],
            ["۱،۲۵۰،۰۰۰", "۱٬۲۵۰٬۰۰۰"],
            ["300,000", "۳۰۰٬۰۰۰"],
            ["۳۰۰،۰۰۰", "۳۰۰٬۰۰۰"],
            ["1,250.75", "۱٬۲۵۰٫۷۵"],
            ["۳.۵", "۳٫۵"],
            ["۳٬۵", "۳٫۵"],
            ["۳۰۰٫۰۰۰", "۳۰۰٬۰۰۰"],
            ["۳۰۰.۰۰۰", "۳۰۰٬۰۰۰"],
            ["۳۰۰/۰۰۰", "۳۰۰٬۰۰۰"],
            ["۰.۲۵۰", "۰٫۲۵۰"]
        ];
        for (const [n, want] of cases) {
            const t = `قیمت این کالا ${n} است.`;
            const ms = await numberCards(t, n);
            assert.strictEqual(ms.length, 1, `${n}: ${ms.map((m) => m.message).join(" | ")}`);
            const [m] = ms;
            assert.ok(isCertainMsg(m) && !isChoice(m) && !isAuto(m, t), `${n}: ${m.message}`);
            assert.strictEqual(m.fix!.text, want, n);
            assert.strictEqual(applyCertain(t, ms), `قیمت این کالا ${want} است.`, n);
        }
    });
    it("«۳.۵۰۰ کیلو»: red with two answers, «۳٬۵۰۰» (three thousand five hundred) and «۳٫۵۰۰» (a decimal); «درست‌کن» makes neither", async () => {
        const t = "وزن بار ۳.۵۰۰ کیلو است.";
        const ms = await numberCards(t, "۳.۵۰۰");
        assert.deepStrictEqual(ms.map((m) => m.fix!.text), ["۳٬۵۰۰", "۳٫۵۰۰"]);
        assert.ok(isCertainMsg(ms[0]) && isChoice(ms[0]) && !isAuto(ms[0], t), ms[0].message);
        assert.ok(/سه هزار و پانصد/.test(ms[0].message) && /اعشاری/.test(ms[0].message), ms[0].message);
        assert.ok(!isCertainMsg(ms[1]) && !isBlue(ms[1]));
        assert.ok(applyCertain(t, await lint(t)).includes("۳.۵۰۰"), "«درست‌کن» leaves it");
        // the same with «/»
        const s = "قیمت ۳۰۰/۲۵۰ تومان شد.";
        assert.deepStrictEqual((await numberCards(s, "۳۰۰/۲۵۰")).map((m) => m.fix!.text), ["۳۰۰٬۲۵۰", "۳۰۰٫۲۵۰"]);
    });
    it("the text decides: «٫» used for thousands elsewhere makes «۳٫۵۰۰» thousands; «.» used as a decimal makes «۳.۵۰۰» one", async () => {
        const t = "۱٫۲۵۰٫۰۰۰ تومان و ۳٫۵۰۰ تومان";
        const ms = (await lint(t)).filter((m) => m.ruleId === "punctuation" && m.fix && NUMBER.test(m.message));
        assert.deepStrictEqual(ms.map((m) => [at(t, m), m.fix!.text, isCertainMsg(m) && !isChoice(m)]), [["۱٫۲۵۰٫۰۰۰", "۱٬۲۵۰٬۰۰۰", true], ["۳٫۵۰۰", "۳٬۵۰۰", true]]);
        assert.strictEqual(applyCertain(t, ms), "۱٬۲۵۰٬۰۰۰ تومان و ۳٬۵۰۰ تومان");
        const d = "رشد ۲.۵ درصد بود و وزن ۳.۵۰۰ کیلو.";
        assert.deepStrictEqual((await numberCards(d, "۳.۵۰۰")).map((m) => [m.fix!.text, isChoice(m)]), [["۳٫۵۰۰", false]]);
        const g = "قیمت ۱.۲۵۰.۰۰۰ تومان و وزن ۳.۵۰۰ کیلو.";
        assert.deepStrictEqual((await numberCards(g, "۳.۵۰۰")).map((m) => [m.fix!.text, isChoice(m)]), [["۳٬۵۰۰", false]]);
    });
    it("no card: correct numbers, plain digit runs, versions, times, addresses, URLs; a fraction is never red", async () => {
        for (const t of [
            "وزن بار ۳٫۵۰۰ کیلو است.",
            "عدد ۳٫۵ است.",
            "قیمت ۳۰۰٬۰۰۰ تومان است.",
            "قیمت ۱٬۲۵۰٫۷۵ دلار است.",
            "سال ۱۴۰۳ بود و ۲۵۰۰۰۰۰ نفر آمدند.",
            "نسخۀ ۱.۶ آمد.",
            "ساعت ۱۲:۳۰ رسیدیم.",
            "نشانی https://x.com/2023/05/a را ببینید."
        ]) {
            const ms = (await lint(t)).filter((m) => m.ruleId === "punctuation" && NUMBER.test(m.message));
            assert.deepStrictEqual(ms.map((m) => m.message), [], t);
        }
        const v = "نسخۀ 1.6.15 منتشر شد.";
        assert.deepStrictEqual((await lint(v)).filter((m) => NUMBER.test(m.message)).map((m) => m.message), [], v);
        const f = "نسبت ۲/۵ است و معدلش ۱۷/۲۵ شد.";
        assert.ok((await lint(f)).every((m) => !(m.ruleId === "punctuation" && isCertainMsg(m))), f);
    });
    it("«۳،۵»: yellow (a decimal or a list), «٫» first", async () => {
        const t = "سال‌های ۸۸،۸۹ گذشت.";
        const ms = await numberCards(t, "۸۸،۸۹");
        assert.deepStrictEqual(ms.map((m) => m.fix!.text), ["۸۸٫۸۹", "۸۸، ۸۹"]);
        assert.ok(ms.every((m) => !isCertainMsg(m) && !isBlue(m)));
    });
    it("«همۀ عددها»: the separator cards in Latin digits too; not the two-answer ones", async () => {
        const t = "در سال 1402 قیمت 1.250.000 و وزن 3.5 و مقدار 3.500 بود.";
        const msgs = await lint(t);
        assert.strictEqual(digitFixes(msgs).length, 3);
        assert.strictEqual(convertDigits(t, msgs), "در سال ۱۴۰۲ قیمت ۱٬۲۵۰٬۰۰۰ و وزن ۳٫۵ و مقدار 3.500 بود.");
    });
});

describe("1.6.17: dates", function () {
    this.timeout(180000);
    it("«از تاریخ 1/8/90کلیهٔ پاسخ‌ها»: the blue digit card and the missing-space card", async () => {
        const t = "از تاریخ 1/8/90کلیهٔ پاسخ‌ها";
        const ms = await lint(t);
        const digits = ms.filter((m) => /رقم فارسی/.test(m.message));
        assert.deepStrictEqual(digits.map((m) => [at(t, m), m.fix!.text, isBlue(m)]), [["1/8/90", "۱/۸/۹۰", true]]);
        const glue = ms.filter((m) => /میان عدد و کلمۀ پس از آن/.test(m.message));
        assert.deepStrictEqual(glue.map((m) => [m.fix!.text, isCertainMsg(m), isAuto(m, t)]), [["1/8/90 کلیهٔ", true, false]]);
    });
    it("a date in Persian digits has no card; one in Latin digits the digit card", async () => {
        const t = "در تاریخ ۳۰/۴/۸۰ تصویب شد.";
        assert.deepStrictEqual((await lint(t)).filter((m) => m.ruleId === "punctuation").map((m) => m.message), []);
        for (const [d, want] of [["1402/05/12", "۱۴۰۲/۰۵/۱۲"], ["2023-05-12", "۲۰۲۳-۰۵-۱۲"]]) {
            const s = `در تاریخ ${d} آمد.`;
            const ms = await numberCards(s, d);
            assert.deepStrictEqual(ms.map((m) => [m.fix!.text, isBlue(m)]), [[want, true]], d);
        }
    });
});

describe("1.6.17: nouns made from a compound verb take a ZWNJ", function () {
    this.timeout(180000);
    it("«یاری گیری»، «تصمیم گیری»، «به کار گیری»، «فیلم برداری»، «تصمیم گیرنده»", async () => {
        const cases: Array<[string, string]> = [
            ["یاری گیری", "یاری‌گیری"],
            ["تصمیم گیری", "تصمیم‌گیری"],
            ["به کار گیری", "به‌کارگیری"],
            ["فیلم برداری", "فیلم‌برداری"],
            ["تصمیم گیرنده", "تصمیم‌گیرنده"]
        ];
        for (const [w, want] of cases) {
            const t = `این ${w} مهم بود.`;
            const fixed = applyCertain(t, (await lint(t)).filter((m) => at(t, m).includes(w.split(" ").pop()!) || at(t, m).includes(w)));
            assert.strictEqual(fixed, `این ${want} مهم بود.`, w);
        }
    });
    it("no card on the verb itself or on the right form", async () => {
        for (const t of ["من تصمیم می‌گیرم.", "او فیلم برداشت.", "این تصمیم‌گیری مهم بود.", "تصمیم گرفت که برود."]) {
            const ms = (await lint(t)).filter((m) => ["compound-verbs", "spaced-compounds", "word-spacing"].includes(m.ruleId));
            assert.deepStrictEqual(ms.map((m) => m.message), [], t);
        }
    });
});

describe("1.6.17: no ping-pong", function () {
    this.timeout(300000);
    it("after any fix, no card takes it back", async () => {
        for (const t of [
            "قیمت ۱٫۲۵۰٫۰۰۰ تومان و ۳٫۵۰۰ تومان و ۳.۵ کیلو و ۳۰۰،۰۰۰ نفر بود.",
            "وزن بار ۳.۵۰۰ کیلو و قیمت 1,250.75 دلار و 300,000 تومان بود.",
            "عدد ۰.۲۵۰ و ۳۰۰/۰۰۰ و ۳٬۵ و سال‌های ۸۸،۸۹ را دیدیم.",
            "از تاریخ 1/8/90کلیهٔ پاسخ‌ها و در تاریخ 1402/05/12 آمد.",
            "یاری گیری و تصمیم گیری و به کار گیری و فیلم برداری و تصمیم گیرنده مهم‌اند.",
            "مسئولیت پذیری و اطلاع رسانی و تصمیم گیری‌ها و یاری دهنده"
        ]) {
            for (const s of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, register: "spoken" as const }]) assert.deepStrictEqual(await pingPong(t, s), [], t);
        }
    });
    it("after a separator fix, the number has no card left", async () => {
        for (const t of ["قیمت ۱٫۲۵۰٫۰۰۰ تومان است.", "وزن ۳.۵ کیلو است.", "قیمت 300,000 تومان است."]) {
            const once = applyCertain(t, await lint(t));
            assert.notStrictEqual(once, t);
            assert.deepStrictEqual((await lint(once)).filter((m) => m.ruleId === "punctuation" && NUMBER.test(m.message)).map((m) => m.message), [], once);
        }
        // either answer of a two-answer card
        const t = "وزن بار ۳.۵۰۰ کیلو است.";
        for (const m of await numberCards(t, "۳.۵۰۰")) {
            const after = applyFix(t, m.fix!);
            assert.deepStrictEqual((await lint(after)).filter((x) => x.ruleId === "punctuation" && NUMBER.test(x.message)).map((x) => x.message), [], after);
        }
    });
});
