import TextLintTester from "textlint-tester";
import assert from "assert";
import spelling from "../src/rules/spelling";
import { weakNearFrequent, unaccounted, spokenInflection } from "../src/util/speller";

/*
 * 1.19.1, the owner: «منن نموته برجورد گازیتا باذکنمک پیژاتنی» got no card at all, «نمی اف تا» none either. The let-offs:
 * - a long word cut into pieces seen 8 times («باذ» + «کن» + «مک»، «گا» + «رک» + «ران»): now 128 times, two letters 2,000;
 * - a rare Wikipedia form, a rare piece with endings, «ه» after a pronoun, «ن» before a noun («منن»، «بر» + «جورد»،
 *   «نمو» + «ت» + «ه»): one sure slip from a frequent word, a yellow guess;
 * - a pronoun then the spoken plural «ا» («گازی» + «ت» + «ا»);
 * - «می/نمی» then pieces that are words, no lone letter: a verb when joined (red) or with a letter at the end (yellow).
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const OCR = " (غلط‌یاب (کلمه‌های چسبیده و شکستۀ متن‌های اسکن‌شده؛ در دستور خط نیامده))";
const nolist = (w: string) => ({ message: `«${w}» در هیچ واژه‌نامه‌ای نیست؛ اگر نام یا واژۀ بیگانه نیست، احتمالاً غلط است.${SRC}` });
describe("spelling: words let off by weak readings (1.19.1)", function () {
    it("long words of rare pieces are in no list", function () {
        for (const w of ["باذکنمک", "پیژاتنی", "گارکران", "گازیتا"]) assert.ok(unaccounted(w), w);
        // real words and frequent pieces still are
        for (const w of ["گزارشخبرگزاری", "اسکندرشهر", "کتابمو", "کتابشه", "چشاتون"]) assert.ok(!unaccounted(w), w);
    });
    it("a weakly read word near a frequent one", function () {
        assert.strictEqual(weakNearFrequent("منن"), "متن");
        assert.strictEqual(weakNearFrequent("نموته"), "نمونه");
        assert.strictEqual(weakNearFrequent("برجورد"), "برخورد");
        // a dictionary word with an ending, however rare; frequent words
        for (const w of ["مدبران", "نمونه", "برخورد", "متن", "کتابش"]) assert.strictEqual(weakNearFrequent(w), null, w);
    });
    it("a pronoun then the spoken plural is no spoken form", function () {
        assert.ok(!spokenInflection("گازیتا", true));
        assert.ok(spokenInflection("چشاتون", true));
    });
});
new TextLintTester().run("spelling: weak let-offs (1.19.1)", spelling, {
    valid: ["جام می ناب", "نمی از چشمانش چکید.", "اونا می کنن و میرن.", "مدیران و مدبران کشور آمدند."],
    invalid: [
        {
            text: "منن نموته برجورد گازیتا باذکنمک پیژاتنی",
            output: "منن نموته برجورد گازیتا باذکنمک پیژاتنی",
            errors: [
                { message: `«منن» احتمالاً غلط است؛ شاید «متن»${SRC}` },
                { message: `«نموته» احتمالاً غلط است؛ شاید «نمونه»${SRC}` },
                { message: `«برجورد» احتمالاً غلط است؛ شاید «برخورد»${SRC}` },
                nolist("گازیتا"),
                { message: `«باذکنمک» در هیچ واژه‌نامه‌ای نیست و شبیه هیچ واژۀ فارسی‌ای نیست؛ درست نوشته شده؟${SRC}` },
                nolist("پیژاتنی")
            ]
        },
        { text: "گارکران", output: "گارکران", errors: [nolist("گارکران")] },
        { text: "نمی اف تا", output: "نمی اف تا", errors: [{ message: `«نمی اف تا» کلمه‌ای است که فاصله تکه‌تکه‌اش کرده؛ شاید «نمی‌افتاد» یا «نمی‌افتا»${OCR}` }] },
        { text: "نمی اف تد", output: "نمی اف تد", errors: [{ message: `«نمی اف تد» یک کلمه است که فاصله تکه‌تکه‌اش کرده: «نمی‌افتد»${OCR}` }] },
        { text: "من نمی تو انم بروم.", output: "من نمی تو انم بروم.", errors: [{ message: `«نمی تو انم» یک کلمه است که فاصله تکه‌تکه‌اش کرده: «نمی‌توانم»${OCR}` }] }
    ]
});
