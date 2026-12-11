import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";

/*
 * 1.16.0: what the OCR books (jibibook, 22,446 judged words) showed the checker missed: a preposition or a conjunction
 * glued to the next word («بمن»، «ومیدانستم»، «پدررا»)، a kashida left over from a dash («کردـ»، «ـمن») and a word
 * broken by a space («کتا بخانه»). Red, the correction a button: «درست‌کن» does not make them.
 */
const tester = new TextLintTester();
const asked = (text: string, count = 1) => ({ text, errors: Array.from({ length: count }, () => ({})) });
const fixed = (text: string, output: string) => ({ text, output, errors: [{}] });

tester.run("spelling: glued words, kashida, broken words (1.16.0)", spelling, {
    valid: [
        "بسکه خسته بود خوابید.",
        "فرهنگ واژ ههاي نو",
        // «ب» + a verb is the verb; «بر» + a verb, a preverb
        // (1.19.0: «پسر» no longer marks a name; «بفهم» alone is «ب» + a noun too, a yellow guess by the owner's choice)
        "پسر، بفهمد چه می‌گویم.",
        "آن را بدارم.",
        "باید بزیست.",
        "برخیز و برگیر.",
        // a frequent word with a pronoun ending, a plural, a known word with «ی»
        "برایمان نوشت و ازشان پرسید.",
        "بارها گفتم.",
        // «به‌سلامت» is a compound adverb of the farhang
        // a hamza left out: «تأملی»
        "تاملی کرد.",
        // a name glued this way recurs in its text
        "باباکو\n\nمانند پاپایا، باباکو به دلیل میوه‌های خوراکی پرورش می‌یابد.",
        // a kashida inside a word: normalize-characters; a piece of a word shown the book's way
        "او مجبـــور شد.",
        "هجای «ـ ووـ» با دو واو",
        "پسوند «ـستان» می‌آید.",
        "۳- گیاه‌ها",
        // two words
        "کتاب خانه را خواندم."
    ],
    invalid: [
        {
            text: "باسلام و درود.",
            errors: [{ message: "«باسلام» دو کلمۀ چسبیده است؛ حرف اضافه یا ربط کلمۀ جداست: «با سلام» یا «به اسلام» (دستور خط، «حروف اضافۀ ساده و مرکّب»، ص ۶۹)" }],
        },
        asked("این کتاب بمن رسید."),
        asked("او به‌او گفت."),
        asked("ومیدانستم که می‌آید."),
        asked("پدررا دیدم."),
        asked("ازیک جا آمد."),
        // two right forms («با سلام»، «به اسلام»): one report, the buttons come with the suggestions option
        asked("باسلام خدمت دوستان."),
        // a kashida glued to a word: the dash or nothing
        asked("در را باز کردـ کدخدا آمد."),
        asked("دیده بود ـمن همیشه آنجا بودم."),
        asked("وف برلین سیرـ"),
        asked("او میـ خواهد برود."),
        // a guess, yellow (the owner's choice, 12-09): «به‌» + a noun (the book's compound prepositions look the
        // same: «به‌نشان»)، «ب» + a noun that is also a verb stem, a rest less frequent in Wikipedia
        asked("با یکشنبۀ نخل (به‌نشان ورود عیسی) آغاز می‌شود."),
        asked("او به‌خانه رفت."),
        asked("او برای تفریح بگردش رفت."),
        asked("سربازان ببهانۀ جنگ آمدند."),
        // made by «درست‌کن» and the site's auto-fix (the owner: «هر سه مورد خودکار اصلاح بشه»)
        fixed("۳ـگیاه‌ها", "۳- گیاه‌ها"),
        fixed("۲ـ آتش است.", "۲- آتش است."),
        fixed("رتبه ـم بد شد.", "رتبه‌م بد شد."),
        fixed("گفتم «قفلـ» نیست", "گفتم «قفل» نیست"),
        fixed("مسجد (ـقلعه) را دید", "مسجد (قلعه) را دید"),
        // a word broken by a space
        asked("به کتا بخانه رفتم."),
        asked("تمام اصطلا حات را دیدم."),
        asked("به بدرو ازه رسیدم.")
    ]
});
