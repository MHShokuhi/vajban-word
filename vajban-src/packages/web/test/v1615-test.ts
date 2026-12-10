import assert from "assert";
import { TextlintKernel } from "@textlint/kernel";
import { DEFAULT_SETTINGS, Msg, Settings, isCertainMsg, isAuto, isBlue, makeLint, applyFix } from "../src/lint-setup";
import { pingPong } from "./ping-pong";

/*
 * 1.6.15: the red errors that are wrong in every context and have one right form are made silently with the typing
 * fixes («اصلاح خودکار»): «بخصوص» → «به‌خصوص» (a joined «ب»), «تاثیر» → «تأثیر» (the hamza list), «سئوال، حاظر، گزاشتم،
 * راجب» (the misspelling lists), «بارگزاری» (gozar), spoken «بزار، میخام», the ezafe typed as a hamza («خانهء»). Their
 * words with another reading stay red. With «اصلاح خودکار» off they are red cards, as before.
 */
const kernel = new TextlintKernel();
const at = (t: string, m: Msg) => t.slice(m.range[0], m.range[1]);
const lint = (s: Settings = DEFAULT_SETTINGS) => makeLint(kernel, s);
const alint = (s: Settings = DEFAULT_SETTINGS) => makeLint(kernel, s, false, true);

/** The page with «اصلاح خودکار» on: the automatic fixes, round after round (app.ts autoFix), never on `guard`. */
async function autoFixed(text: string, s: Settings = DEFAULT_SETTINGS, guard: [number, number] | null = null): Promise<{ text: string; count: number }> {
    let cur = text;
    let count = 0;
    for (let round = 0; round < 5; round++) {
        const msgs = round === 0 ? await lint(s)(cur) : await alint(s)(cur);
        const c = msgs
            .filter((m) => isAuto(m, cur) && !(guard && m.fix!.range[0] <= guard[1] && m.fix!.range[1] >= guard[0]))
            .sort((a, b) => a.fix!.range[0] - b.fix!.range[0]);
        const pick: Msg[] = [];
        let end = -1;
        for (const m of c) if (m.fix!.range[0] >= end) (pick.push(m), (end = m.fix!.range[1]));
        if (!pick.length) break;
        for (const m of pick.reverse()) {
            const d = m.fix!.text.length - (m.fix!.range[1] - m.fix!.range[0]);
            cur = applyFix(cur, m.fix!);
            if (guard && m.fix!.range[1] <= guard[0]) guard = [guard[0] + d, guard[1] + d];
        }
        count += pick.length;
    }
    return { text: cur, count };
}
/** The red cards a word gets with «اصلاح خودکار» off: every certain message on it. */
const redOn = async (t: string, w: string, s: Settings = DEFAULT_SETTINGS) => (await lint(s)(t)).filter((m) => isCertainMsg(m) && at(t, m).includes(w)).map((m) => `${m.ruleId} ${m.fix!.text}`);

describe("1.6.15", function () {
    this.timeout(180000);
    it("«بخصوص» → «به‌خصوص» silently with «اصلاح خودکار» on; a red card with it off", async () => {
        const t = "این کتاب بخصوص برای کودکان نوشته شده است.";
        assert.strictEqual((await autoFixed(t)).text, "این کتاب به‌خصوص برای کودکان نوشته شده است.");
        assert.deepStrictEqual(await redOn(t, "بخصوص"), ["lexicon به‌خصوص"]);
    });
    it("each new class is made silently, in written and in spoken sentences", async () => {
        const cases: Array<[string, string]> = [
            ["او بعنوان مدیر و بخاطر تجربه‌اش انتخاب شد.", "او به‌عنوان مدیر و به‌خاطر تجربه‌اش انتخاب شد."],
            ["این موضوع بوجود آمد و بنظر من درست است.", "این موضوع به وجود آمد و به نظر من درست است."],
            ["این طرح تاثیر زیادی داشت و سوالات زیادی را پاسخ داد.", "این طرح تأثیر زیادی داشت و سؤالات زیادی را پاسخ داد."],
            ["متاسفانه رییس موسسه نیامد.", "متأسفانه رئیس مؤسسه نیامد."],
            ["سئوال لشگر را مطرح کرد.", "سؤال لشکر را مطرح کرد."],
            ["او را آنجا گزاشتم و رفتم.", "او را آنجا گذاشتم و رفتم."],
            ["مطلبی راجب به این کتاب نوشت.", "مطلبی راجع به این کتاب نوشت."],
            ["فایل در حال بارگزاری است و از شما سپاسگذار هستیم.", "فایل در حال بارگذاری است و از شما سپاسگزار هستیم."],
            ["مقالهء او را خواندم.", "مقالۀ او را خواندم."],
            // spoken sentences
            ["بزار ببینم چی میشه، میخام برم خونه.", "بذار ببینم چی می‌شه، می‌خوام برم خونه."],
            ["بخدا من سوال داشتم و بخصوص اینو میخواستم بدونم.", "به خدا من سؤال داشتم و به‌خصوص اینو می‌خواستم بدونم."]
        ];
        for (const [t, want] of cases) assert.strictEqual((await autoFixed(t)).text, want, t);
    });
    it("they count in the batch (the «n fixed» line) and the word at the caret waits", async () => {
        const t = "این طرح تاثیر داشت و بخصوص";
        const r = await autoFixed(t);
        assert.strictEqual(r.count, 2);
        // the caret on «بخصوص» (being typed): only «تاثیر» now
        const g = await autoFixed(t, DEFAULT_SETTINGS, [t.length - 5, t.length]);
        assert.strictEqual(g.text, "این طرح تأثیر داشت و بخصوص");
    });
    it("what has another reading stays red, never silent", async () => {
        const red = async (t: string, w: string) => {
            const ms = (await lint()(t)).filter((m) => isCertainMsg(m) && at(t, m).includes(w));
            assert.ok(ms.length > 0, `${w}: no red card in «${t}»`);
            assert.ok(ms.every((m) => !isAuto(m, t)), `${w} made silently in «${t}»`);
        };
        await red("گذشته را بخاطر بسپار.", "بخاطر"); // «به خاطر سپردن»
        await red("او بطرف مقابل گفت.", "بطرف"); // «به طرف مقابل»
        await red("این کالا مقرون بصرفه است.", "بصرفه");
        await red("او قلم بدست نشست.", "بدست");
        await red("به او رای دادند.", "رای"); // also a name: «ساتیاجیت رای»
        await red("سرهنگ راس آمد.", "راس");
        await red("در این ضمینه حرف زد.", "ضمینه"); // the homophone list: «ضمیمه» mistyped, «خان‌طومان»، «درسده»
        await red("در حال حاظر آمد.", "حاظر");
        await red("مطلبی راجب این کتاب نوشت.", "راجب"); // «راجع به این»: the fix «راجع» alone is not enough
        await red("ابوبکر بزار در مسند خود آورده است.", "بزار"); // a name, in a written sentence
        await red("سلسلهٔ خشگی در این دره بود.", "خشگی");
        await red("یادش بخیر.", "بخیر");
        // «به عنوان» (spaced): «به» + a noun is possible («به دلیل محکمی»)
        await red("او به عنوان مدیر آمد.", "به عنوان");
        // the other red lists keep their cards: «بعد از» (also «بُعد از»), the alef-madd list, «خانه ی»
        await red("بعد از ظهر آمد.", "بعد از");
        const madd = "این اهنگ را انها دوست دارند.";
        const mm = (await lint()(madd)).filter((m) => /^«آ» با مد/.test(m.message));
        assert.ok(mm.length === 2 && mm.every((m) => isCertainMsg(m) && !isAuto(m, madd)));
        await red("کلید خانه ی دوستم را گم کردم.", "خانه ی");
    });
    it("a Balochi «ءُ» and a word drawn out with kashidas are left alone", async () => {
        const b = "درشان کته ءُنوروزی جژنءَبرجم";
        assert.ok((await lint()(b)).every((m) => !isAuto(m, b) || m.ruleId !== "ezafe-he"));
        const k = "بـرای رای دادن";
        assert.ok((await lint()(k)).every((m) => !(isAuto(m, k) && m.ruleId === "lexicon")));
    });
    it("not in a Kurdish line", async () => {
        const t = "ئەم کتێبە زۆر باشە بخصوص تاثیر";
        assert.strictEqual((await autoFixed(t)).text, t);
    });
    it("in every plural mode and with «کل متن محاوره‌ای است»", async () => {
        for (const s of [{ ...DEFAULT_SETTINGS, pluralMode: "apart" }, { ...DEFAULT_SETTINGS, pluralMode: "required-only" }, { ...DEFAULT_SETTINGS, colloquialText: true }]) {
            assert.strictEqual((await autoFixed("بخصوص تاثیر سئوال، بزار ببینم چی میشه", s)).text, "به‌خصوص تأثیر سؤال، بذار ببینم چی می‌شه", JSON.stringify(s));
        }
    });
    it("no ping-pong", async () => {
        for (const t of [
            "این کتاب بخصوص برای کودکان است و بعنوان هدیه بوجود آمد.",
            "متاسفانه تاثیرات سوالاتی که رییس موسسه پرسید بنظرم کم بود.",
            "سئوال لشگر حاظر راجب به بارگزاری خبرگذاری را گزاشتم.",
            "بزارید ببینم میخام بخابم، مقالهء او را بخدا خواندم.",
            "بخاطر بسپار که بصورت های مختلف بجای خود بخیر برگشت."
        ]) {
            for (const s of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, register: "spoken" as const }]) assert.deepStrictEqual(await pingPong(t, s), [], t);
        }
    });
    it("«میم نهی» is a blue suggestion (the owner: «مایی» in «تو هم مثل خواهر مایی» is «ما» + «یی»)", async () => {
        const vpa = async (t: string) => (await lint()(t)).filter((m) => m.ruleId === "verb-prefix-alef");
        const t = "و می‌گن تو هم مثل خواهر مایی";
        const a = await vpa(t);
        assert.ok(a.length === 1 && isBlue(a[0]) && !isCertainMsg(a[0]) && !isAuto(a[0], t), JSON.stringify(a));
        assert.deepStrictEqual(await vpa("میازار"), []);
        const b = await vpa("مآزار");
        assert.ok(b.length === 1 && isBlue(b[0]) && b[0].fix?.text === "میازار" && !isCertainMsg(b[0]), JSON.stringify(b));
        // «ب» and «ن» stay red
        const n = await vpa("نافتاد.");
        assert.ok(n.length === 1 && isCertainMsg(n[0]) && n[0].fix?.text === "نیفتاد");
    });
    it("the owner: «خونه ی ما» is red («خونۀ ما»), a word of the colloquial bank, in a spoken sentence; not silent", async () => {
        const t = "خواهرم کیست داشته عمل کرده اومده خونه ی ما.";
        const e = (await lint()(t)).filter((m) => m.ruleId === "ezafe-he");
        assert.deepStrictEqual(e.map((m) => `${isCertainMsg(m) ? "R" : "-"}${isAuto(m, t) ? "auto" : ""} ${at(t, m)}→${m.fix?.text}`), ["R خونه ی→خونۀ"]);
        for (const s of [{ ...DEFAULT_SETTINGS, register: "spoken" as const }, { ...DEFAULT_SETTINGS, colloquialText: true }]) {
            assert.deepStrictEqual((await lint(s)(t)).filter((m) => m.ruleId === "ezafe-he" && isCertainMsg(m)).map((m) => m.fix!.text), ["خونۀ"], JSON.stringify(s));
        }
        // with a half-space, «ی‌», a run of spaces; a «ـیه/ـوه» word
        for (const [x, w] of [["رفتم خونه‌ی خاله‌م.", "خونۀ"], ["رفتم خونه ی‌ خاله‌م.", "خونۀ"], ["رفتم خونه   ی خاله‌م.", "خونۀ"], ["نحوه ی کار را گفت.", "نحوۀ"]]) {
            assert.deepStrictEqual((await lint()(x)).filter((m) => m.ruleId === "ezafe-he" && isCertainMsg(m)).map((m) => m.fix!.text), [w], x);
        }
        // not two real words: the letter «ی» in a list, «ی» before no word or before «که»
        for (const x of ["حروف الف، ب، ی را بنویس.", "تو دیوونه ی؟", "یه خونه ی که داشتیم فروختیم.", "سراغ ن و ه ی می‌ره."]) {
            assert.deepStrictEqual((await lint()(x)).filter((m) => m.ruleId === "ezafe-he" && isCertainMsg(m)), [], x);
        }
        assert.deepStrictEqual(await pingPong(t, DEFAULT_SETTINGS), []);
        // «بوسیله یک» → «به‌وسیله» (silently) keeps the certain ezafe of 1.6.8: «به‌وسیلۀ یک» (red); «به‌وسیله ی او»: one card
        const v = "دو جوشن خازن بوسیله یک باتری شارژ شد.";
        const fixed = (await autoFixed(v)).text;
        assert.strictEqual(fixed, "دو جوشن خازن به‌وسیله یک باتری شارژ شد.");
        assert.deepStrictEqual((await lint()(fixed)).filter((m) => m.ruleId === "ezafe-he" && isCertainMsg(m)).map((m) => m.fix!.text), ["به‌وسیلۀ"]);
        const v2 = "این کار به‌وسیله ی او انجام شد.";
        assert.deepStrictEqual((await lint()(v2)).filter((m) => m.ruleId === "ezafe-he").map((m) => `${at(v2, m)}→${m.fix!.text}`), ["به‌وسیله ی→به‌وسیلۀ"]);
        assert.deepStrictEqual(await pingPong(v, DEFAULT_SETTINGS), []);
        assert.deepStrictEqual(await pingPong(fixed, DEFAULT_SETTINGS), []);
    });
    it("the owner: «تومنو» offers «تومن رو» and «تو منو» (the word first after a number), «تومنی، تومنیا» no card; yellow, never silent", async () => {
        const on = async (t: string, w: string, s: Settings = DEFAULT_SETTINGS) => (await lint(s)(t)).filter((m) => at(t, m) === w);
        for (const s of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, register: "spoken" as const }]) {
            const t = "اگر این ۴۰ تومنو داده بودند";
            const c = await on(t, "تومنو", s);
            assert.deepStrictEqual(c.map((m) => m.fix!.text), ["تومن رو", "تو منو"], JSON.stringify(s));
            assert.ok(c.every((m) => !isCertainMsg(m) && !isBlue(m) && !isAuto(m, t)));
            assert.strictEqual((await autoFixed(t, s)).text, t);
            assert.deepStrictEqual(await on("این دو تومنیا رو بده من", "تومنیا", s), []);
            assert.deepStrictEqual(await on("این دو تومنی رو بگیر", "تومنی", s), []);
        }
        // no number and no verb next: «تو منو» first
        const t2 = "میدونی که تومنو خیلی دوست داری";
        assert.deepStrictEqual((await on(t2, "تومنو")).map((m) => m.fix!.text), ["تو منو", "تومن رو"]);
        assert.deepStrictEqual(await pingPong("اگر این ۴۰ تومنو داده بودند", DEFAULT_SETTINGS), []);
        assert.deepStrictEqual(await pingPong("این دو تومنیا رو بده من و این دو تومنی رو بگیر", DEFAULT_SETTINGS), []);
    });
    it("«بهش، بهشون» still no colour; digits never converted", async () => {
        const t = "بهش گفتم و بهشون گفتم ۳ بار و 3 بار.";
        const r = await autoFixed(t);
        assert.strictEqual(r.text.replace(/\u00a0/g, " "), t);
        assert.deepStrictEqual((await lint()(t)).filter((m) => /بهش/.test(at(t, m))), []);
    });
});
