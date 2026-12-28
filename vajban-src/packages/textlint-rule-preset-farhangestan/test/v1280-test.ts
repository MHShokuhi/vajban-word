import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";

/*
 * 1.28.0: a form judged a misspelling gets its red card alone in quotes or parentheses too (the owner pasted
 * «۷۷ غلط مثل «اپدیت»، «مروگر» و «ببنید»»); an unknown word there is still taken for a name.
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const message = (wrong: string, fix: string) => ({ message: `«${wrong}» غلط املایی است؛ درستش «${fix}» است${SRC}` });
const judged = (text: string, ...pairs: [string, string][]) => ({ text, output: text, errors: pairs.map(([w, f]) => message(w, f)) });
new TextLintTester().run("spelling: judged misspellings alone in quotes (1.28.0)", spelling, {
    valid: [
        "روستای «وخاور» را دیدم.",
        // a surname (Yılmaz Güney), taken off the judged list: seen in quotes in real text
        "فیلم‌های «گونای» را دیدم.",
        // the other signs of a name hold
        "«مروگر» (Morogar) را دیدم.",
        "ژنرال «مروگر» را دیدم.",
        "«پیپه»، «مروگر»، «پونکه» و «تویری» آمدند.",
        // names, taken off the judged list
        "در «واترولو» جنگیدند.", "«هوملز» و «کروش» آمدند.", "دل و جانتان شاد."
    ],
    invalid: [
        // a sign of a name after the closing quote: the yellow guess of before, no red card
        ...[
            "پسرش «مروگر» نام داشت.",
            "او را «مروگر» نامیدند.",
            "«مروگر» روستایی در آلمان است.",
            "«مروگر» (به آلمانی: Morogar) بازیکن است.",
            "«مروگر»، پدر او، آمد."
        ].map((text) => ({ text, output: text, errors: [{ message: `«مروگر» در واژه‌نامه نیست؛ شاید «مرورگر»${SRC}` }] })),
        judged("۷۷ غلط مثل «اپدیت»، «مروگر» و «ببنید» حالا کارت قرمز می‌گیرند.", ["اپدیت", "آپدیت"], ["مروگر", "مرورگر"], ["ببنید", "ببینید"]),
        judged("«همنچین» و \"نیتجه\" غلط است.", ["همنچین", "همچنین"], ["نیتجه", "نتیجه"]),
        judged("«مروگر»، «اپدیت»، «ببنید»، «نیتجه»", ["مروگر", "مرورگر"], ["اپدیت", "آپدیت"], ["ببنید", "ببینید"], ["نیتجه", "نتیجه"]),
        judged("این برنامه (مروگر) باز نشد.", ["مروگر", "مرورگر"])
    ]
});
