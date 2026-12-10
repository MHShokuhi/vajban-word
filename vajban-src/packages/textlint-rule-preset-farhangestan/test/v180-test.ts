import assert from "assert";
import TextLintTester from "textlint-tester";
import rule from "../src/rules/spelling";
import { strangeness } from "../src/util/speller";

/*
 * 1.8.0: a blue card for a word that looks like no Persian word (the owner: «الصالرتنر»), without a replacement.
 */

const blue = (text: string, word: string) => ({
    text,
    output: text,
    errors: [{ message: `«${word}» در هیچ واژه‌نامه‌ای نیست و شبیه هیچ واژۀ فارسی‌ای نیست؛ درست نوشته شده؟ (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))` }]
});
new TextLintTester().run("spelling: a word like no Persian word (1.8.0)", rule, {
    valid: [
        // rare words and foreign names in Persian letters: the lexicon has them, or they look like its words
        "شوارتزنگر و ماکیاولی و اسپیلبرگ در پیتزافروشی با فرانسوی‌ها نشستند.",
        "فیلم تازهٔ اسپیلبرگ را دیدیم.",
        // under six letters; the same word twice (a name or a term); beside a name; in Arabic; a verb with «می»
        "کمل کنم",
        "الصالرتنر را دیدم و باز الصالرتنر را دیدم.",
        "آقای الصالرتنر آمد.",
        "قال الصالرتنر فی الکتاب",
        "میذاریمشون",
        // touching Latin letters or digits
        "الصالرتنرABC و ۱۲الصالرتنر"
    ],
    invalid: [blue("شاید بهتر است کمل الصالرتنر کنم", "الصالرتنر"), blue("این لقثصفبچژ است.", "لقثصفبچژ")]
});

describe("strangeness (1.8.0)", () => {
    it("is low for words like Persian ones and high for a word typed at random", () => {
        for (const w of ["شوارتزنگر", "ماکیاولی", "اسپیلبرگ", "پیتزافروشی", "فرانسوی‌ها", "کتابخانه"]) assert.ok(strangeness(w) < 16, w);
        assert.ok(strangeness("الصالرتنر") >= 24);
    });
});
