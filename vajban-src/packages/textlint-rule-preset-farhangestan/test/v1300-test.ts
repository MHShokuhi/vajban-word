import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";

/* 1.30.0: the ezafe written «ه» («هکسره»), by the network of the Kasra font and our dictionaries: a guess, never fixed by itself. */
const he = (text: string, wrong: string, next: string) => {
    const x = wrong.slice(0, -1);
    return {
        text,
        output: text,
        errors: [{ message: `اگر «ه» کسرۀ اضافه است، با «ه» نوشته نمی‌شود: «${x} ${next}» (یا با کسره «${x}\u0650 ${next}») (دستور خط، «کسرۀ اضافه»، ص ۴۷)` }]
    };
};

new TextLintTester().run("spelling: the ezafe written «ه» (1.30.0)", spelling, {
    valid: [
        // «است» in speech
        "این کتابه خیلی خوبه.", "خوبه من رفتم.", "دختره تو مترو نشسته بود.",
        // the word's own «ه»
        "با اشاره به خاطره دیدارش گفت.", "سالاد الویه مرغ درست کردم.", "یه دونه دیگه بگیر.", "واسه خودم خریدم.", "اگه یه حساب داشتم خوب بود.",
        // a number before it makes an adjective
        "گیربکس ۶ سرعته دستی دارد.", "دو پیازه گوشت پختم.",
        // names and words in «ـانه»
        "حدیثه دختر خوبیه.", "خواسته‌های حق طلبانه کارگران را شنیدند.",
        // the word again
        "دلم شرحه شرحه شد."
    ],
    invalid: [
        he("کتابه من کجاست؟", "کتابه", "من"),
        he("قیمته این گوشی چنده؟", "قیمته", "این"),
        he("این مثله همیشه نیست.", "مثله", "همیشه"),
        he("به نظره من خوبه.", "نظره", "من"),
        he("به خاطره تو اومدم.", "خاطره", "تو"),
        // marks, a stretch and the Arabic «ي/ك» inside the word: the range is the word's own
        { ...he("مشكله من اینه.", "مشكله", "من") },
        // one card, the red one
        { text: "برایه من بیار.", output: "برایه من بیار.", errors: [{ message: "«برایه» غلط املایی است؛ درستش «برای» است (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))" }] }
    ]
} as never);
