/*
 * غلط تایپی (خارج از دستور خط)
 *
 * کلمه‌ای که در واژه‌نامه نیست و یک کلمۀ پرکاربرد با یک حرف تفاوت به آن
 * نزدیک است: «طایقه» ← «طایفه»، «مشمل» ← «مشتمل»؛ یا دو کلمۀ چسبیده:
 * «درکانادا» ← «در کانادا» (از ۱.۵.۰ فقط نامزدی که از معیار کیفیت بگذرد: util/speller.ts؛ از ۱.۶.۴
 * بی نامزد، علامتی نیست، و کنار نام هم نه: nameContext؛ و شکل گفتاری «چمدون» غلط تایپی نیست:
 * util/colloquial.ts؛ از ۱.۸.۰ کلمه‌ای که به هیچ کلمۀ فارسی شبیه نیست، مثل «الصالرتنر»، کارت آبی بی‌پیشنهاد
 * می‌گیرد: strange). فقط پیشنهاد، بدون اصلاح خودکار: نام‌های خاص و
 * کلمه‌های تازه هم در واژه‌نامه نیستند. واژه‌نامه: شکل‌هایی که دست‌کم سه
 * بار در ویکی‌پدیای فارسی آمده‌اند، به‌اضافۀ Hazm و فرهنگ املایی
 * (scripts/spelling/).
 */
import { toJoined } from "../util/to-joined";
import { createPatternRule, documentText, PatternResult } from "../util/pattern-rule";
import { kasraScores } from "../util/kasra";
import { START, END, LETTER, ZWNJ, isNonJoining } from "../util/persian";
import { spellingCheck, frequentNeighbour, gluedPair, isClosedWord, knownSplit, sureHomophone, judgedFix, judgedRight, miHomophone, nonwordRed, nonwordGuess, unaccounted, strangeness, accepted, spellingReady, corpusBucket, nameFirst, inLexicon, spokenInflection, weakNearFrequent, MAX_WORD } from "../util/speller";
import { notSpoken, spoken, knownish, registerSegments, spokenAt, writtenForm } from "../util/colloquial";
import { gozarCorrection } from "./gozar";
import { MISSPELLED, misspelledHomophone } from "./misspellings";
import { handledByShortcuts } from "./typing-shortcuts";
import { FARHANG, FARHANG_OVERRIDES, isKnown } from "../util/words";
import { verbForm } from "./mi-prefix";
import compounds from "../dict/compounds.json";
import hamza from "../dict/hamza.json";
import arabic from "../dict/arabic.json";
import multiSpelling from "../dict/multi-spelling.json";
import { tail1 } from "../util/tail";
import { gluedWord, beVerb, brokenWord, GLUED_PRONOUNS } from "./glued-words";
import { commonNoun } from "./word-spacing";
import hazmAdjectives from "../dict/hazm-adjectives.json";
import posTags from "../dict/ezafe-pos.json";

/** The book's lists, wrong form → right form: a suggestion is offered in its right form. */
const LISTED = new Map<string, string>(
    [compounds, hamza, arabic, multiSpelling].flatMap((d) => (d.entries as Array<{ from: string[]; to: string; fix?: boolean }>).filter((e) => e.fix !== false).flatMap((e) => e.from.map((f) => [f, e.to] as [string, string])))
);
const NUMBER = /^(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|شانزده|هفده|هجده|نوزده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|یکصد|دویست|سیصد|چهارصد|پانصد|ششصد|هفتصد|هشتصد|نهصد|هزار|میلیون|میلیارد)$/;
/** A suggestion as the other rules want it written («زبانشناس» → «زبان‌شناس»، «میرود» → «می‌رود»); null: not one to offer. */
function written(s: string): string | null {
    // «هشتاد هزار»: the numbers rule joins the parts of a number
    if (s.includes(" ") && s.split(" ").every((p) => NUMBER.test(p))) return null;
    const listed = LISTED.get(s);
    if (listed) return listed;
    const key = s.replace(new RegExp(ZWNJ, "g"), "");
    const f = FARHANG_OVERRIDES[key] ?? FARHANG[key]?.[0];
    if (f && f.replace(new RegExp(ZWNJ, "g"), "") === key) return f.replace(/هٔ/g, "ۀ");
    const mi = s.match(/^(ن?می)([^\u200c].+)$/);
    if (mi && verbForm(mi[2])) return mi[1] + ZWNJ + mi[2];
    return s;
}

/**
 * A function word run into a frequent word («درزنجان» → «در زنجان»، spoken «روبا» → «رو با»), or a tanvin
 * typed as «آ» («واقعآ» → «واقعاً»): sure whatever is around it. Not before a rare word: «واحیده» is the
 * name «Vahide», not «و احیده».
 */
const FUNCTION_SPLIT = /^(?:و|در|از|به|با|که|رو|تو|تا|هر|برای|واسه) (.+)$/;
function sure(suggestion: string): boolean {
    if (/اً$/.test(suggestion)) return true;
    // a word no name is made of and a frequent word: «پستتوسط» → «پست توسط»، «یعنیغار» → «یعنی غار» (1.6.5)
    const two = suggestion.split(" ");
    if (two.length === 2 && two.some((x) => STRONG_CLOSED.has(x)) && two.every((x) => STRONG_CLOSED.has(x) || (corpusBucket(x) ?? -1) >= 10)) return true;
    const rest = suggestion.match(FUNCTION_SPLIT)?.[1];
    return !!rest && (rest.includes(" ") || (corpusBucket(rest) ?? -1) >= 8);
}
/**
 * Three-letter misspellings (1.6.5): a written word of three letters gets no guess (1.6.4: a name 8 times in 10 on
 * held-out Wikipedia), but these, found in the blogs and Wikipedia and checked by hand, are typos of a frequent word
 * with one sure correction: a neighbouring key («ففط»، «چزا»)، a letter left out («تسط»، «مذب»)، two letters
 * swapped («عسک»)، a homophone («حزف»).
 */
const THREE_LETTER = new Map<string, string>(
    ("أیا:آیا فقز:فقط هبچ:هیچ ففط:فقط عسک:عکس تسط:توسط وسس:وسط شوع:شروع چزا:چرا زسر:زیر صبخ:صبح صبج:صبح عگس:عکس " +
        "عزض:عرض حتئ:حتی قعط:قطع طزح:طرح طزف:طرف چنذ:چند چبز:چیز هسچ:هیچ شخض:شخص سظح:سطح خظر:خطر رتگ:رنگ رمگ:رنگ " +
        "عسق:عشق مفز:مغز لغب:لقب مجب:موجب مفق:موفق رئس:رئیس محط:محیط هسر:همسر آهگ:آهنگ زبن:زبان مبع:منبع حاب:حساب " +
        "مذب:مذهب خصو:خصوص سحن:سخن هائ:های حزف:حذف حذق:حذف طبغ:طبق تحط:تحت فصب:فصل عفب:عقب قظر:قطر فمر:فکر شذن:شدن " +
        "ماا:ما یکک:یک " +
        // 1.14.0: homophones swapped (the pmeter/persian-language-datasets set), none a word, a name or a spoken form
        "قلط:غلط ثبح:صبح ضلم:ظلم ثدا:صدا قذا:غذا غظا:غذا هرف:حرف ظهن:ذهن ختر:خطر ستح:سطح ثبر:صبر").split(" ").map((x) => x.split(":") as [string, string])
);
/** Closed-class words of three letters or more that names are not cut into («نیز»، «اون»، «یکی»، «ولی» (Velimir)، «اما» (Emma)، «این» («اینکریس») are). */
const STRONG_CLOSED = new Set(
    ("توسط فقط شما برای حتی همه خیلی بسیار دیگر دیگه هنوز اصلا واقعا مثلا دقیقا همین همان چرا چطور بدون مثل یعنی " +
        "چند کمی تنها").split(" ")
);
/** Words before a name: titles, and places, works and groups by kind («روستای …»، «کوه …»، «مجلۀ …»). */
const NAME_CUES = new Set(
    ("آقای آقا خانم خانوم دکتر مهندس استاد پروفسور کنت ژنرال سرهنگ سردار ملا شیخ حاج حاجی سید میرزا جناب سرکار " +
        "شهرستان استان روستای روستا دهستان کوه رود رودخانه دریاچه جزیره بندر محله تپه دره دشت بند سد پایگاه " +
        "تئاتر مجله مجلۀ نشریه نشریۀ روزنامه روزنامۀ باشگاه برند سریال آلبوم ترانه رمان ایستگاه " +
        "خیابان میدان بزرگراه کاخ قلعه قلعۀ مسجد امامزاده قبیله طایفه ایل خاندان شهرداری ولسوالی آرامگاه سلطان").split(" ")
);
/** Kin words: after a comma they gloss the name before («اثرط، پدر گرشاسپ»). */
const KIN = new Set("پدر مادر پسر دختر همسر برادر خواهر فرزند نوه".split(" "));
/** The words between a name and its Latin spelling: «جاثی، معادل انگلیسی Hercules»، «… یا به لاتین …». */
const LATIN_GLOSS = new Set("معادل انگلیسی لاتین فرانسوی آلمانی ایتالیایی اسپانیایی روسی به یا با نام تلفظ".split(" "));
// (1.19.0, the Fable audit: not the everyday words «پدر، مادر، پسر، دختر، همسر، برادر، خواهر، فرزند، نوه، شهر، بخش،
// گروه، تیم، شرکت، فیلم»: a typo after them got no card, about 26 real errors in 4,000 blog paragraphs. A name after them
// is known by the name lists themselves. Nor «سر», the English title, an everyday word too)
/** The end of an Arabic name («رکن الدین»، «عضد الدوله») and the kinship words of one: the next word is a name too. */
const NAME_LINKS = new Set(["الدین", "الدوله", "السلطنه", "الملک", "السادات", "بن", "ابن", "بنت", "ابو"]);
const PERSIAN_WORD = new RegExp(`^${LETTER}[${"\\u0621-\\u063A\\u0641-\\u064A\\u06CC\\u06A9\\u06AF\\u067E\\u0686\\u0698\\u0622"}${ZWNJ}]{2,}$`);
/**
 * The word is in a name (1.6.4; on held-out Wikipedia 92 of 160 judged cards were names): after a title,
 * a first name or a place word («کارل وندلینگر»، «رودخانه‌های پخیر»), next to a word the lexicon has not
 * or hardly has (across «،» and «و» in a list: «پیپه، جفه، پونکه و تویری»), alone in parentheses
 * («(هرهز)»), in a list with another such word («سپیار، کیش، اکشک»), before «نام داشت» or «، استان …», before
 * its Latin spelling in the same clause («جاثی، معادل انگلیسی Hercules») or an Arabic «ال…» word
 * («نیاطی القلب»).
 */
function nameContext(input: string, start: number, end: number, neighbours: boolean | "list" = true): boolean {
    const SEP = /[\s«»"'()\[\]،,:؛.!?؟\-–]+/;
    const beforeWords = input.slice(Math.max(0, start - 60), start).split(SEP).filter(Boolean);
    const afterWords = input.slice(end, end + 60).split(SEP).filter(Boolean);
    // (the first word of the window may be cut)
    if (input.slice(Math.max(0, start - 60), start).length === 60) beforeWords.shift();
    const cue = (w: string) => NAME_CUES.has(w) || NAME_CUES.has(w.replace(/(?:\u200c?های|\u200c?ها|ۀ|ی)$/, ""));
    const prev = beforeWords[beforeWords.length - 1] ?? "";
    // a title or a place word one or two words back («ژنرال خزر پسخ»), a first name just before
    if (cue(prev) || cue(beforeWords[beforeWords.length - 2] ?? "") || nameFirst(prev)) return true;
    // the end of an Arabic name or a kinship word of one («ملک رکن الدین کیهن»، «ابن …»), «به نام …»، «موسوم به …» (1.6.5)
    const prev2 = beforeWords[beforeWords.length - 2] ?? "";
    if (NAME_LINKS.has(prev) || ((prev === "نام" || prev === "نامِ") && /^(?:به|با)$/.test(prev2)) || (prev === "به" && prev2 === "موسوم")) return true;
    // «… هزاله نام داشت»، «… استپار، استان بورگس»
    // (a kin word after the comma still marks one: «اثرط، پدر گرشاسپ»)
    const apposed = input.slice(end).match(/^\s*،\s*([^\s،]+)/)?.[1];
    if (/^\s*(?:نام|نامیده|موسوم|معروف)/.test(input.slice(end)) || (apposed && (cue(apposed) || KIN.has(apposed)))) return true;
    if (/\(\s*$/.test(input.slice(0, start)) && /^\s*[)،]/.test(input.slice(end))) return true;
    // «… یاباد روستایی در …»، ««لور دالور» (Lur dalur)» (1.6.5)
    if (/^[\s،]+(?:روستایی|روستای|روستا|دهستانی)(?![\p{L}])/u.test(input.slice(end)) || /^[»"]?\s*\(\s*[A-Za-z]/.test(input.slice(end))) return true;
    // a link or a name joined with a hyphen: «[[ونتنار …»، «گالیسیا-وولینیا»
    if (/(?:\[\[|[\p{L}]-)$/u.test(input.slice(Math.max(0, start - 2), start))) return true;
    const clause = input.slice(end, end + 60).split(/[.!?؟\n]/)[0];
    // (1.19.0, the Fable audit: its Latin spelling right after it, three words on at most; any Latin word in the clause hid
    // the typos of every sentence with one, «خاسیت در iPhone»)
    const latin = clause.split(/[«»"]/)[0].match(/^(.*?)[A-Za-z]{3}/);
    if (latin && latin[1].split(SEP).filter(Boolean).every((x) => LATIN_GLOSS.has(x))) return true;
    // (a Latin name or acronym in parentheses later in the clause still marks a name: «برشنا شرکت (DABS)»)
    if (/\(\s*[A-Za-z]{2}/.test(clause)) return true;
    if (/^ال.{3,}/.test(afterWords[0] ?? "")) return true;
    // (a word the lexicon has not, or has seen under eight times: «کوره‌چیکا»)
    if (!neighbours) return false;
    const unknown = (x: string) => PERSIAN_WORD.test(x) && (corpusBucket(x) ?? 0) < 3 && !spoken(x) && !knownish(x);
    const item = (ws: string[]) => (ws[0] === "و" ? ws[1] ?? "" : ws[0] ?? "");
    // («list»: only the list below; a word that exists nowhere beside another one is no name: «این پلتورم صعیف»)
    if (neighbours !== "list" && (unknown(item([...beforeWords].reverse())) || unknown(item(afterWords)))) return true;
    // in a list («سپیار، کیش، اکشک، لارک»): two one-word items on either side
    if (!/^\s*،/.test(input.slice(end))) return false;
    const after = input.slice(end, end + 60).replace(/^\s*،/, "").split("،").slice(0, 2);
    const before = input.slice(Math.max(0, start - 60), start).split("،").slice(-3, -1);
    return [...after, ...before].map((x) => x.trim()).some((x) => !/\s/.test(x) && unknown(x) && !judgedFix(x));
}

/**
 * The text as a form judged a misspelling is looked at (1.28.0; the owner pasted «۷۷ غلط مثل «اپدیت»، «مروگر» و «ببنید»» and
 * got no card): the quotes and parentheses around one word are taken off, so that they alone are no sign of a name, and
 * the signs beside them («پسرش «هوملز» نام داشت») are read as without them. The word's own place moves with them.
 */
function unwrapped(input: string, start: number, end: number): [string, number, number] {
    const bare = (s: string) => s.replace(/([«"])\s*([\p{L}\p{M}\u200c]+)\s*([»"])/gu, "$2");
    let before = input.slice(Math.max(0, start - 120), start);
    let after = input.slice(end, end + 120);
    for (let m; (m = before.match(/[«"(]\s*$/)) && /^\s*[»")]/.test(after); ) {
        before = before.slice(0, m.index);
        after = after.replace(/^\s*[»")]/, "");
    }
    before = bare(before);
    return [before + input.slice(start, end) + bare(after), before.length, before.length + end - start];
}

/**
 * The document's words, counted once per document (1.6.18: a RegExp ran over the whole document for each word, which was
 * quadratic in its length). A word is a run of letters, marks and ZWNJs; `whole` counts the runs, `heads` the runs and
 * each part of a run up to a ZWNJ in it («کتاب» of «کتاب‌ها»).
 */
let docWords: { doc: string; whole: Map<string, number>; heads: Map<string, number> } | null = null;
function wordsOf(doc: string): { whole: Map<string, number>; heads: Map<string, number> } {
    if (docWords && docWords.doc === doc) return docWords;
    const whole = new Map<string, number>();
    const heads = new Map<string, number>();
    const add = (m: Map<string, number>, x: string) => m.set(x, (m.get(x) ?? 0) + 1);
    for (const [run] of doc.matchAll(/[\p{L}\p{M}\u200c]+/gu)) {
        add(whole, run);
        add(heads, run);
        for (let k = run.indexOf("\u200c"); k >= 0; k = run.indexOf("\u200c", k + 1)) if (k > 0) add(heads, run.slice(0, k));
    }
    docWords = { doc, whole, heads };
    return docWords;
}
/**
 * Does `w` come back elsewhere in the text, as a word of its own, or does its stem before a plural ending? As a word of
 * its own: not after a letter, a mark or a ZWNJ, not before a letter or a mark (a ZWNJ may follow: «کتاب» in «کتاب‌ها»).
 */
export function recurs(doc: string, w: string): boolean {
    if (!doc) return false;
    const { whole, heads } = wordsOf(doc);
    if ((heads.get(w) ?? 0) >= 2) return true;
    // (the stem on its own: not followed by a letter or a ZWNJ, so not the word itself)
    const stem = w.match(/^(.{3,}?)\u200c?(?:هایی|های|ها)$/)?.[1];
    return !!stem && (whole.get(stem) ?? 0) >= 1;
}
/** `w` twice or more in `input` (as `input.split(w).length > 2`, without the copies). */
const twice = (input: string, w: string) => {
    // as a word of its own, not a piece of another (1.19.0, the Fable audit: «بیمارستا» … «بیمارستان»)
    const alone = (i: number) => !/[\p{L}\p{M}\u200c]/u.test(input[i - 1] ?? "") && !/[\p{L}\p{M}]/u.test(input[i + w.length] ?? "");
    let n = 0;
    for (let i = input.indexOf(w); i >= 0; i = input.indexOf(w, i + w.length)) if (alone(i) && ++n >= 2) return true;
    return false;
};
/**
 * The strong signs of a name, which hold even for a function word run into a word (1.6.5): a first name or the end
 * of an Arabic name before it, «روستا» after it («یاباد روستایی …»)، joined by a hyphen to the next or the last word
 * («تاجان- مشهد»)، alone in quotes or parentheses («وخاور»). (Not a Latin word after it: «ازاتم هیدروژن … (QED)».)
 */
function surelyName(input: string, start: number, end: number): boolean {
    const before = input.slice(Math.max(0, start - 40), start).split(/[\s«»"'()\[\]،,:؛.!?؟]+/).filter(Boolean);
    const prev = before[before.length - 1] ?? "";
    if ((nameFirst(prev) && !spoken(prev) && (corpusBucket(prev) ?? 0) < 13) || NAME_LINKS.has(prev)) return true;
    const next = input.slice(end).match(/^[\s،]+([\p{L}\u200c]+)/u)?.[1] ?? "";
    if (/^(روستایی|روستای|روستا|دهستانی|محله‌ای)$/.test(next)) return true;
    if (/^\s?[-–]/.test(input.slice(end)) || /[-–]\s?$/.test(input.slice(Math.max(0, start - 2), start))) return true;
    return /[«"(]\s*$/.test(input.slice(Math.max(0, start - 2), start)) && /^\s*[»")]/.test(input.slice(end, end + 2));
}

// (1.19.0, the Fable audit: not the words of everyday Persian «یا، علی، علیه، رب، الله، له، بو، دن»: one of them in a sentence
// hid every typo in it, 17 cards in 4,000 blog paragraphs, nearly all real)
const ARABIC_WORDS = new Set("فی الی إلی إلى على عن الذی الذین الذين التی هذا هذه إن قال لعل ثم لکم لهم اللهم الا إلا انا إنا انما إنما ربهم ربنا".split(" "));
const AZERI_WORDS = new Set("بیر ایله اولان ایدی اولوب اوچون اولاراق دئیل دیر کیمی سونرا بیزیم سیزین اونلار اونون ایچین تورکجه ایکی یاشاسین لار لاری لری اوز لیک قارشی اونجه اولکه واردیر".split(" "));
const PERSIAN_AL = new Set("البته الان الآن الکی الگو الگوی الهام الکترونیک الکترونیکی الماس الهی الا".split(" "));
/**
 * The words of another language around a word (1.8.0): Arabic (its own letters and marks, its particles, two «ال» words),
 * Azerbaijani (its function words) or Kurdish (words ending in «ه‌»). Such a word is no Persian word typed wrong.
 */
function foreignAround(input: string, start: number, end: number): boolean {
    const around = input.slice(Math.max(0, start - 60), start) + " " + input.slice(end, end + 40);
    if (/[ةىإۆێەڵڕ\u064C\u064D]/.test(around)) return true;
    const ws = around.split(/[\s«»"'()\[\]،,:؛.!?؟]+/).map((x) => x.replace(/ي/g, "ی").replace(/ك/g, "ک"));
    // «أ، ؤ» and the short vowels and «ّ» are the book's own Persian too («تأثیر»، «سؤال»، «معلّم»; 1.19.0, the Fable audit):
    // a sign of Arabic only on two words around
    // (one word with them that is no Persian word is a sign too: Azerbaijani «کؤچه»، «گؤزل»)
    const marked = ws.filter((x) => /[أؤ\u064E-\u0652]/.test(x));
    if (marked.length >= 2 || marked.some((x) => x.length >= 3 && !inLexicon(x.replace(/[\u064E-\u0652]/g, ""), true) && !isKnown(x.replace(/[\u064E-\u0652]/g, "")))) return true;
    if (ws.some((x) => ARABIC_WORDS.has(x) || AZERI_WORDS.has(x))) return true;
    if (ws.filter((x) => /^[وفب]?ال../.test(x) && !PERSIAN_AL.has(x)).length >= 2) return true;
    return ws.filter((x) => /ه\u200c$/.test(x)).length >= 2;
}

/** An Arabic word with the article, or run into it: «الملعونه»، «مناالذله» (what follows «ال» a word the checker accepts). */
function arabicArticle(w: string): boolean {
    for (let i = w.indexOf("ال"); i >= 0; i = w.indexOf("ال", i + 1)) {
        const rest = w.slice(i + 2);
        if (rest.length >= 3 && (i === 0 || accepted(w.slice(0, i))) && accepted(rest)) return true;
    }
    return false;
}

/** The most surprising three letters of a word that gets the blue card, in bits (speller's strangeness). */
export const STRANGE = 24;
/**
 * A word nothing accounts for that looks like no Persian word (1.8.0, the owner: «الصالرتنر»): a blue card without a
 * replacement. A word of six letters at least that the checker cannot account for or guess (unaccounted), its most
 * surprising three letters for a letter model of the lexicon over STRANGE; not an Arabic form («…وا»، a letter of
 * Arabic's own), not a verb with «می» (a spoken form), not beside a name or in a sentence of another language.
 */
/**
 * A word let off as a rare piece with endings or a spoken form, one sure slip from a frequent word (1.19.1, the owner:
 * «نموته»، «برجورد» got no card, «نمونه»، «برخورد»): a guess, yellow.
 */
function weakNear(m: RegExpExecArray): { message: string; replacement: string; fix: false } | null {
    const w = m[0];
    const near = weakNearFrequent(w);
    if (!near) return null;
    const start = m.index;
    const end = start + w.length;
    if (spokenAt(registerSegments(m.input), start) && spokenInflection(w)) return null;
    if (twice(m.input, w) || recurs(documentText(), w) || nameContext(m.input, start, end, "list") || surelyName(m.input, start, end) || foreignAround(m.input, start, end)) return null;
    const to = written(near) ?? near;
    return to !== w ? { message: `«${w}» احتمالاً غلط است؛ شاید «${to}»`, replacement: to, fix: false } : null;
}
function strange(m: RegExpExecArray): { message: string; replacement?: string; fix: false } | null {
    const w = m[0];
    // two frequent words run together («کتابخوب»، «برایمن»; 1.19.0, the Fable audit): a yellow card with the two words
    const pair = gluedPair(w, spokenAt(registerSegments(m.input), m.index));
    if (!pair && !unaccounted(w)) return weakNear(m);
    // (1.19.0, a reader: «می‌طونستم» got no card: a verb with «می» is no longer let off; the spoken ones are known to
    // spokenInflection)
    if (/[ءأإؤئ]/.test(w) || /وا$/.test(w) || arabicArticle(w)) return null;
    const start = m.index;
    const end = m.index + w.length;
    // a name by what is around it (but not for the unknown words around it: the owner's «کمل الصالرتنر گنم»)
    if (nameContext(m.input, start, end, false) || nameContext(m.input, start, end, "list") || surelyName(m.input, start, end) || foreignAround(m.input, start, end)) return null;
    // a byline («نویسنده : سیدسعیدبهروزجزین»), a word glossed in parentheses («اوشکارش‌دوهتیر (؛ زادهٔ ۱۹۵۰)») or
    // a place («خژچانکا یک روستا در لهستان است»)
    if (/(?:نویسنده|نوشتۀ|نوشته‌ی|توسط|کاربر)\s*:?\s*$/.test(m.input.slice(Math.max(0, start - 20), start))) return null;
    if (/^\s*(?:\(|(?:،\s*)?(?:یک\s+)?(?:روستا|شهر|شهرستان|بخش|دهستان|ایستگاه|منطقه)(?![\p{L}]))/u.test(m.input.slice(end, end + 30))) return null;
    const prevWord = tail1(m.input, start, /\s/, /[\p{L}\u200c]/u).match(/([\p{L}\u200c]+)\s+$/u)?.[1] ?? "";
    if (prevWord && (isKnown(prevWord + w) || isKnown(prevWord + ZWNJ + w))) return null;
    // a piece of a verb with «می» broken by spaces: that card («نمی تو انم»; 1.19.1)
    const miBefore = m.input.slice(Math.max(0, start - 16), start).match(/(?:^|[^\p{L}\u200c])ن?می((?: \p{L}{1,4}){0,2}) $/u);
    if (miBefore && verbForm((miBefore[1].replace(/ /g, "") + w).replace(/ي/g, "ی").replace(/ك/g, "ک"))) return null;
    // a piece of a word broken by a space: the broken-word card («اصطلا حات»)
    const nextWord = m.input.slice(end).match(/^ ([\p{L}\u200c]+)/u)?.[1] ?? "";
    if ((nextWord && brokenWord(w, nextWord)) || (prevWord && brokenWord(prevWord, w))) return null;
    // 1.17.0 (the owner: «ماع»، «مکخ»، «چرپند» got no card): every such word gets a yellow card, not only the strange-looking
    // ones; yellow, not red: in Wikipedia most of them are names and foreign words
    if (pair) return { message: `«${w}» در واژه‌نامه نیست؛ شاید ${pair.length > 2 ? "چند" : "دو"} کلمۀ چسبیده است: «${pair.join(" ")}»`, replacement: pair.join(" "), fix: false };
    if (strangeness(w) >= STRANGE) return { message: `«${w}» در هیچ واژه‌نامه‌ای نیست و شبیه هیچ واژۀ فارسی‌ای نیست؛ درست نوشته شده؟`, fix: false };
    return { message: `«${w}» در هیچ واژه‌نامه‌ای نیست؛ اگر نام یا واژۀ بیگانه نیست، احتمالاً غلط است.`, fix: false };
}


const S_BE = "دستور خط، «به»، ص ۳۸";
const S_PREP = "دستور خط، «حروف اضافۀ ساده و مرکّب»، ص ۶۹";
const S_RA = "دستور خط، «را»، ص ۳۳";
const S_OCR = "غلط‌یاب (کلمه‌های چسبیده و شکستۀ متن‌های اسکن‌شده؛ در دستور خط نیامده)";
const LETTERS = "\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06CC\\u06A9\\u06AF\\u067E\\u0686\\u0698";
// after a broken word's last lone letter («نمی اف تا. د»): the end, a mark, or another word that is no abbreviation's
// letter («… د و رفت»، 1.21.0; before it only the end and marks other than a dot); a dot only when no lone letter follows («ج. ا. ا»)
const DOT_AFTER = new RegExp(`^(?:\\s*$|\\s*[!?؟،؛:)»…\\n]|\\.(?!\\s*[${LETTERS}](?![${LETTERS}${ZWNJ}]))|[ \u00A0]+[${LETTERS}]{2,}|[ \u00A0]+و(?![${LETTERS}${ZWNJ}.]))`);
/** Pieces that other rules join or space: «می رود»، «کتاب ها»، «بزرگ تر». */
const AFFIX_BEFORE = new Set(["می", "نمی", "بی", "نا", "هم", "غیر", "پیش", "پس", "فرا", "فرو", "باز", "در", "بر", "ور", "وا"]);
const AFFIX_AFTER = new Set(["ها", "های", "هایی", "هایم", "هایت", "هایش", "هایمان", "هایتان", "هایشان", "تر", "ترین", "تری", "ای", "ام", "ات", "اش", "اند", "ایم", "اید", "است", "ی", "یی", "گر", "گری", "وار", "واری", "ستان", "مند", "مندی", "گاه", "انه", "دان"]);
const KASHIDA_ENDINGS = new Set(["ای", "اتون", "تون", "ات", "اش", "ام", "است", "ست", "مون", "شون", "اید", "ایم", "اند", "ند", "ید", "یم", "ها", "های", "هایی", "تر", "ترین", "گر", "گری", "ستان", "گاه", "وار", "انه", "مند", "ایی", "یی"]);
/** A short ending or piece shown on its own: «وو»، «ستان». */
const piece = (w: string) => KASHIDA_ENDINGS.has(w) || w.length <= 2 || (corpusBucket(w) ?? -1) < 8;
const or = (xs: string[]) => xs.map((x) => `«${x}»`).join(" یا ");

/** A preposition or conjunction run into the next word (1.16.0, glued-words.ts): red, a button, not made by «درست‌کن». */
function glued(m: RegExpExecArray, inSpoken: boolean): PatternResult | null {
    const w = m[0];
    const g = gluedWord(w, inSpoken);
    if (!g) return null;
    const start = m.index;
    const end = start + w.length;
    // a spoken verb in a spoken sentence («بخونی»), a name or a word of another language by what is around it
    if (inSpoken && spokenInflection(w)) return null;
    if (nameContext(m.input, start, end, "list") || surelyName(m.input, start, end) || foreignAround(m.input, start, end)) return null;
    // a part of a compound with the word before: «جست وجوی»، «گفت وگو»
    const prev = m.input.slice(Math.max(0, start - 25), start).match(/([\p{L}‌]+) $/u)?.[1] ?? "";
    if (prev && (isKnown(prev + w) || isKnown(prev + ZWNJ + w) || inLexicon(prev + w) || inLexicon(prev + ZWNJ + w))) return null;
    // a piece of a word broken by a space: the broken-word check («بدرو ازه»)
    const next = m.input.slice(end).match(/^ ([\p{L}\u200c]+)/u)?.[1] ?? "";
    if ((next && brokenWord(w, next)) || (prev && brokenWord(prev, w))) return null;
    // «ب» + a verb stem that is a noun too («ببخش»: «به بخش»?): right after «را» or closing its clause it is the verb
    // («مرا ببخش.»; 1.23.0, the long-text test)
    // (and after another such verb and «و»: «بریز و بپاش»; the spoken «بیاد» closing its clause or after «در/بر»: «در بیاد؟»)
    const before = m.input.slice(Math.max(0, start - 14), start);
    const closes = /^[؟?!.،؛»)]*\s*(?:[.!؟?،؛»)\n]|$)/.test(m.input.slice(end));
    if (g.guess && beVerb(w) && (/(?:را|رو) $/.test(before) || closes || beVerb(before.match(/([\u0621-\u06cc]+) و $/)?.[1] ?? ""))) return null;
    if (g.guess && /^بیا(?:د|م|ی|ن|یم|ین|ید)$/.test(w) && (closes || /(?:^| )(?:در|بر|رو|را|هم|بیرون|پایین|بالا|پیش) $/.test(before))) return null;
    // a name glued to «با»، «و»… comes back in its text («باباکو»)
    if (g.weak && (twice(m.input, w) || recurs(documentText(), w))) return null;
    const ra = / را$/.test(g.to);
    const source = ra ? S_RA : g.to.startsWith("به") ? S_BE : S_PREP;
    // a frequent word one sure slip away (1.19.0 review: «تامن» is «تأمین» more likely than «تا من»; «باطلاق» «باتلاق»): a guess, both
    // (not after «و», the spacing rule's red: «وراست» is «و راست»)
    const near = g.to.startsWith("و ") ? null : frequentNeighbour(w);
    const fn = near ? written(near) ?? near : null;
    if (fn && !g.to.includes(fn)) return { message: `«${w}» احتمالاً غلط است؛ شاید ${or([fn, g.to, ...g.others])}`, replacement: fn, alternatives: [g.to, ...g.others], fix: false, source };
    if (g.guess) return { message: `«${w}» در واژه‌نامه نیست؛ شاید ${or([g.to, ...g.others])}`, replacement: g.to, alternatives: g.others, fix: false, source };
    const what = ra ? "«را» کلمۀ جداست" : "حرف اضافه یا ربط کلمۀ جداست";
    return { message: `«${w}» دو کلمۀ چسبیده است؛ ${what}: ${or([g.to, ...g.others])}`, replacement: g.to, alternatives: g.others, choice: true, source };
}

const S_KE = "دستور خط، «حروف ربط مرکّب»، ص ۷۰";
/**
 * «که» run into the word before it, the old way (1.23.0, the long-text test: «همانطوریکه»، «آنجائیکه» got no card): a
 * word in «ی» + «که» that no dictionary has, the word before «که» a frequent one whose «ی» is the indefinite one
 * («زمانیکه»، «کسانیکه»، «جاییکه»). The book: «که» after an open group takes a full space («به‌طوری که»). Of the 84
 * forms in «…یکه» of the Wikipedia list the others are names («هنریکه»، «فردریکه»): a guess, yellow, and not where
 * the text shows a name.
 */
function gluedKe(m: RegExpExecArray): PatternResult | null {
    const w = m[0];
    if (!/[یئ]ی?که$/.test(w) || w.length < 6 || isKnown(w) || (corpusBucket(w) ?? -1) > 10) return null;
    const stem = w.slice(0, -2).replace(/\u200c$/, "");
    const plain = stem.replace(/([او])ئی$/, "$1یی");
    const base = plain.replace(/(?:یی|ی)$/, "");
    const b = (x: string) => corpusBucket(x) ?? -1;
    // the word before «که»: frequent itself, and a common noun, a pronoun or a glued «ب» form with its «ی»
    const head = base.replace(/^(?:به\u200c?|ب|در|از|با|تا)(?=.{3})/, "");
    const conj = /^(?:آنجا|اینجا|همان\u200c?طور|این\u200c?طور|آن\u200c?طور|طور|حال|صورت|وقت|هنگام|زمان|مادام)$/.test(head);
    if (!conj && !(b(plain) >= 9 || b(stem) >= 9 || b(base) >= 12)) return null;
    if (!(conj || commonNoun(base) || commonNoun(head) || GLUED_PRONOUNS.has(base))) return null;
    if (b(base) < 11 && b(head) < 11) return null;
    const start = m.index;
    const end = start + w.length;
    if (nameContext(m.input, start, end, "list") || surelyName(m.input, start, end) || foreignAround(m.input, start, end) || recurs(documentText(), w)) return null;
    const to = plain + " که";
    return { message: `«که» از کلمۀ پیش از خود جدا نوشته می‌شود: «${to}»`, replacement: to, fix: false, source: S_KE };
}

/** Adjectives: Hazm's list and the words Hazm's corpus tags AJ («سفید»، «قرمز»). */
const ADJECTIVES = new Set<string>([...hazmAdjectives.adjectives, ...Object.entries((posTags as { tags: Record<string, string> }).tags).filter(([t]) => t.split(",").includes("AJ")).flatMap(([, ws]) => ws.split(" "))]);
/** Words Hazm's corpus tags NUM too: an ordinal after a name («آلیه سوم»، the third aliyah) is no adjective of a noun. */
const NUMBERISH = new Set<string>(Object.entries((posTags as { tags: Record<string, string> }).tags).filter(([t]) => t.split(",").includes("NUM")).flatMap(([, ws]) => ws.split(" ")));
const S_EZAFE = "دستور خط، «کسرۀ اضافه»، ص ۴۷";
/**
 * The ezafe written «ه» (1.19.0, a reader: «کتابه سفید را بده من» got no card): a common noun + «ه», an adjective, «را»
 * right after it; the noun frequent (Wikipedia 512 times at least) and the form with «ه» rare (under 32 times: not «زیره»، «دره»).
 * A guess, yellow (review: spoken, «دختره خوشگل را دیدم» is «the girl», and without «را» right after the adjective the
 * «ه» was «است»: «حروف حساسه ممکنه»). The site keeps this card on a word of the colloquial bank («کتابه»).
 */
function heEzafe(m: RegExpExecArray): PatternResult | null {
    const x = m[1];
    const next = m[2];
    if (!spellingReady() || x.endsWith("ه") || !commonNoun(x) || isKnown(x + "ه") || !ADJECTIVES.has(next) || NUMBERISH.has(next)) return null;
    if ((corpusBucket(x) ?? -1) < 9 || (corpusBucket(x + "ه") ?? -1) > 4 || verbForm(next)) return null;
    // «را» right after the adjective: the noun phrase is the object («کتابه سفید را»), not «خوبه اقدام کن»، «حساسه ممکنه»
    if (!/^ را(?![\p{L}\u200c])/u.test(m.input.slice(m.index + x.length + 2 + next.length))) return null;
    // (a spoken sentence too: the spoken «the book» takes its «ه» after the adjective, «کتاب سفیده»)
    if (foreignAround(m.input, m.index, m.index + x.length + 1)) return null;
    return { message: `اگر «ه» کسرۀ اضافه است، با «ه» نوشته نمی‌شود: «${x} ${next}» (یا با کسره «${x}\u0650 ${next}»)`, replacement: x, alternatives: [x + "\u0650"], end: x.length + 1, fix: false, source: S_EZAFE };
}

/** Words that are words with «ه» too («مثله»، «سره»، «کناره»), much more often the ezafe of these: asked, with a surer score. */
const ALSO_WITH_HE = new Set("مثل مال سر کار پیش پشت کنار روی زیر".split(" "));
/** People: «دختره، پسره» is «the girl» in speech («دختره پی ام داد»): a surer score too. */
const PERSON = new Set("دختر پسر زن مرد خانم خانوم آقا یارو دکتر معلم بچه".split(" "));
/** The score from which on the card is given, on held-out blogs (1.30.0): 40–100 right 6 in 7, over 100 nearly always. */
const KASRA_CARD = 40;
const KASRA_SURE = 100;
/**
 * Words whose «ه» is their own and that no dictionary of ours has, seen among the 2,819 cards of 34 million words of blogs (right in 97 of 100 on 13 million others):
 * names («الویه»، «پارسه»), Arabic and technical words («ثلثه»، «پیشرانه»), spoken ones («یه دونه»، «نزدیکه یه ماه»).
 */
const OWN_HE = new Set(
    ("اخ الوی الحسن کیک محال حیف نزدیک عروسی آفرودیت اثاث اجل ازبکی اشراقی امراء امد اد تا با باخت بای بد بروخ بزرگ بنام پرتاب ثلث حدیث جزی خرید خشک خودی " +
        "داوودی دون رایگان سربار ستاد سلفی شرح شفیع شفیق شهید غیاثی فطری قرمز ماب معلم من مومن نادی نان نزد نصیب هرس همون هیمن وجد وس واگ ون وقتش " +
        "یادم پارس پلیس پیشران چارچوب چام کالیبر گرن گرگین").split(" ")
);
/** A number before the word, not «یه» and «چند», makes it an adjective: «گیربکس ۶ سرعته دستی»، «دو پیازه گوشت». */
const NUMBER_BEFORE = /(?:[0-9۰-۹٠-٩]|(?<![\p{L}\u200c])(?:تک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|صد))[\s\u200c]*$/u;
const NUMBER_INSIDE = /^(?:تک|دو|سه|چهار|پنج|شش|هفت|هشت|ده|صد)(.{4,})$/;
/** May «Xه» be a word made with the ending «ه/انه», or a verb: «دولایه»، «کاربرانه»، «نشناخته»، «میخواسته»؟ */
function ownHe(x: string): boolean {
    if (OWN_HE.has(x) || /^می../.test(x)) return true;
    const n = NUMBER_INSIDE.exec(x);
    if (x === "دولای" || (n && isKnown(n[1]))) return true;
    if (x.length >= 5 && !/^(?:دوران|باران|تهران|زندان|دندان|میدان|جریان|درمان|فرمان|پیمان|سامان|پایان|انسان|عنوان)$/.test(x) && x.endsWith("ان") && isKnown(x.slice(0, -2))) return true;
    return /^ن.{2,}[دت]$/.test(x) && isKnown(x.slice(1) + "ه");
}
/** May the word without its «ه» be a word in the ezafe: a word often seen, whose form with «ه» no dictionary has? */
export function mayBeKasra(x: string): boolean {
    if (x.length < 2 || x.endsWith("ه")) return false;
    if (ALSO_WITH_HE.has(x) || x === "خاطر") return true;
    const he = x + "ه";
    // a spoken word of its own («واسه»، «اگه»)
    if (writtenForm(he) || ownHe(x)) return false;
    if (isKnown(he) || (corpusBucket(he) ?? -1) >= 9) return false;
    return (corpusBucket(x) ?? -1) >= 5 || (/(?:ها|ا)ی$/.test(x) && isKnown(x.replace(/(?:ها|ا)ی$/, "")));
}
/**
 * The ezafe written «ه» («هکسره»; 1.30.0, the owner): the network of the Kasra font (util/kasra.ts) on the words our
 * dictionaries leave open. A guess, yellow: «این کتابه» and «کتابه من» are told apart by the sentence only.
 */
function heKasra(m: RegExpExecArray): PatternResult | null {
    if (!spellingReady()) return null;
    const x = m[1].replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, "");
    // a form judged a misspelling («برایه») has its red card
    if (!mayBeKasra(x) || judgedFix(x + "ه")) return null;
    const before = m.input.slice(Math.max(0, m.index - 12), m.index);
    // «به خاطره تو» (because of you), not «خاطره» the memory («اشاره به خاطره»)
    if (x === "خاطر" && !/(?<!(?:اشاره|توجه|راجع|مربوط|رجوع|نسبت|بازگشت)\s)(?<![\p{L}\u200c])به\s$/u.test(before)) return null;
    const heh = m.index + m[1].length;
    // «۶ سرعته دستی»؛ «شرحه شرحه»؛ «قانون احوال شخصیه»
    if (NUMBER_BEFORE.test(before) || m[2] === m[1] + "ه" || (x === "شخصی" && /احوال\s$/.test(before))) return null;
    const s = kasraScores(m.input, mayBeKasra).get(heh) ?? -1;
    if (s <= (ALSO_WITH_HE.has(x) || PERSON.has(x) || x === "خاطر" ? KASRA_SURE : KASRA_CARD)) return null;
    if (foreignAround(m.input, m.index, heh + 1)) return null;
    return { message: `اگر «ه» کسرۀ اضافه است، با «ه» نوشته نمی‌شود: «${m[1]} ${m[2]}» (یا با کسره «${m[1]}\u0650 ${m[2]}»)`, replacement: m[1], alternatives: [m[1] + "\u0650"], end: m[1].length + 1, fix: false, source: S_EZAFE };
}

/** A spoken word written as another, rarer one (1.18.0): the spoken spelling. */
/**
 * Adjectives in «با» («شاگرد باتربیت») that are also the preposition run into its noun («بادقت نگاه کرد») (1.29.0): no card where
 * an adjective stands (before «و», a copula, «را» or a stop, or with «ی»), else a guess, yellow, that names both.
 */
const BA_ADJECTIVES = new Set("بااصالت بااعتقاد باتربیت باجبروت باجنبه بادقت بارونق باطعم باظرفیت باقوام بامسئولیت بامنطق بامهارت باناموس بانظام".split(" "));
const ADJECTIVE_PLACE = /^\s*(?:[.!؟?،؛:…»)]|$|(?:و|را|رو|است|هست|هستند|بود|بودند|شد|شده|نیست|نبود|باشد|باشه)(?![\p{L}\u200c]))/u;
function baAdjective(m: RegExpExecArray): PatternResult | null | undefined {
    const base = BA_ADJECTIVES.has(m[0]) ? m[0] : m[0].replace(/\u200c?ی$/, "");
    if (!BA_ADJECTIVES.has(base)) return undefined;
    if (base !== m[0] || ADJECTIVE_PLACE.test(m.input.slice(m.index + m[0].length))) return null;
    const two = "با " + base.slice(2);
    return { message: `اگر «با» حرف اضافه است: «${two}»؛ اگر صفت است، «${base}» درست است`, replacement: two, alternatives: [], fix: false };
}
/** A slip with two corrections as likely (1.29.0): a guess, both. */
const TWO_READINGS = new Map([["مصاحفه", ["مصاحبه", "مصافحه"]], ["طپق", ["طبق", "تپق"]]]);
const SPOKEN_AS_OTHER = new Map([["ولا", "والا"]]);

const SOURCE = "غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده)";

/**
 * A dot between two runs of letters that is a slip inside one word (1.19.0): the word as it should be, or null. «می.شود» →
 * «می‌شود»، «گروه.های» → «گروه‌های»، «شده.است» → «شده است»، «به.ویژه» → «به‌ویژه»، «ارکس.تر» → «ارکستر»; never «رفت.او».
 * The punctuation rule asks it too, not to put a space after such a dot.
 */
export function dotInWord(rawA: string, rawB: string): string | null {
    if (!spellingReady()) return null;
    const a = rawA.replace(/ي/g, "ی").replace(/ك/g, "ک");
    const b = rawB.replace(/ي/g, "ی").replace(/ك/g, "ک");
    if (/^ن?می$/.test(a)) return verbForm(b) ? a + ZWNJ + b : null;
    // (two pieces of two letters: initials, «ای.ام. ارانسکی»، «سی.ام کوری»; but «آن.ها»)
    if (a.length <= 2 && b.length <= 2 && b !== "ها") return null;
    const word = (x: string) => isKnown(x) || (corpusBucket(x) ?? -1) >= 10;
    if (b === "است") return word(a) && !verbForm(a) ? a + " " + b : null;
    if (/^(?:ها|های|هایی|هایم|هایت|هایش|هایمان|هایتان|هایشان|اند|ای|ایم|اید)$/.test(b)) return word(a) && !verbForm(a) ? a + ZWNJ + b : null;
    const w = written(a + b);
    if (w === a + ZWNJ + b) return w;
    if ((corpusBucket(a + b) ?? -1) >= 10 && (isKnown(a + b) || inLexicon(a + b)) && !isKnown(a) && !isKnown(b)) return w ?? a + b;
    return null;
}

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            // a Persian word not touching Latin letters or digits («Windows۱۰»، «ATMها»)
            pattern: new RegExp(`(?<![A-Za-z0-9۰-۹])${START}${LETTER}[${"\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06CC\\u06A9\\u06AF\\u067E\\u0686\\u0698"}${ZWNJ}]{2,}${END}(?![A-Za-z0-9۰-۹])`, "g"),
            check: (m) => {
                // a stretch or words run together, longer than any word: no guess; and a word of the lexicon is no typo
                // (1.6.18: both asked first, before the rest, which looks at the whole text for each word)
                if (m[0].length > MAX_WORD) return null;
                // (before every check of this rule, the glued preposition's too: a word that is also two goes to BA_ADJECTIVES)
                if (judgedRight(m[0])) return null;
                if (spellingReady()) {
                    const ba = baAdjective(m);
                    if (ba !== undefined) return ba;
                    const two = TWO_READINGS.get(m[0]);
                    if (two) return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «${two[0]}» یا «${two[1]}»`, replacement: two[0], alternatives: [two[1]], fix: false };
                }
                if (spellingReady()) {
                    // a preposition or a conjunction glued to the word (1.16.0): asked before the lexicon, which holds «بمن»
                    if (!(gozarCorrection(m[0]) || MISSPELLED.has(m[0]) || misspelledHomophone(m[0]) || handledByShortcuts(m[0]))) {
                        const g = glued(m, spokenAt(registerSegments(m.input), m.index)) ?? gluedKe(m);
                        if (g) return g;
                    }
                    // a spoken word spelt as another, rarer word (1.18.0, the owner: «ما ولا نداریم؛ شکل درست عامیانه والا»): a guess,
                    // yellow, not in Arabic («ولا حول ولا قوة») nor «اهل ولا» (devotion)
                    const sw = SPOKEN_AS_OTHER.get(m[0]);
                    if (sw && !foreignAround(m.input, m.index, m.index + m[0].length) && !/(?:اهل|ولای|و)\s+$/.test(m.input.slice(Math.max(0, m.index - 8), m.index)) && !/^\s*(?:و|ولا)(?![\p{L}])/u.test(m.input.slice(m.index + m[0].length)))
                        return { message: `«${m[0]}» در گفتار به معنای «والله» درست «${sw}» است`, replacement: sw, fix: false };
                    // a rare form of the lexicon one sure slip from a frequent word (1.19.1, the owner: «منن» got no card, «متن»):
                    // a guess, yellow (the forms in no list: strange)
                    if (inLexicon(m[0], true)) return gozarCorrection(m[0]) || MISSPELLED.has(m[0]) || misspelledHomophone(m[0]) || handledByShortcuts(m[0]) ? null : weakNear(m);
                }
                // the same unknown word twice in a paragraph is a name or a term, not a typo; in the whole text too (1.6.5:
                // on held-out Wikipedia articles, a word that came back elsewhere in its article was the article's name or
                // term 17 times in 19: «باباکو»، «گذرداد»، «دردوک»), also with a plural ending («اسکارن» … «اسکارنهایی»)
                // (1.19.0, the Fable audit: a typo the writer repeats is a typo too: the sure corrections below — a homophone, a
                // judged form, a «می» verb, a word that exists nowhere — are no longer let off, only the guesses after them)
                const again = twice(m.input, m[0]) || recurs(documentText(), m[0]);
                // the gozar and misspellings rules correct these with the book's page
                if (gozarCorrection(m[0]) || MISSPELLED.has(m[0]) || misspelledHomophone(m[0]) || handledByShortcuts(m[0])) return null;
                // a spoken form («چمدون‌های»، «میگه»، «خانما»، «کلاهتو»): fine in a spoken sentence; in a
                // written one the spoken-word rule offers the written form (blue) where it is sure of it,
                // and a typo guess would be absurd anyway (a known word with a spoken ending)
                const inSpoken = spokenAt(registerSegments(m.input), m.index);
                // a form judged a misspelling, one by one (1.17.0, 1.26.0): red, a button; not made by «درست‌کن»
                const judged = (): PatternResult | null => {
                    const jf = judgedFix(m[0]);
                    const jPrev = m.input.slice(Math.max(0, m.index - 25), m.index).match(/([\p{L}\u200c]+) $/u)?.[1] ?? "";
                    const jNext = m.input.slice(m.index + m[0].length).match(/^ ([\p{L}\u200c]+)/u)?.[1] ?? "";
                    // (or the second part of a compound split by a space: «جست وجوی» is the spaced-compounds rule's, not «وجوی» ←
                    // «جست‌وجوی»; 1.19.0)
                    const jBroken = (jNext && brokenWord(m[0], jNext)) || (jPrev && brokenWord(jPrev, m[0])) || (jPrev && (isKnown(jPrev + ZWNJ + m[0]) || inLexicon(jPrev + m[0]) || jf?.replace(/\u200c/g, "") === jPrev + m[0]));
                    const alone = jf ? unwrapped(m.input, m.index, m.index + m[0].length) : null;
                    if (jf && alone && !jBroken && !nameContext(...alone, "list") && !surelyName(...alone) && !foreignAround(m.input, m.index, m.index + m[0].length)) {
                        const to = written(jf) ?? jf;
                        if (to !== m[0]) return { message: `«${m[0]}» غلط املایی است؛ درستش «${to}» است`, replacement: to, choice: true };
                    }
                    return null;
                };
                if (notSpoken(m[0])) return judged();
                if (spoken(m[0])) return null;
                // «توصورتم» in a spoken sentence: «تو صورتم» (the spoken-spelling rule)
                if (/^تو/.test(m[0]) && knownish(m[0].slice(2)) && inSpoken) return null;
                // a short word run into a spoken one: «بااون» → «با اون» (not «براون»)
                // (not a word of the lexicon: «توماس» is a name, not «تو ماس»; 1.6.4)
                const run = spellingReady() && accepted(m[0]) ? null : m[0].match(/^(با|از|به|که|تو|رو|این|اون|یه|در)(.{3,})$/);
                const rest = run ? spoken(run[2]) : null;
                // «تومنو» (1.6.15): also «تومن» + «و» → «تومن رو»; «تومنی»، «تومنیا»: a word as written, no card
                const j = run && run[1] === "تو" && !again ? toJoined(m[0], "تو " + run[2], m.input, m.index) : null;
                if (j?.none) return null;
                if (j) return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «تو ${run![2]}» یا «${j.word} رو»`, replacement: j.first, alternatives: [j.second], fix: false };
                if (run && rest && !rest.hint && !again) {
                    const two = run[1] + " " + run[2];
                    return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «${two}»`, replacement: two, fix: false };
                }
                // a closed list of three-letter misspellings of frequent words, found in the blogs and Wikipedia (1.6.5)
                const closed = THREE_LETTER.get(m[0]);
                if (closed && !again && spellingReady() && !accepted(m[0])) return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «${closed}»`, replacement: closed, alternatives: [], fix: false };
                // a homophone letter swapped, sure (1.14.0, sureHomophone): red, unless the word is a name or a word of
                // another language by what is around it
                const homo = sureHomophone(m[0]);
                if (homo && !nameContext(m.input, m.index, m.index + m[0].length) && !surelyName(m.input, m.index, m.index + m[0].length) && !foreignAround(m.input, m.index, m.index + m[0].length)) {
                    const to = written(homo) ?? homo;
                    return { message: `«${m[0]}» غلط املایی است و یک حرف هم‌صدا جابه‌جا شده: «${to}»`, replacement: to };
                }
                // a word that exists nowhere, one frequent word a typing slip away (1.15.0): red; the correction is made by
                // «درست‌کن» when the slip is of a sure kind, else offered as a button only
                const jr = judged();
                if (jr) return jr;
                // a verb with «می» one sure homophone letter from a known verb, also a spoken one (1.19.0, a reader:
                // «می‌طونستم» ← «می‌تونستم»): red, a button, in spoken sentences too
                const mh = miHomophone(m[0]);
                if (mh && !foreignAround(m.input, m.index, m.index + m[0].length)) {
                    const to = written(mh) ?? mh;
                    if (to !== m[0]) return { message: `«${m[0]}» غلط املایی است و یک حرف هم‌صدا جابه‌جا شده: «${to}»`, replacement: to, choice: true };
                }
                // two frequent words run together («منرفتم»; 1.19.0, the Fable audit): no red typo fix («می‌رفتم» was offered)
                const pairHere = gluedPair(m[0], inSpoken);
                const split2 = knownSplit(m[0]);
                const nw = inSpoken || pairHere || /(?:^|[\s\u200c])ن?می\s+$/.test(m.input.slice(Math.max(0, m.index - 5), m.index)) ? null : nonwordRed(m[0]);
                if (nw && !nameContext(m.input, m.index, m.index + m[0].length, "list") && !surelyName(m.input, m.index, m.index + m[0].length) && !foreignAround(m.input, m.index, m.index + m[0].length)) {
                    const to = written(nw.to) ?? nw.to;
                    // a word broken by a space («اصطلا حات»، «جتماعی» after «ا»): the spacing rules, not a typo
                    const before = m.input.slice(Math.max(0, m.index - 20), m.index).match(/([\p{L}\u200c]+)[ \u200c]$/u)?.[1] ?? "";
                    const after = m.input.slice(m.index + m[0].length).match(/^[ \u200c]([\p{L}\u200c]+)/u)?.[1] ?? "";
                    const broken = (before && inLexicon(before + m[0])) || (after && inLexicon(m[0] + after));
                    // a word the text repeats: a name 3 times in 4 («ساخو» … «ساخو», the footballer): a guess, yellow
                    if (to !== m[0] && !broken && again) return { message: `«${m[0]}» در واژه‌نامه نیست؛ اگر نام نیست، شاید «${to}»`, replacement: to, fix: false };
                    if (to !== m[0] && !broken && split2) {
                        const two = split2.join(" ");
                        return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید ${[two, to].map((x) => `«${x}»`).join(" یا ")}`, replacement: two, alternatives: [to], fix: false };
                    }
                    if (to !== m[0] && !broken) {
                        // red, a button; not made by «درست‌کن» until it is measured right every time (1.15.0: right on 35 of 39
                        // new red cards on blogs, 11 of 17 on Wikipedia, where the rest were names)
                        if (nw.sure) return { message: `«${m[0]}» در فارسی واژه نیست؛ درستش «${to}» است`, replacement: to, choice: true };
                        const others = (nw.others ?? []).map((x) => written(x) ?? x);
                        return { message: `«${m[0]}» در فارسی واژه نیست؛ درستش ${[to, ...others].map((x) => `«${x}»`).join(" یا ")} است`, replacement: to, alternatives: others, choice: true };
                    }
                }
                // (a preposition or a pronoun run into a word is no name, however often the text does it: 1.24.0)
                if (again && !pairHere?.some(isClosedWord)) return null;
                // one letter changed for another (1.15.0): a guess, yellow, beside no name
                const guess = inSpoken || pairHere ? null : nonwordGuess(m[0]);
                if (guess && !nameContext(m.input, m.index, m.index + m[0].length, "list") && !surelyName(m.input, m.index, m.index + m[0].length) && !foreignAround(m.input, m.index, m.index + m[0].length)) {
                    const to = written(guess) ?? guess;
                    if (to !== m[0]) return { message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «${to}»`, replacement: to, fix: false };
                }
                const r = spellingCheck(m[0], inSpoken);
                // (1.17.0: wherever a guess is dropped below, a word in no list still gets the yellow card of strange)
                // a word with nothing convincing to offer gets no card (1.6.4: «در واژه‌نامه نیست» alone was
                // right on 24 of 135 judged cards, 1 of 86 on Wikipedia: names, loanwords, spoken forms), unless it
                // looks like no Persian word at all (1.8.0: a blue card, strange)
                if (!r || "note" in r) return strange(m);
                const s = [...new Set(r.suggestions.map(written).filter((x): x is string => !!x && x !== m[0]))];
                if (!s.length) return strange(m);
                // «را» after a word only: «موسیقی، راکرهای مرد» is no «را» (1.6.5)
                if (/^را /.test(s[0]) && !/[\p{L}\u200c]\s+$/u.test(m.input.slice(Math.max(0, m.index - 30), m.index))) return strange(m);
                // a guess (not a function word run into the next one) beside a name: the word is a name too
                if (!sure(s[0]) && nameContext(m.input, m.index, m.index + m[0].length)) return strange(m);
                // even a function word run into a word: not when the word is a name by what is around it (1.6.5:
                // on held-out Wikipedia «علیرضا وحدی»، «ژان ووترا»، «خط تاجان- مشهد»، ««وخاور»»، «یاباد روستایی …»)
                if (sure(s[0]) && s[0].includes(" ") && surelyName(m.input, m.index, m.index + m[0].length)) return strange(m);
                // a written word of three letters: a name or a term 8 times in 10 on held-out Wikipedia
                // («فتز»، «پبو»، «پسخ»، «کنب»، «وسو»; 1.6.4)
                if (!inSpoken && m[0].length <= 3 && !/اً$/.test(s[0])) return strange(m);
                // a part of a compound with the word before: «تبارک وتعالی» («تبارک‌وتعالی»)
                const prevWord = tail1(m.input, m.index, /\s/, /[\p{L}\u200c]/u).match(/([\p{L}\u200c]+)\s+$/u)?.[1] ?? "";
                if (prevWord && (isKnown(prevWord + m[0]) || isKnown(prevWord + ZWNJ + m[0]))) return strange(m);
                // a written word one letter short of a word at its end: «محرو» (place) → «محروم»، «دوقل» (a game) → «دوقلو»
                if (!inSpoken && !s[0].includes(" ") && s[0].length === m[0].length + 1 && s[0].startsWith(m[0])) return strange(m);
                const others = s.slice(1).map((x) => `«${x}»`).join("، ");
                return {
                    message: `«${m[0]}» در واژه‌نامه نیست؛ شاید «${s[0]}»${others ? ` (یا ${others})` : ""}`,
                    replacement: s[0],
                    alternatives: s.slice(1),
                    fix: false
                };
            }
        },
        {
            // the ezafe written «ه»: «کتابه سفید را» (1.19.0)
            pattern: new RegExp(`(?<![${LETTERS}${ZWNJ}])([${LETTERS}${ZWNJ}]{2,})ه(?= ([${LETTERS}${ZWNJ}]+))`, "g"),
            check: (m) => heKasra(m) ?? heEzafe(m)
        },
        {
            // a kashida left over from a dash, glued to the end of a word (1.16.0): «کردـ کدخدا»، «سیرـ»
            pattern: new RegExp(`(?<![${LETTERS}\\u0640${ZWNJ}])([${LETTERS}${ZWNJ}]{2,})(\\u0640+)(?![${LETTERS}\\u0640\\u064B-\\u0652])`, "g"),
            check: (m) => {
                const w = m[1];
                if (!spellingReady() || foreignAround(m.input, m.index, m.index + w.length)) return null;
                const after = m.input.slice(m.index + m[0].length);
                // «میـ خواهد»: a word broken at the end of a line
                const next = after.match(/^\s+([\p{L}‌]+)/u)?.[1] ?? "";
                if (/^ن?می$/.test(w)) {
                    // only a verb follows: «گریخته‌ایم»، «خواهد»؛ never «می —»
                    if (!next || !(verbForm(next) || inLexicon(w + ZWNJ + next) || isKnown(w + ZWNJ + next) || /^(?:\p{L}+)(?:ه‌ایم|ه‌اید|ه‌اند|ه‌ام|ه‌ای|ه‌است|ه)$/u.test(next))) return null;
                    const to = w + ZWNJ + next;
                    return { message: `«${w}ـ ${next}» یک کلمه است که کشیده و فاصله دو تکه‌اش کرده: «${to}»`, replacement: to, end: m[0].length + after.match(/^\s+/)![0].length + next.length, choice: true, source: S_OCR };
                }
                if (!(isKnown(w) || inLexicon(w, true) || verbForm(w))) return null;
                // the book's way to show a piece of a word, a short ending in quotes: «ـ ووـ»، «ـستان» (2 of the 5 quoted
                // kashidas of all the corpora; «قفلـ» is a word and gets the card)
                if ((/[«(]\s*ـ?\s*$/.test(m.input.slice(Math.max(0, m.index - 3), m.index)) || /^\s*[»)]/.test(after)) && piece(w)) return null;
                const space = after.match(new RegExp(`^[^\\S\\n]+(?=[${LETTERS}«(])`))?.[0];
                return space
                    ? { message: `کشیده (ـ) به پایان «${w}» چسبیده است؛ اگر خط تیره است: «${w} — …»`, replacement: " — ", alternatives: [" "], start: w.length, end: m[0].length + space.length, choice: true, source: S_OCR }
                    : { message: `کشیده (ـ) به پایان «${w}» چسبیده است و باید حذف شود`, replacement: "", start: w.length, source: S_OCR };
            }
        },
        {
            // a kashida left over from a dash, glued to the start of a word (1.16.0): «کرد ـمن»، «بودم.ـاما»
            // (at the start of a line it is the dialogue dash: punctuation.ts; after a digit, a numbering: «۳ـ»)
            pattern: new RegExp(`((?<=[${LETTERS}])[^\\S\\n]+|(?<=[.،؛!؟:»(«])[^\\S\\n]*)(\\u0640+)([${LETTERS}${ZWNJ}]+)(?![${LETTERS}\\u0640])`, "g"),
            check: (m) => {
                const w = m[3];
                if (w.length < 2 && !/^(م|ت|ش|و|ی)$/.test(w)) return null;
                if (!spellingReady() || foreignAround(m.input, m.index, m.index + m[0].length)) return null;
                if (!(isKnown(w) || inLexicon(w, true) || verbForm(w) || KASHIDA_ENDINGS.has(w) || w.length === 1)) return null;
                // a piece of a word in the book's way («ـستان»)
                if ((/^\s*[»)]/.test(m.input.slice(m.index + m[0].length)) || /[«(]\s*$/.test(m.input.slice(Math.max(0, m.index - 2), m.index))) && piece(w)) return null;
                // an ending marked off by a kashida («رتبه ـم»، «پیشرفت ـتون»): joined to its word
                // «مزخرف ـو چرت»: the conjunction «و» (spoken «o»): the kashida goes
                if (w === "و" && m[1]) return { message: "کشیده (ـ) پیش از «و» آمده است و باید حذف شود", replacement: " ", end: m[1].length + m[2].length, source: S_OCR };
                if (KASHIDA_ENDINGS.has(w) || /^(م|ت|ش|ی|ا)$/.test(w)) {
                    if (!m[1]) return null;
                    const before = m.input[m.index - 1];
                    const glue = isNonJoining(before) ? "" : ZWNJ;
                    return { message: `کشیده (ـ) پسوند «${w}» را از کلمه جدا کرده است؛ پسوند به کلمه می‌چسبد`, replacement: glue, end: m[1].length + m[2].length, source: S_OCR };
                }
                // right after «(» or «»: nothing to dash from, the kashida goes
                if (!m[1] && /[(«]/.test(m.input[m.index - 1] ?? "")) return { message: `کشیده (ـ) به آغاز «${w}» چسبیده است و باید حذف شود`, replacement: "", end: m[2].length, source: S_OCR };
                return {
                    message: `کشیده (ـ) به آغاز «${w}» چسبیده است؛ اگر خط تیره است: «… — ${w}»`,
                    replacement: " — ",
                    alternatives: [" "],
                    end: m[1].length + m[2].length,
                    choice: true,
                    source: S_OCR
                };
            }
        },
        {
            // a numbering written with a kashida (1.16.0): «۳ـگیاه‌ها»، «۲ـ آتش» → «۳- گیاه‌ها» (the owner's form)
            pattern: new RegExp(`(?<=[۰-۹0-9])\\u0640+[^\\S\\n]*(?=[${LETTERS}])`, "g"),
            check: () => (spellingReady() ? { message: "پس از عدد شماره، خط تیره و یک فاصله می‌آید، نه کشیده: «۳- …»", replacement: "- ", source: S_OCR } : null)
        },
        {
            // a word broken in three pieces or more (1.19.0, a reader: «نمی اف تا. د» is «نمی‌افتاد»): short pieces (four
            // letters at most), one a lone letter, that make one frequent word together; a dot is let in only before a
            // last lone letter («تا. د»), not between sentences («آن. چه»، «ما. در») nor in an abbreviation («ج. ا. ا»)
            pattern: new RegExp(`(?<![${LETTERS}${ZWNJ}\u0640.])[${LETTERS}]{1,4}(?:(?: |\\. )[${LETTERS}]{1,4}){2,7}(?![${LETTERS}${ZWNJ}\u0640])`, "g"),
            check: (m) => {
                if (!spellingReady()) return null;
                const parts = [...m[0].matchAll(new RegExp(`[${LETTERS}]+`, "g"))].map((p) => ({ w: p[0], at: p.index! }));
                // the longest span first, from each start
                for (let i = 0; i < parts.length - 2; i++)
                    for (let j = parts.length - 1; j > i + 1; j--) {
                        const span = parts.slice(i, j + 1);
                        const from = span[0].at;
                        const to = span[span.length - 1].at + span[span.length - 1].w.length;
                        const text = m[0].slice(from, to);
                        const dot = text.includes(".");
                        if (dot && !(text.indexOf(".") === text.lastIndexOf(".") && new RegExp(`\\. [${LETTERS}]$`).test(text) && DOT_AFTER.test(m.input.slice(m.index + to)))) continue;
                        if (!span.some((p, k) => p.w.length === 1 && !(p.w === "و" && k > 0 && k < span.length - 1))) continue;
                        // (no frequent word of three letters or more after the first piece: «رسید ه است» is «رسیده است»)
                        if (span.slice(1).some((p) => p.w.length >= 3 && (corpusBucket(p.w) ?? -1) >= 12)) continue;
                        const joined = span.map((p) => p.w).join("").replace(/ي/g, "ی").replace(/ك/g, "ک");
                        const mi = /^ن?می/.test(joined) && verbForm(joined.replace(/^ن?می/, ""));
                        if (!(mi ? (corpusBucket(joined.replace(/^ن?می/, "")) ?? -1) >= 10 : (corpusBucket(joined) ?? -1) >= 10 && (isKnown(joined) || inLexicon(joined)))) continue;
                        if (foreignAround(m.input, m.index + from, m.index + to)) return null;
                        // (an ending after «ه» takes a ZWNJ: «منطق ه ای» → «منطقه‌ای»)
                        const fix = (written(joined) ?? joined).replace(/(.{2,}ه)(ای|ایی|ها|های|هایی)$/, "$1\u200c$2");
                        return { message: `«${text}» یک کلمه است که فاصله${dot ? " و نقطه" : ""} تکه‌تکه‌اش کرده: «${fix}»`, replacement: fix, start: from, end: to, choice: true, source: S_OCR };
                    }
                return null;
            }
        },
        {
            // a verb with «می/نمی» broken in pieces by spaces, every piece a word (1.19.1, the owner: «نمی اف تا» got no card;
            // the check above wants a lone letter): «می/نمی» on its own, then short pieces (four letters at most) that make a
            // frequent verb together («نمی اف تد» → «نمی‌افتد»: red, a button), or one with a letter put at the end («نمی اف تا»
            // → «نمی‌افتاد»: a guess, yellow). «می» before a verb is the mi-prefix rule's («می رود»)
            pattern: new RegExp(`(?<![${LETTERS}${ZWNJ}ـ])(ن?می) ([${LETTERS}]{1,4}(?: [${LETTERS}]{1,4}){0,2})(?![${LETTERS}${ZWNJ}ـ])`, "g"),
            check: (m) => {
                if (!spellingReady()) return null;
                const pieces = m[2].split(" ");
                const first = pieces[0].replace(/ي/g, "ی").replace(/ك/g, "ک");
                // a whole verb after «می»: the mi-prefix rule («می رود»); a spoken one is no broken word to guess at («می کنن و»)
                if (verbForm(first)) return null;
                const saidFirst = spokenInflection(m[1] + first) || spokenInflection("می" + first);
                // a lone letter after: the check above («نمی اف تا. د»)
                if (new RegExp(`^\\.? [${LETTERS}](?![${LETTERS}${ZWNJ}])`).test(m.input.slice(m.index + m[0].length))) return null;
                // (seen alone or with «می» 32 times at least, «توانم»; a guess 512 times: «افتاد»)
                const frequent = (v: string | null, min = 9) => !!v && Math.max(corpusBucket(v) ?? -1, corpusBucket("می" + v) ?? -1, corpusBucket("نمی" + v) ?? -1) >= min;
                // the longest span first
                for (let k = pieces.length; k >= 1; k--) {
                    const span = pieces.slice(0, k);
                    const rest = span.join("").replace(/ي/g, "ی").replace(/ك/g, "ک");
                    if (rest.length < 3) continue;
                    const end = m[1].length + 1 + span.join(" ").length;
                    const text = m[0].slice(0, end);
                    let fix: string | null = null;
                    let sure = false;
                    const v = k > 1 ? verbForm(rest) : null;
                    // a spoken verb: one piece is the mi-prefix rule's («می کنن»); pieces of one are joined («نمی اف تا» ← «نمی‌افتا»)
                    const said = spokenInflection(m[1] + rest) || spokenInflection("می" + rest);
                    if (v && frequent(v, 5)) {
                        fix = v;
                        sure = true;
                    } else if (!saidFirst && (!said || k > 1)) {
                        const found = [...new Set([..."دمیتن"].map((c) => verbForm(rest + c)).filter((x): x is string => frequent(x)))];
                        if (found.length === 1) fix = found[0];
                        else if (said) fix = rest;
                    }
                    if (!fix) continue;
                    if (foreignAround(m.input, m.index, m.index + end)) return null;
                    const to = m[1] + ZWNJ + fix;
                    const also = said && fix !== rest ? [m[1] + ZWNJ + rest] : [];
                    return sure
                        ? { message: `«${text}» یک کلمه است که فاصله تکه‌تکه‌اش کرده: «${to}»`, replacement: to, end, choice: true, source: S_OCR }
                        : { message: `«${text}» کلمه‌ای است که فاصله تکه‌تکه‌اش کرده؛ شاید ${[to, ...also].map((x) => `«${x}»`).join(" یا ")}`, replacement: to, alternatives: also, end, fix: false, source: S_OCR };
                }
                return null;
            }
        },
        {
            // a dot inside a word (1.19.0): «می.شود»، «گروه.های»، «به.ویژه» (a dot for the ZWNJ), «ارکس.تر»; one dot, not
            // a chain («او.سی.ال.سی») nor a missing space after a full stop («رفت.او»)
            pattern: new RegExp(`(?<![${LETTERS}${ZWNJ}\u0640.])([${LETTERS}]{2,})\\.([${LETTERS}]{2,})(?![${LETTERS}${ZWNJ}\u0640])(?!\\.[${LETTERS}])`, "g"),
            check: (m) => {
                if (!spellingReady()) return null;
                const fix = dotInWord(m[1], m[2]);
                if (!fix || foreignAround(m.input, m.index, m.index + m[0].length)) return null;
                return { message: `نقطه درون کلمه افتاده است: «${fix}»`, replacement: fix, choice: true, source: S_OCR };
            }
        },
        {
            // a word broken in two by a space (1.16.0): «کتا بخانه» → «کتابخانه»
            pattern: new RegExp(`(?<![${LETTERS}${ZWNJ}\\u0640])([${LETTERS}]{2,})(?= ([${LETTERS}${ZWNJ}]{2,})(?![${LETTERS}${ZWNJ}\\u0640]))`, "g"),
            check: (m) => {
                const a = m[1];
                const b = m[2];
                if (!spellingReady() || AFFIX_BEFORE.has(a) || AFFIX_AFTER.has(b) || AFFIX_AFTER.has(b.split(ZWNJ)[0])) return null;
                const to = brokenWord(a, b);
                if (!to) return null;
                if (foreignAround(m.input, m.index, m.index + a.length + 1 + b.length) || nameContext(m.input, m.index, m.index + a.length + 1 + b.length, "list")) return null;
                return { message: `«${a} ${b}» یک کلمه است که فاصله دو تکه‌اش کرده: «${to}»`, replacement: to, end: a.length + 1 + b.length, choice: true, source: S_OCR };
            }
        }
    ]
}));
