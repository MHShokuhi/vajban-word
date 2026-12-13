/*
 * ترکیب‌های فاصله‌دار: «جامعه شناس» ← «جامعه‌شناس»، «دانش آموزان» ← «دانش‌آموزان»
 *
 * همۀ ترکیب‌های فرهنگ املایی که با نیم‌فاصله یا پیوسته آمده‌اند؛ با فاصله نوشتنشان
 * غلط است (کتاب بر سلیقۀ ویکی‌پدیا مقدّم است). شمارش ویکی‌پدیا فقط رنگ را تعیین می‌کند
 * (scripts/lists/build_compounds.py):
 * - قرمز: صورت فاصله‌دار دو کلمۀ مستقل نمی‌تواند باشد («آموز» به‌تنهایی کلمه نیست).
 * - زرد: می‌تواند دو کلمه هم باشد («کار خانه» = «کارِ خانه»، «خانۀ دار»)؛ پیشنهاد با
 *   «اگر … یک واژه است».
 * - کنار گذاشته: با حرف اضافه و مانند آن («به نام»، «در گذشته») یا با فعل («قرار داد»).
 * ترکیب‌های فهرست پیشین (۱.۳.۱، برگزیده با شمارش ویکی‌پدیا) همان قرمز می‌مانند.
 * پسوند پیوسته پس از جزء آخر هم پذیرفته است: «رئیس جمهوری»، «جمع آوری‌ها»؛ پسوندی که از
 * جزء آخر کلمۀ مستقل («آموزش») یا فعل («یابیم») بسازد، زرد یا بی‌گزارش است.
 */
import { createPatternRule } from "../util/pattern-rule";
import { START, END, ZWNJ, WORD, WORD_CHAR, LETTER, toPersianDigits } from "../util/persian";
import data from "../dict/spaced-compounds.json";
import commonNouns from "../dict/hazm-common-nouns.json";
import { isKnown } from "../util/words";
import { corpusBucket } from "../util/speller";
import { registerSegments, spokenAt, writtenForm } from "../util/colloquial";
import hazmAdjectives from "../dict/hazm-adjectives.json";
import { wordsBack } from "../util/tail";
import { verbForm } from "./mi-prefix";

/** Words of their own: «دست سازمان» is «دست» + «سازمان», not «دست‌ساز» + «مان». */
const STANDALONE = new Set<string>([...commonNouns.words, ...hazmAdjectives.adjectives]);
const ADJECTIVE = new Set<string>(hazmAdjectives.adjectives);
const NOUN = new Set<string>(commonNouns.words);
/** Last words that make two words of a spaced pair: the spoken «را», pronouns. */
const TWO_WORDS_LAST = new Set(["رو", "را", "من", "تو", "او", "ما", "شما", "اون", "اونا", "منم", "توام", "اینو", "اونو"]);
/** A light verb as the last word: «پاک کنی» is a compound verb (compound-verbs: spaced), not «پاک‌کنی». */
const LIGHT_VERB_WORD = new RegExp(
    "^(?:" +
        // compound-verbs' forms: past stems with a person ending or «ن», bare present stems with a person ending
        "(?:کرد|شد|نمود|گردید|داد|گرفت|داشت|زد|گفت|یافت)(?:|م|ی|یم|ید|ند|ن)" +
        "|(?:ن?می\u200c?|ب|ن)?(?:کن|شو|نما|گرد|ده|گیر|دار|زن|گوی|یاب)(?:م|ی|د|یم|ید|ند)" +
        // a negated past: «حال ندارم» is «ندارم», not «حال‌ندار» + «م» (1.6.1)
        "|ن(?:کرد|شد|داد|گرفت|داشت|زد|گفت|یافت)(?:|م|ی|یم|ید|ند|ن)" +
    ")$"
);

interface Entry {
    spaced: string;
    /** Persian Wikipedia's count (1.21.0): one word, spaced; the source says so */
    wiki?: [number, number];
    to: string;
    page: number;
    /** the 2nd edition of دستور خط overrides the farhang's form */
    book?: boolean;
    /** the spaced form can also be two words (yellow) */
    amb?: boolean;
    /** suffixes after the last part that make it a standalone word (yellow) or a verb (no report) */
    ambSuf?: string[];
    verbSuf?: string[];
}
type Row = [string, string | number, number, number, string?, string?];


// «انگلیسی زبان» ← «انگلیسی‌زبان»: the farhang has «انگلیسی‌زبان» (ص ۷۸)، «فارسی‌زبان» (ص ۴۶۵)،
// «آذری‌زبان» (ص ۳۵); other languages by the same pattern. «X زبان» is also «X» + «زبان»
// («زبان فارسی زبان رسمی است»), so only «X زبانان» and «X زبان» after a plural or a
// people-noun («کشورهای انگلیسی زبان»، «مردم فارسی زبان») are taken.
const LANG_PAGE: Record<string, number> = { انگلیسی: 78, فارسی: 465, آذری: 35 };
const LANGS = [
    "انگلیسی", "فارسی", "آذری", "عربی", "ترکی", "فرانسوی", "آلمانی", "روسی", "اسپانیایی", "کردی", "ایتالیایی",
    "چینی", "ژاپنی", "پرتغالی", "هلندی", "ارمنی", "یونانی", "لاتین", "عبری", "هندی", "اردو", "پشتو", "بلوچی", "ترکمنی", "گرجی", "تاجیکی"
];
const PEOPLE = /(?:ها|های|مردم|جوامع|ملل|اقوام|جمعیت|جامعه|جامعۀ|جامعهٔ|کشور|مناطق|منطقه|منطقۀ|منطقهٔ|افراد|نویسندگان|شاعران|کاربران|خانواده|خانواده‌های)$/;
// «X زبان» of a language is left to the check below, which looks at the context
const isLang = (spaced: string) => /^\S+ زبان(ان)?$/.test(spaced) && LANGS.includes(spaced.split(" ")[0]);
const ENTRIES = new Map<string, Entry>((data.entries as Entry[]).filter((e) => !isLang(e.spaced)).map((e) => [e.spaced, e]));
for (const [spaced, to, page, kind, amb, verb] of data.more as Row[]) {
    if (ENTRIES.has(spaced) || isLang(spaced)) continue;
    // a joined target with a silent «ه» inside («همه مهم» → «همهمهم») cannot be right: the book puts a ZWNJ there
    if (to === 1 && /ه /.test(spaced)) continue;
    ENTRIES.set(spaced, {
        spaced,
        to: to === 0 ? spaced.replace(/ /g, ZWNJ) : to === 1 ? spaced.replace(/ /g, "") : (to as string),
        page,
        amb: (kind & 1) === 1,
        book: (kind & 2) === 2,
        ambSuf: amb ? amb.split(",") : undefined,
        verbSuf: verb ? verb.split(",") : undefined
    });
}
const SUFFIXES = ["", "ی", "ها", "های", "ان", "ات", "ش", "شان", "ای", "یی", "م", "ت", "مان", "تان"];
// Persian Wikipedia's compounds that the farhang does not list (1.21.0): always the two-word question (yellow)
for (const [spaced, to, one, apart] of ((data as unknown as { wiki?: Array<[string, string, number, number]> }).wiki ?? [])) {
    if (ENTRIES.has(spaced)) continue;
    ENTRIES.set(spaced, { spaced, to, page: 0, amb: true, wiki: [one, apart] });
}
const MAX_PARTS = Math.max(...[...ENTRIES.keys()].map((k) => k.split(" ").length));

/** The compound that starts at the matched word, if any: the most words first, then the longest last part. */
function findCompound(m: RegExpExecArray): { len: number; e: Entry; suf: string; amb: boolean } | null {
    const words: Array<{ w: string; at: number }> = [{ w: m[1], at: 0 }];
    const rest = m[2] ?? "";
    for (const w of rest.matchAll(new RegExp(WORD, "g"))) words.push({ w: w[0], at: m[1].length + w.index! });
    for (let n = Math.min(MAX_PARTS, words.length); n >= 2; n--) {
        const head = words.slice(0, n - 1).map((x) => x.w).join(" ");
        const last = words[n - 1];
        // the last word up to its end or a ZWNJ («جمع آوری‌ها»: «آوری», then «‌ها» stays)
        const cuts = [last.w.length];
        for (let i = last.w.length - 1; i > 0; i--) if (last.w[i] === ZWNJ) cuts.push(i);
        for (const cut of cuts) {
            const tok = last.w.slice(0, cut);
            for (const suf of SUFFIXES) {
                if (suf && !tok.endsWith(suf)) continue;
                const e = ENTRIES.get(`${head} ${tok.slice(0, tok.length - suf.length)}`);
                if (!e) continue;
                if (suf && e.verbSuf?.includes(suf)) continue;
                // the last word with its «suffix» is a word of its own («سازمان»، «بافت»): not this compound
                if (suf && STANDALONE.has(tok)) continue;
                if (LIGHT_VERB_WORD.test(tok)) continue;
                return { len: last.at + cut, e, suf, amb: !!e.amb || (!!suf && !!e.ambSuf?.includes(suf)) };
            }
        }
    }
    return null;
}
/** A light verb next: «زبان باز کرد» is «باز کرد», not «زبان‌باز» (only for the two-word readings). */
const LIGHT_VERB = new RegExp(
    `^\\s+(?:ن?می${ZWNJ}?|ب|ن)?(?:کرد|کن|شد|شو|داد|ده|زد|زن|گرفت|گیر|آمد|آی|آورد|آور|خورد|خور|کشید|کش|داشت|دار|ساخت|ساز|نمود|نما|گشت|گرد|رفت|رو|بست|بند|افتاد|افت|انداخت|انداز|یافت|یاب)`
);
/** A number word as the first part: «یک بار»، «دو دل»، «پنج ساله». */
const NUMBER_WORD = /^(?:یک|یه|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|شانزده|هفده|هجده|نوزده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|هزار|چند)$/;
/** The last word with its suffix a word of another kind: «دارای» (not «مجموعه‌دار» + «ای»)، «روی»، «گاهی»، «یکی» («این مکان یکی از …»). */
const OTHER_WORD = new Set(["دارای", "روی", "گاهی", "یکی"]);
/**
 * The pair as two words, by what is around it (1.6.4; the judged yellow cards of 1.6.3 were wrong 26
 * times in 160 on blogs, 33 on Wikipedia): `prev`/`next` the words before and after, `first`/`last`
 * the pair's first and last word as written (with its suffix), `more` what follows the last word after a ZWNJ
 * («ها» of «سال‌ها»), `spoken` a spoken sentence.
 */
function twoWords(first: string, last: string, tok: string, suf: string, more: string, prev: string, next: string, after: string, spoken: boolean, beforePrev = ""): boolean {
    // a number counting on («سی و یک ساله»، «یکی دو هفته»، «هر کدام یک مروارید») or with the «ی» of «a»
    // («یک صدای کریستالی»)، a spoken «ه» («دو روزه تازه خریدین»: «دو روز است»)
    if (NUMBER_WORD.test(first)) {
        if (prev === "و" || prev === "یکی" || prev === "یکی‌دو" || NUMBER_WORD.test(prev) || /^[0-9۰-۹]+$/.test(prev)) return true;
        // «دو یا چند گونه»، «سه تا چهار روزه»: a number counting on after «یا/تا» (1.6.5)
        if (/^(یا|تا)$/.test(prev) && /^(یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|[0-9۰-۹]+)$/.test(beforePrev)) return true;
        if ((suf === "ی" || suf === "ای") && /[اوی]$/.test(last.slice(0, last.length - suf.length))) return true;
        // a spoken «ه» after a time word, not after a noun it describes: «تو این چند ساله»، «دو روزه تازه خریدین»
        // (but «سفر چند روزه»)
        if (spoken && /^(روزه|ساله|ماهه|ساعته)$/.test(tok) && (!prev || /^(که|این|اون|تو|از|هم|و|الان|همین|اما|ولی)$/.test(prev))) return true;
    }
    // «در زیر سطح قمر»، «در کنار دریا»: a place word after a preposition is the place, with an ezafe
    if (/^(زیر|روی|پشت|کنار|بالای|پایین|جلوی|میان|بین|درون|بیرون)$/.test(first) && /^(در|از|به|تا|با)$/.test(prev)) return true;
    // the ezafe reading (1.6.5; of the wrong yellow cards 1.6.4 left, the most were a noun with its ezafe):
    // an adjective with a pronoun («دل تنگت»، «جان عزیزم»)، a time word before what happened with a pronoun
    // («سال مرگش»، «روز تولدش»). (Not a reflexive after it: «کپی رایت خودم»، «من باب خود» are compounds.)
    if (/^(ش|ت|م|شان|تان|مان|اش|ام|ات)$/.test(suf)) {
        const base = last.slice(0, last.length - suf.length);
        if (/^(تنگ|عزیز|نازنین|مهربان|گرامی|قشنگ|زیبا)$/.test(base)) return true;
        if (/^(سال|روز|ماه|شب|تاریخ|هنگام|زمان|لحظه|لحظۀ)$/.test(first)) return true;
    }
    // «ای جان عزیزم!»: a call; «صدایی مثل چی»: a question word
    if (prev === "ای" || /^(چی|کی|کجا|چه)$/.test(last)) return true;
    if (prev === "هر" && first === "کدام") return true;
    // «بر پایه یک اصل»: «یک» counts the next word
    if (last === "یک" && next && !/^(و|یا|است|هست|هستند|بود|بودند|را|هم)$/.test(next)) return true;
    // the spoken «تو» (in) and «رو» (را، روی): «تو کار خودتو بکن»، «پنجره‌ها رو باز گذاشت»، «رو دست بیاد»
    if (first === "تو" || first === "رو") return true;
    // «یه کم آب»: «a little water»
    if (first === "کم" && /^(یه|یک|یکم)$/.test(prev)) return true;
    // «من بعد از عصب‌کشی»، «دل پر از گلایه»: a preposition's object follows
    if (next === "از" && /^(بعد|قبل|پیش|پس|پر|دور|بیرون|خارج|جدا)$/.test(last)) return true;
    // «سر خود را»: the reflexive
    if (last === "خود" && /^(را|رو)$/.test(next)) return true;
    // («سال‌های»: the plural after a ZWNJ is `more`)
    if (OTHER_WORD.has(tok) || (/^(سال|روز|ماه|قرن|دهه|هفته)$/.test(last.slice(0, last.length - suf.length)) && /^ها/.test(suf + more))) return true;
    if (first === "تمام" && /^ها/.test(suf + more)) return true;
    // the last word makes a word with the next one: «کتاب بین المللی»، «چراغ ترمز دستی»
    if (next.length >= 3 && !suf && (isKnown(last + next) || isKnown(last + ZWNJ + next))) return true;
    // «بازی کن…»: an imperative before the end of the sentence, not «بازیکن»
    if (tok === "کن" && /^\s*(?:$|[.!؟?…،,:؛\n]|و\s)/.test(after)) return true;
    return false;
}
/** Spaces between the parts, the special Unicode ones too (another rule makes those plain). */
const SPACE = "[ \\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000]";
// one report per run of words: a later word inside a reported compound starts nothing
let lastInput = "";
let lastIndex = -1;
let coveredTo = -1;

/**
 * A suffix stem that is never a word by itself, after a word with a space (1.21.0, a comparison with another checker:
 * «فرزند پروری»، «سهل گیرانه»، «نظر سنجی»، «تحقیر آمیز» got no card): the parts of a derived word are written with a
 * ZWNJ or joined (دستور خط، «ترکیب‌ها»؛ the farhang writes «زبان‌شناسی»، «انعطاف‌پذیری»، «نشان‌دهنده» so). Wikipedia has
 * these spaced thousands of times («نشان دهنده» 1,752). Not stems that are words or names too («گری»، «ستیز»، «نگار»، «ساز»).
 * Red, never made silently.
 */
const BOUND = "گیرانه|گرایانه|شناسانه|پروری|ناپذیری|ناپذیر|پذیری|پذیر|سنجی|شناسی|نگاری|پردازی|آمیزی|آمیز|انگیزی|انگیز|گذاری|گرایی|کنندگان|کنندگی|کننده|زدایی|نشینی|رسانی|نویسی|نویسان|مندان|مندی";
const BOUND_AFTER_NOT = new Set(["و", "یا", "به", "در", "از", "با", "بر", "تا", "که", "را", "رو", "یک", "یه", "این", "آن", "اون", "هر", "هم", "نه", "چه", "چند", "خیلی", "بسیار", "کم", "بی", "نا", "می", "نمی", "من", "تو", "او", "ما", "شما", "وی", "آنها", "آن‌ها", "ایشان"]);
/**
 * Suffix stems that are words too («دار»، «گران»، «دان»): yellow, and only where Wikipedia has the compound at least
 * 32 times («معنادار»، «تحلیلگران»، «موسیقیدان»; the lexicon keeps no ZWNJ).
 */
const BOUND_WORD = "دار|داری|داران|دان|دانان|گر|گران|گری|وار|واره|مدار|مداری";
const STANDALONE_AFTER = /^(?:\u200c?(?:تر|ترین)|\s*[.!؟?،,;؛:»)]|\s*$|[ \u00A0]+(?:است|نیست|هست|بود|نبود|شد|نشد|شده|باشد|نباشد|هستند|بودند|شدند|می|نمی|و|یا|ولی|اما|هم|نیز)(?![\u0600-\u06FF]))/;
const BOUND_WORD_RE = new RegExp(`${START}(${LETTER}${WORD_CHAR}*)[ \\u00A0]+(${BOUND_WORD})(?=${ZWNJ}|${END})`, "g");
const BOUND_RE = new RegExp(`${START}(${LETTER}${WORD_CHAR}*)[ \\u00A0]+(${BOUND})(?=${ZWNJ}|${END})`, "g");

export default createPatternRule(() => ({
    source: "فرهنگ املایی خطّ فارسی",
    checks: [
        {
            // a compound of the farhang said in speech, apart: «قهوه خونه» → «قهوه‌خونه» (1.22.0, a comparison with another
            // checker); the spoken part stays, the two go together as in «قهوه‌خانه»
            pattern: new RegExp(`${START}(${LETTER}${WORD_CHAR}*)(?=([ \\u00A0]+)(${LETTER}${WORD_CHAR}*)${END})`, "g"),
            check: (m) => {
                const [a, b] = [m[1], m[3]];
                const end = a.length + m[2].length + b.length;
                if (ENTRIES.has(`${a} ${b}`) || a.endsWith(ZWNJ) || b.includes(ZWNJ)) return null;
                const wa = writtenForm(a), wb = writtenForm(b);
                if (!wa && !wb) return null;
                // «خونه یکی از دوستان»، «ده پونزده تا»: a part that is a determiner or a number is never a compound's part here
                const FN = /^(?:یکی|یک|این|آن|همه|هر|چند|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده|سیزده|چهارده|پانزده|شانزده|بیست|سی|صد)$/;
                if (FN.test(wa ?? a) || FN.test(wb ?? b)) return null;
                const e = ENTRIES.get(`${wa ?? a} ${wb ?? b}`);
                if (!e || e.wiki) return null;
                const joined = !e.to.includes(ZWNJ);
                const to = joined ? a + b : a + ZWNJ + b;
                return {
                    message: `اگر «${a} ${b}» همان «${e.to}» است، در گفتار هم ${joined ? "پیوسته" : "با نیم‌فاصله"} نوشته می‌شود: «${to}»`,
                    replacement: to,
                    end,
                    fix: false,
                    source: `فرهنگ املایی، ص ${toPersianDigits(e.page)}`
                };
            }
        },
        {
            pattern: BOUND_WORD_RE,
            check: (m) => {
                const a = m[1];
                if (a.length < 2 || BOUND_AFTER_NOT.has(a) || NUMBER_WORD.test(a) || a.endsWith(ZWNJ) || !isKnown(a)) return null;
                if (ENTRIES.has(`${a} ${m[2]}`)) return null;
                if ((corpusBucket((a + m[2]).replace(/\u200c/g, "")) ?? -1) < 5) return null;
                const after = m.input.slice(m.index + m[0].length);
                if (LIGHT_VERB.test(after)) return null;
                // «این کار گران است»، «کار گران‌تر شد»: «گران/دار/…» stands alone as a predicate or ends the clause
                if (STANDALONE_AFTER.test(after)) return null;
                // «این کار گران تمام شد»: after «این/آن/…» the first word is the noun and the second its adjective or predicate
                if (/^(?:این|آن|همین|همان|اون|همون|چه|کدام|هر)$/.test(wordsBack(m.input, m.index, 1)[0] ?? "")) return null;
                const prev = wordsBack(m.input, m.index, 1)[0] ?? "";
                if (prev && (isKnown(prev + a) || isKnown(prev + ZWNJ + a) || ENTRIES.has(`${prev} ${a}`))) return null;
                const to = (a + ZWNJ + m[2]).replace(/(?<=[اآدذرزژو])\u200c(?=[^\u200c]*$)/, "");
                return {
                    message: `اگر «${a} ${m[2]}» یک واژه است، ${to.includes(ZWNJ) ? "با نیم‌فاصله" : "پیوسته"} نوشته می‌شود: «${to}»`,
                    replacement: to,
                    fix: false,
                    source: "دستور خط، «ترکیب‌ها» (پسوندها)؛ ویکی‌پدیای فارسی این ترکیب را دارد"
                };
            }
        },
        {
            pattern: BOUND_RE,
            check: (m) => {
                const a = m[1];
                if (a.length < 2 || BOUND_AFTER_NOT.has(a) || NUMBER_WORD.test(a) || a.endsWith(ZWNJ)) return null;
                if (!(isKnown(a) || isKnown(a.replace(/\u200c/g, "")))) return null;
                if (ENTRIES.has(`${a} ${m[2]}`)) return null;
                // «ثبت نام کننده»: the stem goes with a compound of two words before it («ثبت‌نام‌کننده»), not with «نام» alone
                const prev = wordsBack(m.input, m.index, 1)[0] ?? "";
                if (prev && (isKnown(prev + a) || isKnown(prev + ZWNJ + a) || ENTRIES.has(`${prev} ${a}`))) return null;
                const to = (a + ZWNJ + m[2]).replace(/(?<=[اآدذرزژو])\u200c(?=[^\u200c]*$)/, "");
                return {
                    message: `«${m[2]}» به‌تنهایی کلمه نیست و جزء همین ترکیب است: «${to}»`,
                    replacement: to,
                    fix: false,
                    source: "دستور خط، «ترکیب‌ها» (پسوندها و جزءهای وابسته)"
                };
            }
        },
        {
            pattern: new RegExp(`${START}((?:غیر${ZWNJ}?)?(${LANGS.join("|")})) زبان(ان)?${END}`, "g"),
            check: (m) => {
                if (!m[3]) {
                    const prev = wordsBack(m.input, m.index, 1)[0];
                    if (!PEOPLE.test(prev)) return null;
                }
                const page = LANG_PAGE[m[2]];
                return {
                    message: `«زبان» در این ترکیب صفت می‌سازد و با نیم‌فاصله نوشته می‌شود: «${m[1]}${ZWNJ}زبان${m[3] ?? ""}»`,
                    replacement: `${m[1]}${ZWNJ}زبان${m[3] ?? ""}`,
                    source: page
                        ? `فرهنگ املایی، ص ${toPersianDigits(page)}`
                        : `فرهنگ املایی، ص ${toPersianDigits(78)}، به قیاس «انگلیسی‌زبان»`
                };
            }
        },
        {
            pattern: new RegExp(`${START}(${LETTER}${WORD_CHAR}*)(?=((?:${SPACE}+${WORD}){1,${MAX_PARTS - 1}}))`, "g"),
            check: (m) => {
                if (m.input !== lastInput || m.index <= lastIndex) coveredTo = -1; // a new text
                lastInput = m.input;
                lastIndex = m.index;
                if (m.index < coveredTo) return null;
                const found = findCompound(m);
                if (!found) return null;
                const { len: end, e, suf, amb } = found;
                coveredTo = m.index + end;
                // «هر دو روی لحاف»: «both on», not «دوروی» (two-faced)
                const prevWord = wordsBack(m.input, m.index, 1)[0];
                if (prevWord === "هر" && /^(دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)$/.test(m[1])) return null;
                // «یک سر پستانک مانند دارند»: the last part goes with «مانند» («پستانک‌مانند»), not with the first
                // (1.6.4); but «قبایل سرخ پوست مانند هاپی» is «such as»
                if (!suf && /^\s+(?:مانند|مانندی|وار|واره)(?![\p{L}])\s*(?:$|[.،؛:!؟?)\n]|(?:دار|است|هست|بود|شد|کرد|ن?می)[\p{L}\u200c]*)/u.test(m.input.slice(m.index + end))) return null;
                // the ezafe mark is always «ۀ» (the farhang's «ۀ» is the same letter)
                const to = (e.to + suf).replace(/هٔ/g, "ۀ").replace(/(?<=[اآدذرزژو])\u200c/g, "");
                const how = e.to.includes(ZWNJ) ? "با نیم‌فاصله" : "پیوسته";
                const source = e.wiki
                    ? `ویکی‌پدیای فارسی: «${e.to}» ${toPersianDigits(e.wiki[0])} بار، «${e.spaced}» ${toPersianDigits(e.wiki[1])} بار (در فرهنگ املایی نیامده)`
                    : e.book
                    ? `دستور خط (ویراست جدید)؛ فرهنگ املایی، ص ${toPersianDigits(e.page)}، «${e.spaced.replace(/ /g, ZWNJ)}» دارد`
                    : `فرهنگ املایی، ص ${toPersianDigits(e.page)}`;
                // «گم شده است»، «گم شده بود»: a passive verb, not the adjective «گم‌شده»; «افکار گم شده‌ام» both (1.14.0)
                if (/ (?:شده|کرده|زده|گرفته|خورده|داده|گشته|گردیده|نموده)$/.test(e.spaced)) {
                    if (/^\s+(?:است|هست|نیست|بود|نبود|باشد|نباشد)[\p{L}]*(?![\p{L}\u200c])/u.test(m.input.slice(m.index + end))) return null;
                    if (/^\u200c?(?:ام|ای|ایم|اید|اند)$/.test(suf) || /^\u200c(?:ام|ای|ایم|اید|اند)(?![\p{L}\u200c])/u.test(m.input.slice(m.index + end))) {
                        return { message: `اگر «${m.input.slice(m.index, m.index + end).replace(/\s+/g, " ")}» صفت است، ${how} نوشته می‌شود: «${to}»؛ اگر فعل است، جدا`, replacement: to, fix: false, end, source };
                    }
                }
                if (amb) {
                    // «پشت سر زنش»، «به چشم چپش»: after a preposition a part of the body is its own word («پشت سر»), and the
                    // last part a noun with its pronoun («زن» + «ش»), not a part of «سرزنش» (1.24.0, the second long-text test)
                    const lastPart = e.spaced.split(" ").pop() ?? "";
                    if (/^(?:ش|م|ت|شان|مان|تان)$/.test(suf) && /^(?:سر|دست|پا|چشم|رو|پشت|دل|گوش|دهان|زبان) /.test(e.spaced) && NOUN.has(lastPart) && /^(?:پشت|خود|روی|بالای|کنار|پیش|نزد|با|از|به|بر|برای|دنبال|همراه|زیر|تا)$/.test(prevWord ?? "")) return null;
                    // (a pair with «و» is a noun before a light verb too: «پرس و جو کرد»; «به/با» + noun is an adverb before any verb: «به سرعت رفت»، «دو برابر شد»)
                    if (!e.spaced.includes(" و ") && !/^(?:به|با) |^\S+ برابر$/.test(e.spaced) && LIGHT_VERB.test(m.input.slice(m.index + end))) return null;
                    // «با توجه به احتمال خطر»، «نسبت به سرعت نور»: «به/با» is a preposition after a word that takes it
                    if (/^(?:به|با) /.test(e.spaced) && /^(?:توجه|نسبت|راجع|مربوط|بسته|منجر|اشاره|پاسخ|احترام|علاقه|علاقه‌مند|نیاز|اعتماد|بنا|رو|معطوف|متکی|وابسته|مشروط|منوط|محدود|منحصر|مخالفت|مقایسه|همراه|برخورد|مبارزه|مقابله|آشنا|موافق|مخالف|همراهی|تبدیل|مرتبط|حکم|متعلق|شبیه|نزدیک|مایل|ملزم|مجبور|موظف)$/.test(prevWord ?? "")) return null;
                    // «با ارزش یکسان»، «با اهمیت زیاد»: «با» + a noun with its own adjective, not the adjective «باارزش»
                    if (/^با /.test(e.spaced) && /^\s+(?:یکسان|برابر|مساوی|همسان|مشابه|متفاوت|زیاد|زیادی|کم|کمی|اندک|بالا|بالایی|پایین|فراوان|بسیار|خاص|ویژه|کامل|تمام|بیشتر|کمتر|بیش|کمتری|بیشتری|فوق‌العاده|نسبی)(?![\p{L}\u200c])/u.test(m.input.slice(m.index + end))) return null;
                    // «با خبر خوش»، «با نفوذ در دربار»، «با تجربه به این نتیجه»، «با سابقه‌ی چند هزار ساله»: «با» + a noun that goes
                    // on with an ezafe, a plural or a preposition of its own is the preposition; the adjective «باخبر» stands
                    // before a verb, «را/که»، a stop, or «و» + another adjective («با شکوه و مجلل»، not «با هنر و ادبیات»)
                    if (/^با /.test(e.spaced) && e.spaced !== "با وجود") {
                        if (suf && !/^\u200c?(?:تر|ترین)$/.test(suf)) return null;
                        const after = m.input.slice(m.index + end);
                        if (/^(?:\u200c(?!تر)|[\u0654ۀ])/u.test(after)) return null;
                        const and = after.match(/^[ \u00A0\n]+و[ \u00A0]+([\p{L}\u200c]+)/u);
                        if (and) { if (!ADJECTIVE.has(and[1]) || NOUN.has(and[1])) return null; }
                        else if (!/^(?:\s*$|\s*[.!?؟،؛:»)\-–]|\u200c|[ \u00A0\n]+(?:یا|است|بود|شد|هست|نیست|نبود|باشد|باشند|بودن|شدن|هستند|بودند|را|که|تر|ترین|ن?می[\u200c ]))/u.test(after)) return null;
                    }
                    // «به احتمال وقوع زلزله»، «به زور بازوی خود»: «به» + a noun of an ezafe chain; the adverb stands before a
                    // verb, a stop, «و/که/را»، or a word of degree («به احتمال زیاد»)
                    if (e.spaced === "به احتمال" || e.spaced === "به زور") {
                        const after = m.input.slice(m.index + end);
                        const next = after.match(/^[ \u00A0\n]+([\p{L}\u200c]+)/u)?.[1];
                        if (/^[\u200c\u0654ۀ]/u.test(after)) return null;
                        if (next && !/^(?:زیاد|زیادی|قوی|فراوان|خیلی|بسیار|قریب|و|که|را)$/.test(next) && !/^ن?می[\u200c ]?/.test(next) && !verbForm(next)) return null;
                    }
                    // «جا به جایی»، «روز به روز»: a word said twice around «به»
                    if (/^به /.test(e.spaced) && prevWord && e.spaced.slice(3).startsWith(prevWord)) return null;
                    // «با وجودت»: «with you being here», the noun with a pronoun
                    if (e.spaced === "با وجود" && suf) return null;
                    // «به صورتش» is «to his face»
                    if (e.spaced === "به صورت" && suf && !/^\u200c?(?:ی|های|ها)$/.test(suf)) return null;
                    // «به خاطر آورد»، «به جای گذاشتند»، «به قرار گرفتن»: «به» + the noun of a compound verb, not the adverb
                    if (/^به (?:خاطر|جای|قرار)$/.test(e.spaced) && /^[ \u00A0]+(?:ن?(?:می[ \u200c]?)?|ب)?(?:آورد|آور|سپرد|سپار|داشت|دار|ماند|مان|گذاشت|گذار|گرفت|گیر|داد|ده|بیاور)/u.test(m.input.slice(m.index + end))) return null;
                    // «این دو برابر هم‌اند»: «برابر» is «equal» before «هم/با/یکدیگر»
                    if (/ برابر$/.test(e.spaced) && /^[ \u00A0]+(?:هم|با|یکدیگر|همدیگر|نیستند|هستند|نیست|نبود|است[ \u00A0]+با|بود[ \u00A0]+با)(?![\p{L}])/u.test(m.input.slice(m.index + end))) return null;
                    // two verbs joined by «و» at the end of a clause: «او رفت و برگشت.» (not the noun «رفت‌وبرگشت»)
                    if (e.spaced.includes(" و ") && e.spaced.split(" و ").every((p) => verbForm(p)) && /^(?:\s*$|\s*[.!?؟،؛:»)]|[ \u00A0]+(?:و|ولی|اما|تا|که)(?![\p{L}\u200c]))/u.test(m.input.slice(m.index + end))) return null;
                    // the last word goes on after a ZWNJ into a word of its own: «کتاب بین‌المللی» (1.6.4)
                    const rest = m.input.slice(m.index + end).match(/^\u200c[\p{L}\u200c]+/u)?.[0];
                    if (rest && isKnown(m.input.slice(m.index, m.index + end).split(/\s+/).pop()! + rest)) return null;
                    // the two-word reading, surely (1.6.1): the last word is the spoken «را» or a pronoun («دو رو»
                    // = «دو را»، «بدن ما»), or a number counts on («یک بار دو بار»)
                    const lastWord = m.input.slice(m.index, m.index + end).split(/\s+/).pop() ?? "";
                    if (TWO_WORDS_LAST.has(lastWord)) return null;
                    if (/^(یک|یه|دو|سه) /.test(e.spaced) && /^\s*(یک|دو|سه|چهار|پنج|[0-9۰-۹])/.test(m.input.slice(m.index + end))) return null;
                    const words = m.input.slice(m.index, m.index + end).split(/\s+/);
                    const after = m.input.slice(m.index + end);
                    const before = wordsBack(m.input, m.index, 2);
                    const prev = before[before.length - 1] ?? "";
                    const next = after.match(/^\s+([\p{L}\u200c]+)/u)?.[1] ?? "";
                    const spoken = spokenAt(registerSegments(m.input), m.index);
                    // «آقا جان‌خان»: a name (1.6.5)
                    if (rest === "\u200cخان") return null;
                    if (twoWords(words[0], words[words.length - 1], lastWord, suf, (rest ?? "").replace(/^\u200c/, ""), prev, next, after, spoken, before[before.length - 2] ?? "")) return null;
                    return {
                        message: `اگر «${m.input.slice(m.index, m.index + end).replace(/\s+/g, " ")}» یک واژه است، ${how} نوشته می‌شود: «${to}»`,
                        replacement: to,
                        fix: false,
                        end,
                        source
                    };
                }
                return { message: `این ترکیب یک کلمه است و ${how} نوشته می‌شود: «${e.to.replace(/هٔ/g, "ۀ")}»`, replacement: to, end, source };
            }
        }
    ]
}));
