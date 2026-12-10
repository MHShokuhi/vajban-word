import TextLintTester from "textlint-tester";
import ezafeHe from "../src/rules/ezafe-he";
import hamzaTanvin from "../src/rules/hamza-tanvin";
import dictionary from "../src/rules/dictionary";
import joinedWords from "../src/rules/joined-words";
import wordSpacing from "../src/rules/word-spacing";
import normalizeCharacters from "../src/rules/normalize-characters";
import verbPrefixAlef from "../src/rules/verb-prefix-alef";
import spacedCompounds from "../src/rules/spaced-compounds";
import compoundVerbs from "../src/rules/compound-verbs";
import lexicon from "../src/rules/lexicon";
import pluralHa from "../src/rules/plural-ha";
import tarTarin from "../src/rules/tar-tarin";
import spelling from "../src/rules/spelling";
import miPrefix from "../src/rules/mi-prefix";
import punctuation from "../src/rules/punctuation";

/*
 * 1.14.0: what OCR makes of a scanned book's ezafe and tanvin: the hamza twice («همۀٔ»), the «ه» lost and its hamza on
 * the next word («هم ٔزندگی»), the tanvin read as «"» («اصلا"»).
 */
const tester = new TextLintTester();
const fixed = (text: string, output: string, count = 1) => ({ text, output, errors: Array.from({ length: count }, () => ({})) });

tester.run("ezafe-he: the hamza twice, the hamza on the next word (1.14.0)", ezafeHe, {
    valid: ["همۀ سنگها و همۀ ریگها", "فقی ٔشهر", "را ٔ کوه"],
    invalid: [
        fixed("همۀٔ سنگها و همۀٔ ریگهای اطراف", "همۀ سنگها و همۀ ریگهای اطراف", 2),
        fixed("پنجرۀٔ اتاق", "پنجرۀ اتاق"),
        // «هٔ» twice
        fixed("همهٔٔ موجودات", "همۀ موجودات"),
        fixed("یکمرتبه هم ٔزندگی", "یکمرتبه همۀ زندگی"),
        fixed("جیبم کرای ٔکالسگه را", "جیبم کرایۀ کالسگه را"),
        fixed("زاوی ٔآنها محو شد", "زاویۀ آنها محو شد")
    ]
});

tester.run("hamza-tanvin: the tanvin read as «\"» (1.14.0)", hamzaTanvin, {
    valid: [
        // a quotation that ends in such a word: the «"» closes it
        'او گفت "اصلا" و رفت.',
        'گفت "حتما"',
        "اصلاً نه."
    ],
    invalid: [
        fixed('کمترین اثری از او ندیدم اصلا" فهمیدم که', "کمترین اثری از او ندیدم اصلاً فهمیدم که"),
        fixed('ندیدم اصلاً" فهمیدم', "ندیدم اصلاً فهمیدم"),
        // the space after it lost too
        fixed('آسمان کاملا"آبی بود', "آسمان کاملاً آبی بود"),
        // one of a quotation's marks and one tanvin
        fixed('او "گفت" حتما" نه', 'او "گفت" حتماً نه')
    ]
});

/*
 * 1.14.0: red fixes that were wrong in a scanned book (بوف کور), each now right or left to the writer.
 */
const Z = "\u200c";
const asked = (text: string) => ({ text, errors: [{}] });

tester.run("dictionary: a ZWNJ before a suffix or a word, a joined word + «ی» (1.14.0)", dictionary, {
    valid: [`دندان${Z}های او`, `تنش${Z}و روحش`, "با دستمالی پاک کرد"],
    invalid: [fixed(`آب${Z}دارخانه`, "آبدارخانه"), fixed("خانه ایکه فقط روی", `خانه${Z}ای که فقط روی`), fixed("ایکه رفتی", `ای${Z}که رفتی`)]
});

tester.run("joined-words: «ب» joined to a word, a letter typed twice (1.14.0)", joinedWords, {
    valid: ["سرش بدیوار خورد", "رفت بدنیای دیگر", "هممین را گفتم", "قلمدانهای قدیمی"],
    invalid: [asked("با دستمالی پاک کرد"), fixed("بسادگی حل شد", `به${Z}سادگی حل شد`)]
});

tester.run("word-spacing: «بهمه» is «به همه» (1.14.0)", wordSpacing, {
    valid: [],
    invalid: [fixed("بهمه گفتم.", "به همه گفتم.")]
});

tester.run("normalize-characters: a kashida between two words (1.14.0)", normalizeCharacters, {
    valid: [],
    invalid: [fixed("حس نکنمـحس بکنم", "حس نکنم حس بکنم"), fixed("فرار کـرد", "فرار کرد"), fixed("کـتـاب", "کتاب", 2)]
});

tester.run("verb-prefix-alef: «بآهنگ» is «به آهنگ» or an imperative (1.14.0)", verbPrefixAlef, {
    valid: [],
    invalid: [{ text: "بآهنگ گوش دادم", output: "بآهنگ گوش دادم", errors: [{}] }]
});

tester.run("spaced-compounds: «گم شده» as a verb (1.14.0)", spacedCompounds, {
    valid: ["شبها گم شده است،", "کتاب گم شده بود"],
    invalid: [fixed("یک بچۀ گم شده را دیدم", `یک بچۀ گم${Z}شده را دیدم`), { text: `افکار گم شده${Z}ام، ترسها`, output: `افکار گم شده${Z}ام، ترسها`, errors: [{}] }]
});

tester.run("compound-verbs: a word run into «نمی‌» (1.14.0)", compoundVerbs, {
    valid: [`چراغدودمی${Z}زد`],
    invalid: [fixed(`همین احساس رانمی${Z}کنند که`, `همین احساس را نمی${Z}کنند که`)]
});

/*
 * 1.14.0, the pmeter/persian-language-datasets set: what it showed wrong (red where the text is right) or left unmarked.
 */
tester.run("lexicon: «هر چند» before a unit of time or a count is «every few» (1.14.0)", lexicon, {
    valid: ["هر چند روز یک بار می‌آید.", "هر چند هفته", "هر چند ساعت", "هر چند نفر"],
    invalid: [fixed("هر چند تلاش کرد، نشد.", "هرچند تلاش کرد، نشد.")]
});

tester.run("word-spacing: «پیش» after a time is «ago» (1.14.0)", wordSpacing, {
    valid: ["چند هفته پیش درس خواندم.", "دو سال پیش رفت.", "مدتی پیش نامه نوشت.", "نانوایان هفتهٔ پیش غذا را بخشیدند.", "هفتۀ پیش درس را خواند."],
    invalid: [fixed("او پیش غذا خورد.", `او پیش${Z}غذا خورد.`)]
});

tester.run("dictionary: a word + «ان» or «ها» the farhang writes with a ZWNJ asks (1.14.0)", dictionary, {
    valid: [],
    // (a word of its own stays red: «همخوان»)
    invalid: [{ text: "آشپزان غذا پختند.", output: "آشپزان غذا پختند.", errors: [{}] }, fixed("این دو همخوان هستند.", `این دو هم${Z}خوان هستند.`)]
});

tester.run("tar-tarin: «لوستر» is a noun; «ارزان تر»، «قدیمی تر» (1.14.0)", tarTarin, {
    valid: ["لوستر را آویخت.", "مستر کارت"],
    invalid: [fixed("این ارزان تر است.", `این ارزان${Z}تر است.`), fixed("این قدیمی تر است.", `این قدیمی${Z}تر است.`)]
});

tester.run("plural-ha: a spaced «ها» after a word with a ZWNJ (1.14.0)", pluralHa, {
    valid: [],
    invalid: [fixed(`او پاک${Z}کن ها را مرتب کرد.`, `او پاک${Z}کن${Z}ها را مرتب کرد.`)]
});

tester.run("spelling: a homophone letter swapped, sure (1.14.0)", spelling, {
    valid: [
        // the swap gives a first name: its foreign spellings («یوهان»)
        // a tanvin without its mark; a function word run into a word
        "ظهرا رفت."
    ],
    invalid: [
        fixed("این غانون است.", "این قانون است."),
        fixed("ثحبت کردیم.", "صحبت کردیم."),
        fixed("متالعه کرد.", "مطالعه کرد."),
        // three letters: the closed list, a suggestion
        { text: "قلط است.", output: "قلط است.", errors: [{}] }
    ]
});

tester.run("verb-prefix-alef: «نون نفی» written apart (1.14.0)", verbPrefixAlef, {
    valid: ["حرف ن را نوشت.", "م، ن، و را نوشت.", "را بیرو ن آورید", "ن والقلم"],
    invalid: [
        fixed("او درس ن خواند.", "او درس نخواند."),
        fixed(`او ن می${Z}خواند.`, `او نمی${Z}خواند.`),
        fixed("به زمین ن یفتاد.", "به زمین نیفتاد."),
        fixed("او ن آورد.", "او نیاورد.")
    ]
});

tester.run("mi-prefix: «غلتیدن» (1.14.0)", miPrefix, {
    valid: [],
    invalid: [fixed("توپ میغلتد.", `توپ می${Z}غلتد.`), fixed("او میغلتید.", `او می${Z}غلتید.`)]
});

tester.run("punctuation: a number and its unit, a recommendation (1.14.0)", punctuation, {
    valid: [],
    invalid: [{ text: "۵ ساعت ماند.", output: "۵ ساعت ماند.", errors: [{}] }]
});

// 1.14.1: a kashida, an RLM or ZWJ between letters, a presentation form: inside the word, not its edge
tester.run("word edges: no rule reads «مجب» of «مجبـــور» as a word (1.14.1)", spelling, {
    valid: ["او مجبـــور شد.", "موبه\u200Fمو گفت.", "موبه\u200Dمو گفت.", "ﻣﺷروﻋﯾﺗﯽ نظام"],
    invalid: [{ text: "او قلط نوشت.", errors: [{}] }],
});
