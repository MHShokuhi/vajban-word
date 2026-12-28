import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import joinedWords from "../src/rules/joined-words";
import tarTarin from "../src/rules/tar-tarin";
import wordSpacing from "../src/rules/word-spacing";
import misspellings from "../src/rules/misspellings";

/* 1.29.0: right words that got a wrong card, found by running Pasban's list of loanwords through the checker. */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const judged = (text: string, wrong: string, fix: string) => ({ text, output: text, errors: [{ message: `«${wrong}» غلط املایی است؛ درستش «${fix}» است${SRC}` }] });

new TextLintTester().run("spelling: words judged right (1.29.0)", spelling, {
    valid: [
        "فوتوسنتز در گیاهان انجام می‌شود.", "او رذیل و متضرع بود.",
        // adjectives in «با», no preposition glued to a noun
        "او شاگرد باتربیت و باظرفیتی است.", "بازار بارونق شد.", "او آدم بادقت و منظمی است.",
        // with an ending
        "بقالی‌ها بسته بودند.",
        // no «به کس»، «به قالی»، «و راجی»، «با تون»
        "باشگاه بکس را دوست دارد.", "از بقالی سر کوچه خرید کردم.", "او آدم وراجی است.", "پلیس با باتون آمد."
    ],
    invalid: [
        // the same letters as a preposition and its noun: yellow, both readings
        ...[["او بادقت به تابلو نگاه کرد.", "بادقت", "با دقت"], ["بستنی باطعم پرتقال خریدم.", "باطعم", "با طعم"]].map(([text, w, two]) => ({
            text, output: text, errors: [{ message: `اگر «با» حرف اضافه است: «${two}»؛ اگر صفت است، «${w}» درست است${SRC}` }] })),
        { text: "در مصاحفه مطبوعاتی شرکت کرد.", output: "در مصاحفه مطبوعاتی شرکت کرد.", errors: [{ message: `«مصاحفه» در واژه‌نامه نیست؛ شاید «مصاحبه» یا «مصافحه»${SRC}` }] },
        judged("اسب‌ها را به استبل بردند.", "استبل", "اسطبل"),
        judged("با ملاغه آش را هم زد.", "ملاغه", "ملاقه"),
        judged("صدای غورباقه آمد.", "غورباقه", "قورباغه"),
        // the glued preposition keeps its card
        { text: "دردها را نمی‌شود بکسی گفت.", output: "دردها را نمی‌شود بکسی گفت.", errors: [{ message: `«بکسی» دو کلمۀ چسبیده است؛ حرف اضافه یا ربط کلمۀ جداست: «به کسی» (دستور خط، «به»، ص ۳۸)` }] },
        { text: "این کار بمن مربوط است.", output: "این کار بمن مربوط است.", errors: [{ message: `«بمن» دو کلمۀ چسبیده است؛ حرف اضافه یا ربط کلمۀ جداست: «به من» (دستور خط، «به»، ص ۳۸)` }] }
    ]
});
new TextLintTester().run("joined-words: «تکاثر» is no «تک‌اثر» (1.29.0)", joinedWords, {
    valid: ["او از تکاثر ثروت بیزار بود.", "جمع تکسیر را خواندیم.", "هواری بومدین آمد."],
    invalid: [{ text: "تکدرخت", output: "تک‌درخت", errors: [{}] }]
} as never);
new TextLintTester().run("tar-tarin: loanwords in «تر» (1.29.0)", tarTarin, {
    valid: ["این چپتر را خواندم.", "فیلم مونستر را دیدم.", "دیمتری آمد.", "هولتر قلب گذاشتند."],
    invalid: [{ text: "بزرگتر", output: "بزرگ‌تر", errors: [{}] }]
} as never);
new TextLintTester().run("word-spacing: «آنباکس» (1.29.0)", wordSpacing, { valid: ["گوشی را آنباکس کرد."], invalid: [{ text: "آنروز آمد.", output: "آن روز آمد.", errors: [{}] }] } as never);
new TextLintTester().run("misspellings: the spoken «ه» after a pronounced one (1.29.0)", misspellings, {
    valid: ["خیلی شبیهه داداشمه.", "متوجهه که چی میگم؟", "این کار اشتباهه."],
    invalid: [
        { text: "این وععده را داد.", output: "این وعده را داد.", errors: [{}] },
        // in a written sentence the slip stays red
        { text: "لطفاً توجهه کنید که مهلت تمام شده است.", output: "لطفاً توجه کنید که مهلت تمام شده است.", errors: [{}] }
    ]
} as never);
