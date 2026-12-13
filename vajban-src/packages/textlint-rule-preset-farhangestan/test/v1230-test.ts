import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import ezafeHe from "../src/rules/ezafe-he";
import miPrefix from "../src/rules/mi-prefix";
import lexicon from "../src/rules/lexicon";
import pluralHa from "../src/rules/plural-ha";
import punctuation from "../src/rules/punctuation";
import { z } from "./helpers";

/*
 * 1.23.0: the classes behind the misses and the wrong cards of the long-text test (ten collected texts, 1.22.0):
 * the old joined «ب» that Wikipedia's own quotations carry («باو»، «بدست»)، «که» run into «…ی» («بطوریکه»)، the joined
 * «می» of a text that always joins it, a numbered noun before its number («ماده ۲۲»)، hamza words with «ین/یه» and
 * «ائی»، the spoken pronouns after a spaced «ها», a word run into «(», and marks open across lines by design.
 */
const tester = new TextLintTester();
const asked = (text: string, count = 1) => ({ text: z(text), errors: Array.from({ length: count }, () => ({})) });
const kept = (text: string, count = 1) => ({ text: z(text), output: z(text), errors: Array.from({ length: count }, () => ({})) });
const fixed = (text: string, output: string) => ({ text: z(text), output: z(output), errors: [{}] });

tester.run("spelling: old joined «ب», «…یکه» (1.23.0)", spelling, {
    valid: [
        // «ب» + a verb after «را» or closing its clause, or after another such verb
        "مرا ببخش.",
        "اهل بریز و بپاش بود.",
        // a word with «ی», a term, a name
        "بوی گل آمد.",
        "عنوان بدیلی برای انقلاب بود.",
        // a word that ends in «…یکه» by itself
        "او تکیه کرد و یکه خورد."
    ],
    invalid: [
        asked("این را باو گفتم."),
        asked("کتاب را باین مرد داد."),
        asked("نامه بدستم رسید."),
        asked("از آن بدور بود."),
        asked("مالک آن بحساب می‌آمد."),
        asked("بعبارتی او هم آمد."),
        asked("آمد بطوریکه همه دیدند."),
        asked("از آنجائیکه فرصت نبود رفت.")
    ]
});

tester.run("ezafe-he: a numbered noun before its number (1.23.0)", ezafeHe, {
    valid: [
        // the number counts the next word
        "این جلسه ۲ ساعت طول کشید.",
        "در آن دهه ۳ جنگ رخ داد.",
        "درآمد ماهانه ۲۰ میلیون است.",
        "خانۀ من"
    ],
    invalid: [
        kept("با رعایت ماده ۲۲ قانون کار عمل شد."),
        kept("فرم شماره ۹ پیوست است."),
        kept("در دهه ۱۹۷۰ رخ داد."),
        kept("قطعنامه ۵۹۸ پذیرفته شد.")
    ]
});

tester.run("mi-prefix: joined «می» (1.23.0)", miPrefix, {
    valid: [
        "در مسابقات میدانی شرکت کرد.",
        "دور میدانی بزرگ جمع شدند."
    ],
    invalid: [
        fixed("کاربر میتواند ببیند.", "کاربر می‹تواند ببیند."),
        fixed("از راه دور میروی.", "از راه دور می‹روی."),
        fixed("آنها میگردیدند.", "آنها می‹گردیدند."),
        // a text that joins every «می»: «میدانی» is its verb, a guess
        { text: "او میرفت و میگفت و میخندید. تو میدانی چه شد.", output: z("او می‹رفت و می‹گفت و می‹خندید. تو میدانی چه شد."), errors: [{}, {}, {}, {}] }
    ]
});

tester.run("lexicon: hamza words with «ین/یه/ائی», weekdays (1.23.0)", lexicon, {
    valid: [
        "رایین و کیان آمدند.",
        z("روز سه‹شنبه و چهارشنبه")
    ],
    invalid: [
        fixed("مسوولین آمدند.", "مسئولین آمدند."),
        fixed("مامورین رفتند.", "مأمورین رفتند."),
        fixed("تاییدیه را گرفت.", "تأییدیه را گرفت."),
        fixed("آن را تائید کرد.", "آن را تأیید کرد."),
        fixed("روز سه شنبه آمد.", "روز سه‹شنبه آمد."),
        fixed("روز چهار شنبه آمد.", "روز چهارشنبه آمد.")
    ]
});

tester.run("plural-ha: spoken pronouns after a spaced «ها», the likelier plural (1.23.0)", pluralHa, {
    valid: ["این هاش خوب بود."],
    invalid: [
        fixed("خانواده هاشون آمدند.", "خانواده‹هاشون آمدند."),
        fixed("درس هاش را خواند.", "درس‹هاش را خواند."),
        // «هامون» is a name too: a guess
        kept("به دریاچه هامون رسیدند."),
        // the plural by far the likelier: a suggestion, both readings offered
        kept("لبهای ما خشک شد."),
        kept("گلهای اول بهار")
    ]
});

tester.run("punctuation: a word run into «(», marks open across lines (1.23.0)", punctuation, {
    valid: [
        // a letter or a short mark in parentheses belongs to its word
        "کتاب(ها) و علی(ع) و فساد(۱)",
        // parentheses closed on the next line
        "او آمد (و این را\nهمه دیدند) و رفت.",
        // a quotation of several paragraphs: each opens, the last closes
        "«بند یکم این است.\n\n«بند دوم این است.\n\n«بند سوم این است.»",
        // «…» after a comma keeps its space
        "ماده یک، ماده دو، … و ماده ده"
    ],
    invalid: [
        fixed("دورهٔ کارشناسی(بجز پزشکی) چهار سال است.", "دورهٔ کارشناسی (بجز پزشکی) چهار سال است."),
        fixed("وزن قلب(حدود سیصد گرم) کم است.", "وزن قلب (حدود سیصد گرم) کم است.")
    ]
});
