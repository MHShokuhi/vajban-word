import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import pluralHa from "../src/rules/plural-ha";
import lexicon from "../src/rules/lexicon";
import dictionary from "../src/rules/dictionary";
import hamzaTanvin from "../src/rules/hamza-tanvin";
import joinedWords from "../src/rules/joined-words";

/*
 * 1.19.0, the Fable audit of 1.18.0: the broad let-offs of the spelling checker, and six cards against the book's own text.
 * - two frequent words run together, cut in one place only: yellow, the two words offered («کتابخوب»);
 * - «یا، علی، الله…», one «تأثیر/سؤال» or a short vowel in the sentence, a kin or a place word before the word, a Latin
 *   word later in the clause no longer hide a typo; a typo the text repeats keeps its sure (homophone) card;
 * - a word that reads as a pronoun and a word gets no red typo fix («منرفتم» is no sure «می‌رفتم»);
 * - the book: «چاهها» both forms, «جزئش» the book's table, «بناءًعلی‌هذا», «مشکوة‌الدینی», «خوشنویسی», a surname.
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const card = (text: string, n = 1) => ({ text, output: text, errors: Array.from({ length: n }, () => ({})) });
const tester = new TextLintTester();
tester.run("spelling: the audit's let-offs (1.19.0)", spelling, {
    valid: ["جاثی، معادل انگلیسی Hercules است.", "قُلْ هُوَ اللَّهُ أَحَدٌ", "فریدون حکومت ضحاک را برانداخت و اثرط، پدر گرشاسپ، درگذشت.", "این هممی است. و آن را هممی می‌خوانند.", "کتابه رو بده.", "روغن زیره سیاه را بخرید."],
    invalid: [
        { text: "این کتابخوب است.", output: "این کتابخوب است.", errors: [{ message: `«کتابخوب» در واژه‌نامه نیست؛ شاید دو کلمۀ چسبیده است: «کتاب خوب»${SRC}` }] },
        card("وقتیآمد رفتیم."),
        card("پدر خاسیت آمد."),
        card("این فیلم خاسیت دارد."),
        card("یا خاسیت دارد یا ندارد."),
        card("علی گفت که خاسیت دارد."),
        card("خاسیت در iPhone هست."),
        { text: "این موضوع تأثیر زیادی بر صحبط ما داشت.", output: "این موضوع تأثیر زیادی بر صحبت ما داشت.", errors: [{}] },
        { text: "او صحبط کرد. بعد دوباره صحبط کرد.", output: "او صحبت کرد. بعد دوباره صحبت کرد.", errors: [{}, {}] },
        card("او به بیمارستا رفت و در بیمارستان ماند."),
        card("کتابه سفید را بده من."),
        card("میزه بزرگ را آوردند."),
        { text: "منرفتم خانه.", output: "منرفتم خانه.", errors: [{ message: `«منرفتم» در واژه‌نامه نیست؛ شاید «من رفتم» یا «می‌رفتم»${SRC}` }] }
    ]
});
// the second review: no red on real words, the commoner reading first, «ه» of the ezafe a guess
tester.run("spelling: the review of the audit fixes (1.19.0)", spelling, {
    valid: ["مدیران و مدبران کشور آمدند.", "این کار مدبرانه است.", "در روستای زشك آباد است.", "بریز و بپاش نکنید.", "بار و بنهی خود را بست.", "حروف حساسه ممکنه.", "اگه شرایطت خوبه بیا.", "این ج. ا. ا است.", "او به دل یکی نشست.", "سال ۱۳۵۷ ه. ش بود.", "فایل و چاپ آن. چه با آن", "مشکلات شخصی ما. در مرا", "برخورد خواهد کرد. م سیاه", "نیشابور رسید ه است", "رفت.او آمد", "در ج.ا.ا رفت"],
    invalid: [
        { text: "کتابه سفید را بده من.", output: "کتابه سفید را بده من.", errors: [{ message: `اگر «ه» کسرۀ اضافه است، با «ه» نوشته نمی‌شود: «کتاب سفید» (یا با کسره «کتابِ سفید») (دستور خط، «کسرۀ اضافه»، ص ۴۷)` }] },
        card("تامن اجتماعی مهم است."),
        { text: "یکی اوفتاد ای کا نمی اف تا. د", output: "یکی اوفتاد ای کا نمی اف تا. د", errors: [{ message: "«نمی اف تا. د» یک کلمه است که فاصله و نقطه تکه‌تکه‌اش کرده: «نمی‌افتاد» (غلط‌یاب (کلمه‌های چسبیده و شکستۀ متن‌های اسکن‌شده؛ در دستور خط نیامده))" }] },
        card("به دانش گا ه رفتم."),
        { text: "منتشر می.شود.", output: "منتشر می.شود.", errors: [{ message: "نقطه درون کلمه افتاده است: «می‌شود» (غلط‌یاب (کلمه‌های چسبیده و شکستۀ متن‌های اسکن‌شده؛ در دستور خط نیامده))" }] },
        card("در گروه.های دیگر"),
        { text: "کسانی چون سرکوزی و لوپن در فرانسه", output: "کسانی چون سرکوزی و لوپن در فرانسه", errors: [{ message: `«سرکوزی» در هیچ واژه‌نامه‌ای نیست؛ اگر نام یا واژۀ بیگانه نیست، احتمالاً غلط است.${SRC}` }] },
        card("باطلاق رفتیم."),
        card("تویخانه نشستم."),
        card("هرطرف نگاه کردم."),
        { text: "برایمن بفرست.", output: "برایمن بفرست.", errors: [{}] },
        { text: "این جذایی ناپذیر است.", output: "این جذایی ناپذیر است.", errors: [{ message: `«جذایی» در فارسی واژه نیست؛ درستش «جدایی» یا «جزایی» است${SRC}` }] }
    ]
});
tester.run("plural-ha: a pronounced «ه» (1.19.0)", pluralHa, {
    valid: [],
    invalid: [
        { text: "چاهها و راهها", output: "چاهها و راهها", errors: [{ message: "کتاب جدانویسی «ها» را توصیه می‌کند: «چاه‌ها»؛ پیوسته هم درست است (دستور خط، «ها (نشانۀ جمع)»، ص ۴۰)" }, {}] },
        { text: "خانهها", output: "خانه‌ها", errors: [{}] }
    ]
});
tester.run("lexicon: the book's «جزئش»، «مشکوة‌الدینی» (1.19.0)", lexicon, { valid: ["جزئش را دید.", "مشکوة‌الدینی و حیوة‌الحیوان"], invalid: [] });
tester.run("dictionary: the book's «خوشنویسی»، a surname (1.19.0)", dictionary, { valid: ["هنر خوشنویسی", "دکتر آبتین گلکار آمد.", "کوهها"], invalid: [] });
tester.run("hamza-tanvin: «بناءًعلی‌هذا» (1.19.0)", hamzaTanvin, { valid: ["بناءًعلی‌هذا رفت."], invalid: [] });
tester.run("joined-words: «بهخانه» is no «-خانه» (1.19.0)", joinedWords, { valid: ["بهخانه رفت."], invalid: [] });
