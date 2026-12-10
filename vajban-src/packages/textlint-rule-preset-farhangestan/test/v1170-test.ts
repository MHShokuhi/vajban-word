import TextLintTester from "textlint-tester";
import rule from "../src/rules/spelling";

/*
 * 1.17.0 (the owner: «ماع ارکاتر مکخ چرپند» got no card): a word of three letters at least that is in no list gets a
 * yellow card without a replacement; names and foreign words that the lists miss get it too (yellow: a maybe).
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const yellow = (text: string, ...words: string[]) => ({
    text,
    output: text,
    errors: words.map((w) => ({ message: `«${w}» در هیچ واژه‌نامه‌ای نیست؛ اگر نام یا واژۀ بیگانه نیست، احتمالاً غلط است.${SRC}` }))
});
const card = (text: string, n = 1) => ({ text, output: text, errors: Array.from({ length: n }, () => ({})) });
new TextLintTester().run("spelling: a word in no list (1.17.0)", rule, {
    valid: ["کتابها را خواندند و بیکاری بدتر شد.", "گزارشخبرگزاری"],
    invalid: [
        yellow("ماع آمد.", "ماع"),
        card("این مکخ است."),
        card("ماع ارکاتر مکخ چرپند", 4),
        // names the lists miss: yellow too (before 1.17.0 no card)
        card("منظره و منثره"),
        card("یوحان آمد."),
        card("در این دوران با موشا پیژاده آشنا شد."),
        // a Wikipedia form judged a misspelling: red with the judged correction
        { text: "این صعنت بزرگ است.", output: "این صعنت بزرگ است.", errors: [{ message: `«صعنت» غلط املایی است؛ درستش «صنعت» است${SRC}` }] },
        card("ووفورد بلافاصله پس از صحبت با او رفت."),
        card("فیلسوف و بنیان‌گذار پسخ رواقی بود.")
    ]
});
