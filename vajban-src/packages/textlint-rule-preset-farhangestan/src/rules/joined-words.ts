/*
 * کلمه‌هایی که به‌اشتباه پیوسته نوشته شده‌اند
 *
 * این قاعده چند بند کتاب را برای حالت «پیوسته‌نویسیِ نادرست» اجرا می‌کند.
 * همه یک شرط مشترک دارند: کلمه فقط وقتی اصلاح می‌شود که خودش واژۀ
 * شناخته‌شده‌ای نباشد (نه در واژه‌نامۀ Hazm، نه در فهرست پیوسته‌های کتاب) و
 * اجزایش شناخته‌شده باشند.
 *
 * ۱. ترکیب‌هایی که Hazm با نیم‌فاصله می‌شناسد: «پیشبینی» ← «پیش‌بینی».
 *    (ترکیب‌ها، بخش ب)
 * ۲. «ام، ای، است، ایم، اید، اند» و «ـَم، ـَت، ـَش، ـِمان، ـِتان، ـِشان» پس از
 *    «ه»ی غیرملفوظ و «ی»: «خستهام» ← «خسته‌ام»، «خانهمان» ← «خانه‌مان»،
 *    «خستهاست» ← «خسته است». (ص ۴۲–۴۶)
 * ۳. جزء اوّل مختوم به «ه»ی غیرملفوظ: «بهانهگیر» ← «بهانه‌گیر». (ترکیب‌ها، ب-۱۱)
 * ۴. «هم-» و پیشوندهای پیوندپذیر (برون، بوم، تک، درون، زیست، میان، نیم):
 *    «همکلاسی» ← «هم‌کلاسی»، «زیستفناوری» ← «زیست‌فناوری». (ص ۳۶–۴۰)
 * ۵. «هر» با کلمۀ بعد: «هرروز» ← «هر روز»، جز فهرست کتاب (هرکس، هرچند…). (ص ۳۵)
 * ۶. «به» در قیدها: «بسادگی» ← «به‌سادگی». (ص ۳۸)
 * ۸. (1.9.0) «که» چسبیده به کلمۀ قبل، با نیم‌فاصله یا بی‌فاصله: «می‌بینم‌که»، «بودکه» ← «می‌بینم که»، «بود که»
 *    (ص ۳۵: «که» تنها در «چنان‌که، چون‌که» و حروف ربط مرکّب می‌چسبد؛ «آنکه، اینکه، بلکه»؛ «همین‌که»، «درحالی‌که» ص ۸۱).
 *    پس از فعل، و پس از اسم با نیم‌فاصله قطعی؛ پس از کلمه‌های دیگر پرسش.
 * ۹. (1.9.0) نیم‌فاصله میان دو کلمۀ جدا: فعل کمکی پس از صفت مفعولی («رفته‌بود» ← «رفته بود»، ج-۲، ص ۶۷: «اختصاص
 *    داده بودیم»)، قطعی؛ و دو کلمۀ پرکاربرد که ترکیب شناخته‌شده‌ای نمی‌سازند («من‌هم»، «برویم‌ولی»)، پرسش.
 * ۷. «را» چسبیده به کلمۀ قبل: «کتابرا» ← «کتاب را». نام‌های خاصی مثل «لورا»،
 *    «نورا» و «کاپرا» هم به «را» ختم می‌شوند، پس یک مدل آماری کوچک
 *    (src/util/ezafe-model.ts، آموزش‌دیده روی ویکی‌پدیا) از روی کلمه‌های
 *    اطراف تصمیم می‌گیرد: از ۹۰٪ اطمینان اصلاح خودکار، از ۵۰٪ پیشنهاد. (ص ۳۵)
 */
import { otherReading, homographMessage } from "../util/homograph";
import { createPatternRule, PatternResult } from "../util/pattern-rule";
import { START, END, LETTER, LETTER_RANGE, ZWNJ, isNonJoining, toPersianDigits } from "../util/persian";
import { isKnown, isDictionaryWord, endsWithSilentHe, BOOK_JOINED } from "../util/words";
import { verbForm } from "./mi-prefix";
import hazmCompounds from "../dict/hazm-compounds.json";
import hazmBi from "../dict/hazm-bi.json";
import commonNouns from "../dict/hazm-common-nouns.json";
import hazmAdjectives from "../dict/hazm-adjectives.json";
import { isPresentStem } from "./mi-prefix";
import { raCandidates, RaCandidate } from "../util/ezafe-model";
import { gozarCorrection } from "./gozar";
import { isFiniteVerb } from "../util/ezafe-model";
import { isParticiple } from "./mi-prefix";
import { corpusBucket, judgedRight } from "../util/speller";
import { LIGHT_VERB_FORMS } from "./compound-verbs";
import { keJoinedHere } from "./word-spacing";

const RA_FIX = 0.9;
const RA_SUGGEST = 0.5;
let raText = "";
let raCache = new Map<number, RaCandidate>();
function raAt(text: string, start: number): RaCandidate | undefined {
    if (text !== raText) {
        raText = text;
        raCache = new Map(raCandidates(text).map((c) => [c.start, c]));
    }
    return raCache.get(start);
}

const COMMON_NOUNS = new Set<string>(commonNouns.words);
const ADJECTIVES = new Set<string>(hazmAdjectives.adjectives);
/** A word common enough to be a compound part, not a rare homograph («یکه»، «ستد»). */
function solidPart(w: string): boolean {
    return COMMON_NOUNS.has(w) || ADJECTIVES.has(w) || isPresentStem(w) || (w.endsWith("ی") && (COMMON_NOUNS.has(w.slice(0, -1)) || ADJECTIVES.has(w.slice(0, -1))));
}

const COMPOUNDS: Record<string, string> = hazmCompounds.pairs;
const BI: Record<string, string> = hazmBi.pairs;
const BI_EXCEPTIONS = new Set(["بیجا", "بیچاره", "بیخود", "بیداد", "بیدل", "بیراه", "بیزار", "بیعار", "بیکار", "بینوا", "بیهوش"]);

/** The corrected form of a joined compound, if we know one («بیحوصله» → «بی‌حوصله»). */
function fixedCompound(word: string): string | null {
    if (BI_EXCEPTIONS.has(word)) return null;
    const fixed = COMPOUNDS[word] ?? BI[word] ?? null;
    // Hazm also lists names split into syllables («لی‌لی»): skip when no part has 3 letters
    if (fixed && fixed.split(ZWNJ).every((p) => p.length <= 2)) return null;
    return fixed;
}

const S_COMPOUND = "دستور خط، ترکیب‌ها، بخش ب، ص ۶۱–۶۷";
const S_COPULA = "دستور خط، «مجموعۀ ام…» ص ۴۲ و «ضمایر ملکی» ص ۴۴";
const S_SILENT_HE = "دستور خط، ترکیب‌ها، ب-۱۱، ص ۶۶";
const S_PREFIX = "دستور خط، «پیشوندها» ص ۳۶ و «هم» ص ۴۰";
const S_HAR = "دستور خط، «هر»، ص ۳۵";
const S_BE = "دستور خط، «به»، ص ۳۸";
const S_RA = "دستور خط، «را»، ص ۳۵";

/** Copula and possessive endings; the second list is what may follow a final «ی». */
const AFTER_HE = ["ایم", "اید", "اند", "مان", "تان", "شان", "ام", "ای", "اش", "ات"];
const AFTER_YEH = ["ایم", "اید", "اند", "ام", "ای", "اش", "ات"];

const PREFIXES = ["برون", "بوم", "تک", "درون", "زیست", "میان", "نیم", "هم"];

/** Present stems that build many compounds (ب-۲): «زبان‌شناس»، «ریاضی‌دان». */
export const PRODUCTIVE_STEMS = [
    "شناس", "نویس", "پرداز", "پرور", "گذار", "پذیر", "رسان", "فروش", "آموز", "پرست", "نگار", "نشین",
    "سنج", "گزین", "افزا", "شکن", "تراش", "دان", "خوان", "بین", "یاب"
];

/** Join two parts the way the book does: ZWNJ after a joining letter, nothing after a non-joining one. */
function join(a: string, b: string): string {
    return isNonJoining(a[a.length - 1]) ? a + b : a + ZWNJ + b;
}

/** Tokens other rules own: leave them alone here. */
function ownedElsewhere(word: string): boolean {
    return (
        /^(ن?می|بی)/.test(word) ||
        /(ها|های|هایی|هایم|هایت|هایش|هایمان|هایتان|هایشان)$/.test(word) ||
        /(تر|ترین)$/.test(word)
    );
}

/** Surnames written joined (1.6.0): «نیکخواه». */
const SURNAMES = new Set(["نیکخواه"]);
/** Words these heuristics misread: «همچین» (colloquial «such»), «تکنیک» (technique). */
const NOT_COMPOUNDS = new Set(["همچین", "همچی", "همچو", "همینطوری"]);

/** Second part a present stem (ب-۲). Runs before the known-word guard. */
function presentStemCompound(word: string): PatternResult | null {
    if (isDictionaryWord(word) || BOOK_JOINED.has(word) || SURNAMES.has(word)) return null;
    // plurals and nisba forms of known words: «شاهدان» (شاهد + ان)، «خاندانی» (خاندان + ی)
    if (word.endsWith("ان")) {
        const root = word.slice(0, -2);
        if (isKnown(root) && !PRODUCTIVE_STEMS.some((st) => root.endsWith(st))) return null;
    }
    if (word.endsWith("ی") && isDictionaryWord(word.slice(0, -1))) return null;
    // second part a present stem (ترکیب‌ها، ب-۲): «ریاضیدان» → «ریاضی‌دان»، «زبانشناسی» → «زبان‌شناسی».
    // Lexicalized joined forms («استاندار»، «خبرنگار») are in the dictionary and are kept;
    // Hazm also counts common misspellings («ریاضیدان») as words, so it is not consulted.
    for (const stem of PRODUCTIVE_STEMS) {
        const at = word.lastIndexOf(stem);
        if (at < 3) continue;
        const a = word.slice(0, at);
        const tail = word.slice(at + stem.length);
        if (!["", "ی", "ان", "انه", "ها", "های"].includes(tail) || !solidPart(a) || a === "است") continue;
        // «دان»، «خوان»، «بین» end many simple words: require a frequent noun before them
        if (["دان", "خوان", "بین", "یاب"].includes(stem) && !(COMMON_NOUNS.has(a) || (a.endsWith("ی") && COMMON_NOUNS.has(a.slice(0, -1))))) continue;
        // «قلمدانها»: the plural of a word the farhang writes joined («قلمدان») (1.14.0)
        if (tail && (isDictionaryWord(a + stem) || BOOK_JOINED.has(a + stem))) continue;
        const fixed = join(a, stem + tail);
        if (fixed === word) continue;
        return { message: `جزء دوم بن مضارع است و با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: "دستور خط، ترکیب‌ها، ب-۲، ص ۶۲" };
    }

    return null;
}

/** Pronoun endings, written and said: never the second part of a compound. */
const PRONOUN_ENDINGS = new Set(["م", "ت", "ش", "مان", "تان", "شان", "مون", "تون", "شون"]);

/**
 * «لبهام»، «دستهات»، «چشمهاش»: «لبه» + «ام», or, as said, «لب» + «ها» + «م» («لب‌هام»: my lips). When the
 * word before «ها» is one people say so (a closed list: in the blog study «چشم‌هام، دست‌هام، حرف‌هاش» are
 * as common as «حرفه‌اش، دسته‌اش، گوشه‌اش», «خان‌هام» never) both readings stand: a judgement (yellow) with both, the
 * plural first (1.6.1; red before).
 */
const SPOKEN_PLURAL_NOUNS = new Set(["لب", "دست", "چشم", "گوش", "حرف", "کار", "رگ", "پوست"]);
function spokenPlural(word: string): PatternResult | null {
    const m = word.match(/^(.{2,}?)ها(م|ت|ش)$/);
    if (!m || !SPOKEN_PLURAL_NOUNS.has(m[1])) return null;
    const plural = join(m[1], "ها" + m[2]);
    const stem = word.slice(0, -2);
    const fixed = stem + ZWNJ + "ا" + m[2];
    // the plural first: of these words it is what people write (the blog study: «لبهام خشک شده»)
    return {
        message: `اگر «${m[1]}» + «ها» + «${m[2]}» است: «${plural}»؛ اگر «${stem}» + «ا${m[2]}» است: «${fixed}»`,
        replacement: plural,
        alternatives: [fixed],
        fix: false,
        source: S_COPULA
    };
}

/** ۶. «به» + adverb in -ی: «بسادگی» → «به‌سادگی» */
function beAdverb(word: string): PatternResult | null {
    if (!word.startsWith("ب") || !word.endsWith("ی") || word.length < 5) return null;
    const rest = word.slice(1);
    // the base must be a known word too: «زودی» ← «زود», «سادگی» ← «ساده»
    const base = rest.endsWith("گی") ? rest.slice(0, -2) + "ه" : rest.slice(0, -1);
    // an adverb from an adjective («سادگی» ← «ساده»); «بزندگی»، «بحکمرانی» are «به» + noun
    if (!isKnown(rest) || !ADJECTIVES.has(base) || COMMON_NOUNS.has(rest) || verbForm(rest) || BOOK_JOINED.has(word)) return null;
    const fixed = "به" + ZWNJ + rest;
    return { message: `«به» در قید با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: S_BE };
}

/**
 * An ending run into a silent «ه» where the half-space was lost (1.27.0): «کردهاند»، «شدهاند»، «پنجرهای». The word lists
 * hold these (texts that lost their half-spaces), so this is asked before them. Only where no other reading stands: after a
 * participle «اند، اید» always, «ایم» but for «شکستهایم» and the like, «ام، ای» only if the word without «ه» is surely no noun («برداشتهای»، «سرودهای»،
 * «شکستهای»، «کردهای»، «(زد و) خوردهای»، «(دست) آوردهای» are also plurals: «برداشت‌های»، «کُردهای»); after another word if what is left without «ه» is no word at all («شبهای»، «مادهای»، «نوهای» have a plural).
 */
const ONLY_VERB = /^(?:ن?(?:شد|بود|گرفت|زد|گذاشت|انداخت|فروخت)|ن(?:رفت|گفت|خورد)|ن(?:یامد|یاورد|ینداخت|کرد|داد|دید|رسید|ساخت|خواست|داشت|یافت|نوشت)|(?!(?:خر|رس|د|باز?د|تول)ید$).{2,}ید|.{2,}اند)$/;
const BROKEN_HE = /^(.{2,}ه)(اند|ایم|اید|ام|ای|اش|است)$/;
/** «ایم» too, but for a noun («شکستهایم»، «بختهایم»، «سودهایم»: «شکست‌هایم»): these stems beside ONLY_VERB. */
const VERB_AIM = /^(?:کرد|آمد|رفت|گفت|ن?می.+)$/;
/** Words whose rest without «ه» is in a list but is no noun («ویژ»، «تاز»، «قهو»). */
const BARE_HE = new Set(["ویژه", "تازه", "قهوه"]);
function brokenHe(word: string): PatternResult | null {
    const m = word.match(BROKEN_HE);
    // «اژدهای»، «اژدهاست»: «اژدها»
    if (!m || isDictionaryWord(word) || BOOK_JOINED.has(word) || word.startsWith("اژدها")) return null;
    const [, stem, suffix] = m;
    const base = stem.slice(0, -1);
    const participle = stem.length >= 3 && /[تد]ه$/.test(stem) && isParticiple(stem);
    if (!(participle || isKnown(stem)) || !endsWithSilentHe(stem)) return null;
    const bare = BARE_HE.has(stem) || !isKnown(base) && (corpusBucket(base) ?? -1) < 0;
    if (!bare && !(participle && (/^(اید|اند)$/.test(suffix) || (suffix === "ایم" && (ONLY_VERB.test(base) || VERB_AIM.test(base))) || (/^(ام|ای)$/.test(suffix) && ONLY_VERB.test(base))))) return null;
    // «میکردهاند»: the half-space of «می» too
    const shown = participle ? stem.replace(/^(ن?می)(?=.{3})/, "$1" + ZWNJ) : stem;
    if (suffix === "است") return { message: "«است» با فاصلۀ کامل نوشته می‌شود", replacement: shown + " است", source: S_COPULA };
    const fixed = shown + ZWNJ + suffix;
    // «اسطورهای»: also «اسطوره‌های» with one «ه» left out: a question, both
    if (suffix === "ای" && !participle) {
        const plural = stem + ZWNJ + "های";
        return { message: `اگر «${stem}» + «ای» است: «${fixed}»؛ اگر جمع است: «${plural}»`, replacement: fixed, alternatives: [plural], fix: false, source: S_COPULA };
    }
    return { message: `«${suffix}» با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: S_COPULA };
}

function check(word: string): PatternResult | null {
    if (judgedRight(word)) return null;
    if (NOT_COMPOUNDS.has(word) || SURNAMES.has(word) || word.startsWith("تکن")) return null;
    // «بدیوار»، «بدنیای»: «به» joined, as old books print it («به دیوار»), not «بدی‌وار»، «بدنی‌ای» (1.14.0)
    if (word.startsWith("ب") && !word.startsWith("به") && word.length >= 5 && !isKnown(word) && (isKnown(word.slice(1)) || isKnown(word.slice(1).replace(/ی$/, "")))) return beAdverb(word);
    // «سپاسگذار» is «سپاسگزار», not «سپاس‌گذار»: the gozar rule's
    if (gozarCorrection(word)) return null;
    const broken = brokenHe(word);
    if (broken) return broken;
    const stemCompound = presentStemCompound(word);
    if (stemCompound) return stemCompound;
    if (isKnown(word)) return null;
    // plural in «-ان» of a known word: «متهمان» is not «مته» + «مان»
    if (word.endsWith("ان") && isKnown(word.slice(0, -2))) return null;

    // three parts joined, where the first two are a compound we can fix and
    // the third a copula/possessive ending: «بیحوصلهاند» → «بی‌حوصله‌اند».
    // Checked before ownedElsewhere(): the بی- rule only sees whole words.
    // (plurals are left to the «ها» rule: «رویدادهای» is not «رویداده» + «ای»)
    const plural = /ها(ی|یی|یم|یت|یش|یمان|یتان|یشان)?$/.test(word);
    for (const suffix of plural ? [] : AFTER_HE) {
        if (!word.endsWith(suffix)) continue;
        const stem = word.slice(0, -suffix.length);
        const fixedStem = isKnown(stem) ? null : fixedCompound(stem);
        if (fixedStem && (endsWithSilentHe(stem) || (stem.endsWith("ی") && AFTER_YEH.includes(suffix)))) {
            const fixed = fixedStem + ZWNJ + suffix;
            return { message: `ترکیب و «${suffix}» هر دو با نیم‌فاصله: «${fixed}»`, replacement: fixed, source: S_COPULA };
        }
    }

    if (ownedElsewhere(word)) return null;

    // ۱. compounds Hazm writes with ZWNJ
    const compound = fixedCompound(word) && COMPOUNDS[word] ? COMPOUNDS[word] : null;
    // «دستمالی»: also «دستمال» + «ی» (a handkerchief), not only «دست‌مالی» (1.14.0)
    if (compound && word.endsWith("ی") && isDictionaryWord(word.slice(0, -1))) {
        return { message: homographMessage(word, compound, { base: word.slice(0, -1), ending: "ی" }), replacement: compound, alternatives: [word], fix: false, source: S_COMPOUND };
    }
    if (compound) {
        const other = otherReading(word, compound);
        if (other) return { message: homographMessage(word, compound, other), replacement: compound, alternatives: [word], fix: false, source: S_COMPOUND };
        return { message: `ترکیب با نیم‌فاصله نوشته می‌شود: «${compound}»`, replacement: compound, source: S_COMPOUND };
    }

    // ۲. copula / possessive after silent ه or ی
    for (const suffix of AFTER_HE) {
        if (!word.endsWith(suffix)) continue;
        let stem = word.slice(0, -suffix.length);
        // three parts joined: «بیحوصلهاند» = «بیحوصله» (itself fixable) + «اند»
        const fixedStem = isKnown(stem) ? null : fixedCompound(stem);
        // «ایرانی» (nisba «ی» on a known word) counts as known: «ایرانیاند» → «ایرانی‌اند»
        // («-یات» is the Arabic plural: «هزلیات» is not «هزلی» + «ات»)
        const nisba = stem.endsWith("ی") && stem.length >= 5 && COMMON_NOUNS.has(stem.slice(0, -1)) && ["ام", "ای", "ایم", "اید", "اند"].includes(suffix);
        if (!isKnown(stem) && !fixedStem && !nisba) continue;
        if (fixedStem) stem = fixedStem;
        // «دریای» is «دریا» + ی (ezafe), not «دری» + «ای»
        if (suffix.startsWith("ا") && isKnown(stem + "ا")) continue;
        // «موجهات»، «وفیات»: Arabic plurals in «-ات», not «موجه» + «ات»
        if (suffix === "ات" && !COMMON_NOUNS.has(stem)) continue;
        // «نیاید»، «بیایید»: «نی/بی» + «آ» (come) and a verb ending, not «نی» (reed) + «اید» (1.15.0, the owner's screenshot)
        if (stem.endsWith("ی") && stem.length <= 2) continue;
        if (endsWithSilentHe(stem) || (stem.endsWith("ی") && AFTER_YEH.includes(suffix))) {
            const fixed = stem + ZWNJ + suffix;
            // «لبهام» is «لبه‌ام» or, said, «لب‌هام» (my lips): a common noun before «ها» + «م/ت/ش» (1.6.1)
            const plural = spokenPlural(word);
            if (plural) return plural;
            return { message: `«${suffix}» با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: S_COPULA };
        }
    }
    // «شهرهاست» is «شهرها» + «ست», not «شهره» + «است»
    if (word.endsWith("است") && !(word.endsWith("هاست") && isKnown(word.slice(0, -4)))) {
        const stem = word.slice(0, -3);
        if (isKnown(stem) && endsWithSilentHe(stem)) {
            return { message: "«است» با فاصلۀ کامل نوشته می‌شود", replacement: stem + " است", source: S_COPULA };
        }
    }

    // suffixes that always take ZWNJ (ترکیب‌ها، الف-۱، تبصرۀ ۴): «ترشیجات» → «ترشی‌جات»
    // (and «-وار»، «-سان» (تبصرۀ ۱ و ۲) and «-خانه»، «-نامه» (تبصرۀ ۵), whose lexicalized
    // joined forms («بزرگوار»، «یکسان»، «کتابخانه») are known words and never reach here)
    for (const suffix of ["جات", "آسا", "آگین", "باره", "فام", "وش", "وار", "سان", "خانه", "نامه"]) {
        if (!word.endsWith(suffix)) continue;
        const stem = word.slice(0, -suffix.length);
        // «جلوش»، «گلوش»: «جلو» + «ش», not «جل» + «-وش» (1.6.1)
        if (suffix === "وش" && isKnown(word.slice(0, -1))) continue;
        // «بهخانه»، «درخانه»: a preposition run into the noun «خانه» (the glued-words check), not a compound in «-خانه»
        // (1.19.0, the Fable audit: «به‌خانه» was offered red)
        if (STEM_NOT_COMPOUND.has(stem)) continue;
        if (stem.length >= 2 && isKnown(stem) && !isNonJoining(stem[stem.length - 1])) {
            const fixed = stem + ZWNJ + suffix;
            // «مرگوش» (a place) is not «مرگ» + «وش»: the rarer suffixes are only suggested
            const rare = suffix === "وش" || suffix === "فام";
            return { message: `«-${suffix}» با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, fix: rare ? false : undefined, source: "دستور خط، ترکیب‌ها، الف-۱، تبصرۀ ۴، ص ۵۹–۶۰" };
        }
    }

    // ۴. prefixes that take ZWNJ
    for (const prefix of PREFIXES) {
        if (!word.startsWith(prefix)) continue;
        const rest = word.slice(prefix.length);
        // «همتون»، «همشون» are «همه‌تون»، «همه‌شون» (said): a pronoun ending is no compound's second part (1.6.1)
        if (PRONOUN_ENDINGS.has(rest)) continue;
        // «همسره» = «همسر» + «ه» (است)، «همرام» = «همراه» + «م» said (1.6.1)
        if (/[همتش]$/.test(word) && (isKnown(word.slice(0, -1)) || isKnown(word.slice(0, -1) + "ه"))) continue;
        // «تکمیلی» is «تکمیل» + «ی», not «تک» + «میلی»; «بومیس» is a name
        if (word.endsWith("ی") && isKnown(word.slice(0, -1))) continue;
        // «هممین»: a letter typed twice («همین»), not «هم» + «مین» (1.14.0)
        if (prefix.endsWith(rest[0]) && isKnown(prefix + rest.slice(1))) continue;
        if (rest.length >= 3 && isKnown(rest) && (solidPart(rest) || isKnown(join(prefix, rest)))) {
            const fixed = join(prefix, rest);
            return { message: `«${prefix}» با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: S_PREFIX };
        }
    }

    // ۵. «هر» + word. The book's list of lexicalized forms is open («مانند»),
    // so this is a suggestion only.
    if (word.startsWith("هر")) {
        const rest = word.slice(2);
        if (rest.length >= 3 && isKnown(rest)) {
            return {
                message: `«هر» معمولاً با فاصلۀ کامل نوشته می‌شود: «هر ${rest}»`,
                replacement: "هر " + rest,
                kind: "suggestion",
                fix: false,
                source: S_HAR
            };
        }
    }

    const adverb = beAdverb(word);
    if (adverb) return adverb;

    // «-گر، -گری» after «ط، ظ» take ZWNJ (ترکیب‌ها، الف-۱، تبصرۀ ۳): «افراطگری» → «افراط‌گری»
    const gar = word.match(/^(.+[طظ])(گر|گری|گرا|گرایی)$/);
    if (gar && isKnown(gar[1])) {
        const fixed = gar[1] + ZWNJ + gar[2];
        return { message: `«-${gar[2]}» پس از «${gar[1].slice(-1)}» با نیم‌فاصله نوشته می‌شود: «${fixed}»`, replacement: fixed, source: "دستور خط، ترکیب‌ها، الف-۱، تبصرۀ ۳، ص ۵۹" };
    }

    // ۳. first part ending in a silent ه: «بهانهگیر» → «بهانه‌گیر».
    // Skipped when the word also splits another way into two known words
    // («غیرهشیار» = «غیر» + «هشیار», not «غیره» + «شیار»).
    const splits: Array<[string, string]> = [];
    for (let i = 2; i <= word.length - 2; i++) {
        const a = word.slice(0, i);
        const b = word.slice(i);
        if (isKnown(a) && isKnown(b)) splits.push([a, b]);
    }
    const heSplits = splits.filter(([a, b]) => a.length >= 3 && b.length >= 3 && endsWithSilentHe(a) && solidPart(b));
    // any other way to split the word into two known words makes it ambiguous
    const otherSplits = splits.filter(([a]) => !(a.length >= 3 && endsWithSilentHe(a)));
    if (heSplits.length > 0 && otherSplits.length === 0) {
        const [a, b] = heSplits[heSplits.length - 1];
        const fixed = a + ZWNJ + b;
        return { message: `پس از «ه»ی غیرملفوظ نیم‌فاصله لازم است: «${fixed}»`, replacement: fixed, source: S_SILENT_HE };
    }

    return null;
}

const S_KE = "دستور خط، «که»، ص ۳۵";
const S_AUX = "دستور خط، ترکیب‌ها، ج-۲، ص ۶۷–۶۸";
/**
 * What «که» joins (1.9.0): the book's «چنان‌که، چون‌که، آنکه، اینکه، بلکه» and compound conjunctions («همین‌که»، «درحالی‌که»،
 * «آن‌گاه‌که»، «زیراکه»، «آنجاکه»، ص ۸۱), and the conjunction-like «وقتی‌که، هنگامی‌که…» people join: never asked apart.
 * (Any word ending in «این، آن»: «ازآنکه»، «بااینکه»، «بی‌آنکه»، «مگراینکه».)
 */
const KE_JOINS = new Set([
    "همین", "همان", "چنان", "چون", "همچنان", "آنچنان", "چندان", "بل", "زیرا", "چرا", "آنجا", "اینجا", "کجا", "حالی", "صورتی",
    "گاه", "آنگاه", "هنگامی", "وقتی", "زمانی", "موقعی", "طوری", "نحوی", "جایی", "آنجایی", "اینجایی", "حال", "حالا", "تا", "مگر", "اگر", "ولو", "چند", "آنچه"
]);
const keJoins = (x: string) => KE_JOINS.has(x.split(ZWNJ).pop()!) || KE_JOINS.has(x.replace(/\u200c/g, "")) || /(?:این|آن)$/.test(x);
/** A verb, the copula too («نیست»، «بود»، «می‌کرد»، «نداشتی»), not a noun as well. */
function verbLike(x: string): boolean {
    if (/^(?:ا|نی|ه)ست(?:م|ی|یم|ید|ند)?$/.test(x)) return true;
    if (isFiniteVerb(x)) return true;
    return !!verbForm(x) && !COMMON_NOUNS.has(x) && !ADJECTIVES.has(x);
}
/** A noun, or a noun with the «ی» of «آبی که، خورشی که». */
const nounLike = (x: string) =>
    !PRONOUNS.has(x) && (COMMON_NOUNS.has(x) || (x.endsWith("ی") && x.length >= 3 && (COMMON_NOUNS.has(x.slice(0, -1)) || ADJECTIVES.has(x.slice(0, -1)) || isKnown(x.slice(0, -1)))));
/** «که» glued to `x` (a whole word): a card, or null. `joined`: without a ZWNJ («بودکه»). */
function keCard(word: string, joined: boolean): { sure: boolean } | null {
    const x = word.replace(/[يى]/g, "ی").replace(/ك/g, "ک");
    if (x.length < 2 || keJoins(x) || JOINING_FIRST.has(x) || isKnown(x + "که") || isKnown(x + ZWNJ + "که")) return null;
    // «نازکه»، «کودکه»، «مملوکه»: a word in «ک» + «ه», not a word + «که»; «کاکه»، «میاکه»: short words and names
    if (joined && (isKnown(x + "ک") || x.replace(/\u200c/g, "").length < 3)) return null;
    if (verbLike(x) && (x.length >= 4 || !!verbForm(x) || /ست$/.test(x))) return { sure: true };
    if (!joined && nounLike(x)) return { sure: true };
    const b = corpusBucket(x);
    if ((b === null || b < 7) && !isKnown(x)) return null;
    return { sure: false };
}
/** Auxiliaries after a past participle (ج-۲: «داده بودیم»): «رفته‌بود»، «داشته‌باشی». */
const AUX = /^(?:بود(?:م|ی|یم|ید|ند|ه)?|باش(?:م|ی|د|یم|ید|ند))$/;
/** Prepositions, conjunctions and determiners: never the first part of a compound in «-خانه، -نامه، -وار…». */
const STEM_NOT_COMPOUND = new Set(["به", "با", "از", "در", "بر", "تا", "که", "یا", "این", "آن", "هر", "هم", "تو", "توی", "روی", "زیر"]);
/** Never a second word on its own: endings and suffixes («کتاب‌ها»، «رفته‌ام»، «خانه‌اش»). */
const ENDINGS = new Set([
    "ها", "های", "هایی", "هایم", "هایت", "هایش", "هایمان", "هایتان", "هایشان", "ام", "ای", "ات", "اش", "ایم", "اید", "اند", "است",
    "مان", "تان", "شان", "ی", "یی", "تر", "ترین", "گر", "گری", "گرا", "گرایی", "وار", "وش", "سان", "خانه", "نامه", "جات", "آسا",
    "گاه", "ستان", "زار", "کده", "دان", "مند", "ناک", "گین", "انه", "یت", "ست", "هاست", "اید", "ایم", "ایی", "ئی", "زاد", "آلود", "آمیز", "پذیر", "پذیری", "نشین", "نشینی", "نشینان", "نشینی‌ها"
]);
/** First words that join the next with a ZWNJ (prefixes, prepositions, «این/آن» in compound conjunctions). */
const JOINING_FIRST = new Set([
    "می", "نمی", "همی", "بی", "نا", "هم", "به", "از", "با", "در", "بر", "باز", "فرا", "فرو", "ور", "وا", "پیش", "پس", "غیر", "ضد",
    "نیم", "تک", "خود", "این", "آن", "همین", "همان", "هر", "چند", "یک", "دو", "سه", "نیمه", "فوق", "شبه", "پر", "کم", "خوش", "بد",
    "ابر", "فرو", "زیر", "روی", "سر", "پا", "دست", "دل", "جان", "نو", "تمام", "نیمه"
]);
/** The word before a ZWNJ: its last part, with a prefix before it («می‌گویم»), or all of it when that is a word («صرفه‌جویی»). */
function leftWord(parts: string[]): string {
    const whole = parts.join(ZWNJ);
    if (parts.length > 1 && (isKnown(whole) || (corpusBucket(whole) ?? -1) >= 7)) return whole;
    let k = parts.length - 1;
    while (k > 0 && (JOINING_FIRST.has(parts[k - 1]) || ENDINGS.has(parts[k]))) k--;
    return parts.slice(k).join(ZWNJ);
}
/** Two words that make a compound someone listed or writes. */
function knownPair(a: string, b: string): boolean {
    const joined = a.replace(/\u200c/g, "") + b;
    return isKnown(a + ZWNJ + b) || isKnown(joined) || isDictionaryWord(a + ZWNJ + b) || !!COMPOUNDS[joined] || (corpusBucket(a + b) ?? 0) >= 5;
}
const freq = (w: string) => corpusBucket(w) ?? -1;

const WORD_LETTER = new RegExp(`[${LETTER_RANGE}${ZWNJ}]`);
/** A ZWNJ between two words (1.9.0, ۸ and ۹ above). */
function zwnjBetween(m: RegExpExecArray): PatternResult | null {
    const t = m.input;
    const i = m.index;
    // (a word of at most 40 letters each side: a longer run is no two words, and is walked once, not once per ZWNJ)
    let a = i;
    while (a > 0 && i - a <= 40 && WORD_LETTER.test(t[a - 1])) a--;
    let e = i + 1;
    while (e < t.length && e - i <= 40 && WORD_LETTER.test(t[e])) e++;
    if (i - a > 40 || e - i > 40) return null;
    // a word in Latin letters or digits around: not a Persian word
    if (/[\p{L}\p{N}]/u.test(t[a - 1] ?? "") || /[\p{L}\p{N}]/u.test(t[e] ?? "")) return null;
    const before = t.slice(a, i).split(ZWNJ);
    const after = t.slice(i + 1, e).split(ZWNJ);
    const b = after[0];
    const last = before[before.length - 1];
    if (!last || !b || isNonJoining(last[last.length - 1])) return null;
    const left = leftWord(before);
    const space = { start: -left.length, end: 1 + b.length, fixStart: 0, fixEnd: 1, replacement: " " };
    const shown = `${left} ${b}`;
    // ۸. «که»: the last part
    if (b === "که" && after.length === 1) {
        const card = keCard(left, false);
        if (!card) return null;
        return { message: `«که» با فاصلۀ کامل از کلمۀ پیش از خود نوشته می‌شود: «${shown}»`, ...space, fix: card.sure ? undefined : false, source: S_KE };
    }
    // ۹. an auxiliary after a past participle
    if (AUX.test(b) && after.length === 1 && endsInParticiple(last) && !isKnown(left + ZWNJ + b)) {
        return { message: `فعل کمکی «${b}» با فاصلۀ کامل از صفت مفعولی نوشته می‌شود: «${shown}»`, ...space, source: S_AUX };
    }
    // ۹. two words of their own: a verb and a word, a word and a verb, a word and «هم، ولی، کمی، را…»
    if (b.length < 2 || ENDINGS.has(b) || /^تر/.test(b) || JOINING_FIRST.has(left) || JOINING_FIRST.has(last) || /^(?:بر|در|باز|فرا|فرو|ور|وا)ن?می$/.test(last)) return null;
    if (corpusBucket(b) === null) return null;
    // the second word a verb: «کی‌بود»، «خیال‌کن»، «صرفه‌جویی‌کنیم»، «کار‌می‌کنم» («می‌کنم» whole)
    const verb = /^ن?می$/.test(b) && after.length > 1 ? b + ZWNJ + after[1] : b;
    const rightVerb = (verb !== b || after.length === 1) && !isParticiple(verb) && !stemYe(verb) && (isFiniteVerb(verb) || /^(?:ا|نی|ه)ست(?:م|ی|یم|ید|ند)?$|^(?:کن|شو)(?:م|ی|د|یم|ید|ند)?$/.test(verb));
    // («زیستی»: «you lived» or «biological»; a verb in «ی» only with «می، ن، ب» before it)
    // (and not a bare past stem, also a noun: «رفت‌آمد»، «پایان‌نوشت»; «بود، شد» are verbs only)
    const pastStem = (w: string) => isParticiple(w + "ه") && !/^(?:بود|شد)$/.test(w);
    const leftVerb = isFiniteVerb(left) && !isParticiple(left) && !pastStem(left) && (!left.endsWith("ی") || /^(?:ن?می\u200c?|ن|ب)/.test(left));
    // «کی» after a verb or an infinitive only («کی‌کاووس»، «کاووس‌کی» are names)
    const fn = SECOND_WORDS.has(b) && (b !== "کی" || leftVerb || /(?:دن|تن)$/.test(left));
    // a bare past stem or «کن» makes nouns too: «پایان‌نوشت»، «درست‌کن»، «پاک‌کن»
    if (rightVerb && (pastStem(verb) || (isPresentStem(verb) && verb !== "کن") || (verb === "کن" && ADJECTIVES.has(left)))) return null;
    if (!rightVerb && !leftVerb && !fn) return null;
    // a light verb after one word: compound-verbs' («صحبت‌کرد»)
    if (rightVerb && before.length === 1 && LIGHT_VERB_FORMS.has(verb)) return null;
    // short words around a ZWNJ are mostly letters of a name spelled out («جی‌کی»، «ان‌آی»), not words
    if (left.length < 3 && !PRONOUNS.has(left)) return null;
    if (freq(left) < 7 || freq(verb) < 7 || knownPair(left, b) || knownPair(last, b) || knownPair(left, verb)) return null;
    const end = { end: 1 + verb.length };
    const shownV = `${left} ${verb}`;
    // «را» always apart (ص ۳۵): certain
    if (b === "را") return { message: `«را» با فاصلۀ کامل نوشته می‌شود: «${shown}»`, ...space, source: S_RA };
    return { message: `دو کلمۀ جدا با فاصله نوشته می‌شوند، نه نیم‌فاصله: «${shownV}»`, ...space, ...end, fix: false, source: S_COMPOUND };
}
const PRONOUNS = new Set(["من", "تو", "او", "ما", "وی", "کی", "چه"]);
/** A present stem + «ی» («سازی»، «نمای»): a noun-maker as often as the verb «you make». */
const stemYe = (w: string) => /ی$/.test(w) && (isPresentStem(w.slice(0, -1)) || !!verbForm(w.slice(0, -1)) || (w.endsWith("ای") && isPresentStem(w.slice(0, -2) + "ا")));
/** «درآمده»، «قرارگرفته»: a past participle at the end of a word. */
function endsInParticiple(w: string): boolean {
    if (isParticiple(w)) return true;
    for (let k = 2; k <= w.length - 3; k++) if (isParticiple(w.slice(k)) && isKnown(w.slice(0, k))) return true;
    return false;
}
const SECOND_WORDS = new Set(["هم", "ولی", "اما", "کمی", "کی", "را", "یا", "این", "آن"]);

export default createPatternRule(() => ({
    source: S_COMPOUND,
    checks: [
        {
            // the word may continue after a ZWNJ («پیشبینی‌ها»)
            pattern: new RegExp(`${START}${LETTER}{4,}(?=${ZWNJ}|${END})`, "g"),
            check: (m) => check(m[0])
        },
        {
            // ۸ and ۹ (1.9.0): a ZWNJ between two words
            pattern: new RegExp(`(?<=${LETTER})${ZWNJ}(?=${LETTER})`, "g"),
            check: zwnjBetween
        },
        {
            // ۸ (1.9.0): «که» joined to a word that ends in a letter that does not join («بودکه»، «می‌کردکه»)
            pattern: new RegExp(`${START}(${LETTER}[${LETTER_RANGE}${ZWNJ}]*[اآدذرزژو])که${END}`, "g"),
            check: (m) => {
                const x = m[1];
                if (isKnown(m[0]) || isKnown(m[0].replace(/\u200c/g, "")) || keJoinedHere(m[0], x)) return null;
                const card = keCard(x, true);
                if (!card) return null;
                return { message: `«که» با فاصلۀ کامل از کلمۀ پیش از خود نوشته می‌شود: «${x} که»`, replacement: `${x} که`, fix: card.sure ? undefined : false, source: S_KE };
            }
        },
        {
            // ۷. plural + «را» joined: «کتاب‌هارا»، «کتابهارا» → «کتاب‌ها را»
            pattern: new RegExp(`${START}([${LETTER_RANGE}${ZWNJ}]+?)${ZWNJ}?هارا${END}`, "g"),
            check: (m) => {
                const root = m[1];
                if (root.length < 2 || !isKnown(root.replace(/\u200c/g, ""))) return null;
                const fixed = join(root, "ها") + " را";
                // «گندهارا»، «ویهارا» are names: fix only after a frequent word
                const plain = root.replace(/\u200c/g, "");
                const sure = COMMON_NOUNS.has(plain) || ADJECTIVES.has(plain);
                return { message: `«را» با فاصلۀ کامل نوشته می‌شود: «${fixed}»`, replacement: fixed, fix: sure ? undefined : false, source: S_RA };
            }
        },
        {
            // ۷. «را» joined: «کتابرا» → «کتاب را» (the model tells names like «لورا» apart)
            pattern: new RegExp(`${START}(${LETTER}{2,})را${END}`, "g"),
            check: (m) => {
                const c = raAt(m.input, m.index);
                if (!c || c.p < RA_SUGGEST) return null;
                // «دخترا»، «فکرا»: a spoken plural («دختر» + «ا»), not «دخت» + «را» (1.6.1)
                if (COMMON_NOUNS.has(m[0].slice(0, -1)) || ADJECTIVES.has(m[0].slice(0, -1))) return null;
                const fixed = m[1] + " را";
                return {
                    message: `«را» با فاصلۀ کامل نوشته می‌شود: «${fixed}» (احتمال ${toPersianDigits(Math.round(c.p * 100))}٪)`,
                    replacement: fixed,
                    // a rare first part may be a place or a name («نوشرا»): suggest only
                    fix: c.p >= RA_FIX && COMMON_NOUNS.has(m[1]) ? undefined : false,
                    source: S_RA
                };
            }
        }
    ]
}));
