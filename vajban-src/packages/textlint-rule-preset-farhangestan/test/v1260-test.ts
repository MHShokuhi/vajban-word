import TextLintTester from "textlint-tester";
import rule from "../src/rules/spelling";

/*
 * 1.26.0: the misspellings of the Ghalatyab font's list that got no red or yellow card, judged one by one
 * (scripts/spelling/judged-ghalatyab.tsv): red with a button. Some were in the blog list of accepted words («نیتجه»،
 * «مذخرف»)، some were read as an unsure spoken form («ازائه»: «ازا است»).
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const judged = (text: string, wrong: string, right: string) => ({ text, output: text, errors: [{ message: `«${wrong}» غلط املایی است؛ درستش «${right}» است${SRC}` }] });
new TextLintTester().run("spelling: judged misspellings of the Ghalatyab list (1.26.0)", rule, {
    valid: [
        // names, real words and spoken forms of the list, left out
        "آغاجانی و هریری آمدند.",
        "اروسی خانه را باز کرد.",
        // a form judged in 1.17.0 that is spoken too: no red card here
        "بچه‌ها بازی میکردن و خسته نباشی میگفتن.",
        "نماز ظهر را بگزاریم.",
        // spoken and possessive readings, found in the release review
        "ما سعیمون رو کردیم.",
        "برو حیدرو صدا کن.",
        "طلاش رو فروخت.",
        "نثرت خیلی روان است."
    ],
    invalid: [
        judged("در نیتجه آب کم شد.", "نیتجه", "نتیجه"),
        judged("حرف مذخرف نزن.", "مذخرف", "مزخرف"),
        judged("همنچین تمرین لازم است.", "همنچین", "همچنین"),
        judged("لیست دانش اموزان ابتدایی.", "اموزان", "آموزان"),
        judged("راه حل ازائه کنیم.", "ازائه", "ارائه"),
        judged("راه حل توتئه است.", "توتئه", "توطئه"),
        judged("روش جدید اینرنت ثابت.", "اینرنت", "اینترنت")
    ]
});
