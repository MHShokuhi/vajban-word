import TextLintTester from "textlint-tester";
import joinedWords from "../src/rules/joined-words";
import lexicon from "../src/rules/lexicon";
import spelling from "../src/rules/spelling";

/*
 * 1.27.0: real misspellings of the Dorost font's list that got no card (scripts/spelling/judged-dorost.tsv), and the two
 * classes behind many of them: an ending run into a silent «ه» where the half-space was lost («کردهاند»), and a hamza word
 * with a pronoun ending («سوالم»).
 */
const S_COPULA = " (دستور خط، «مجموعۀ ام…» ص ۴۲ و «ضمایر ملکی» ص ۴۴)";
const Z = "\u200c";
const he = (wrong: string, stem: string, suffix: string) => ({
    text: `آنها ${wrong} و رفتند.`,
    output: `آنها ${stem}${Z}${suffix} و رفتند.`,
    errors: [{ message: `«${suffix}» با نیم‌فاصله نوشته می‌شود: «${stem}${Z}${suffix}»${S_COPULA}` }]
});
new TextLintTester().run("joined-words: an ending run into a silent «ه» (1.27.0)", joinedWords, {
    valid: [
        // plurals too, or words of their own
        "شبهای بلند", "سرودهای ملی", "کردهای عراق", "رسیدهای بانکی", "دیدهای تازه", "خواستهای مردم", "ساختهای زبان",
        "خواستهایم از زندگی", "بختهایم را آزمودم.", "سودهایم را حساب کردم.", "نبردهایم تمام شد.", "زد و خوردهای خونین", "دست آوردهای تازه", "رفت و آمدهای شبانه", "مادهای باستان", "اژدهای هفت‌سر", "او را رهاند.", "ما تنهایم.", "چشم اندازهای زیبا"
    ],
    invalid: [
        he("کردهاند", "کرده", "اند"),
        he("بودهاید", "بوده", "اید"),
        he("شدهایم", "شده", "ایم"),
        he("شنیدهای", "شنیده", "ای"),
        {
            text: "پنجرهای باز.",
            output: "پنجرهای باز.",
            errors: [{ message: `اگر «پنجره» + «ای» است: «پنجره${Z}ای»؛ اگر جمع است: «پنجره${Z}های»${S_COPULA}` }]
        },
        he("میکردهاند", `می${Z}کرده`, "اند")
    ]
});
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const judged = (text: string, wrong: string, fix: string) => ({ text, output: text, errors: [{ message: `«${wrong}» غلط املایی است؛ درستش «${fix}» است${SRC}` }] });
new TextLintTester().run("spelling: judged misspellings of the Dorost list (1.27.0)", spelling, {
    valid: ["چای زنجفیل خورد.", "شهرهای بزرگ و جدیدترین خبرها."],
    invalid: [
        judged("نرم‌افزار را اپدیت کرد.", "اپدیت", "آپدیت"),
        judged("یک مروگر تازه نصب کرد.", "مروگر", "مرورگر"),
        judged("با متغییرها آشنا شد.", "متغییرها", "متغیرها")
    ]
});
new TextLintTester().run("lexicon: a hamza word with a pronoun ending (1.27.0)", lexicon, {
    valid: ["برادران رایت پرواز کردند.", "سؤالم این است."],
    invalid: [
        { text: "سوالم این است.", output: "سؤالم این است.", errors: [{ message: "بنا بر قاعدۀ همزه در دستور خط: «سؤالم» (نه «سوالم») (دستور خط، «نشانۀ همزه» و جدول ۳، ص ۵۲)" }] },
        { text: "من متاسفم.", output: "من متأسفم.", errors: [{ message: "بنا بر قاعدۀ همزه در دستور خط: «متأسفم» (نه «متاسفم») (دستور خط، «نشانۀ همزه» و جدول ۳، ص ۵۲)" }] }
    ]
});
