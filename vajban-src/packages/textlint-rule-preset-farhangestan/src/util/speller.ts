/**
 * Spelling (typo) checker. Mirrors scripts/spelling/speller.py (the quality bar of 1.5.0,
 * below, is here only).
 *
 * A word is accepted if its letters (ZWNJ ignored: spacing is other rules'
 * job) are in the lexicon (word forms seen at least 3 times in Persian
 * Wikipedia, plus Hazm, فرهنگ املایی and the book's lists), or are a known
 * word plus common affixes, or a verb form. Otherwise suggestions are looked
 * for: frequent words at edit distance 1 (2 for long words), sound-alike
 * letters (ت/ط، س/ص/ث…) preferred, or two words run together («درکانادا»).
 * Without a convincing suggestion the word is not reported: unknown names
 * are common, typos with an obvious correction are what is worth showing.
 */
import { isKnown, pronouncedHe } from "./words";
import { verbForm } from "../rules/mi-prefix";
import { gozarCorrection, gozarRight } from "../rules/gozar";
import lexiconData from "../dict/spelling-lexicon.json";
import hazmVerbs from "../dict/hazm-verbs.json";
import multiSpelling from "../dict/multi-spelling.json";
import hamza from "../dict/hamza.json";
import arabic from "../dict/arabic.json";
import names from "../dict/names.json";
import informal from "../dict/informal-words.json";
import bank from "../dict/colloquial-bank.json";
import hazmWords from "../dict/hazm-words.json";

const PAST_STEMS = new Set<string>(hazmVerbs.past);
const PRESENT_STEMS = new Set<string>(hazmVerbs.present);
/** Informal words common across many blogs and forums (1.6.0): accepted, never offered. */
const INFORMAL = new Set<string>((informal as { words: string }).words.split(" "));
/** The colloquial bank's words (mined from blogs and forums, 1.6.2), half-spaces left out (1.19.0: «میخواد» is «می‌خواد»). */
const BANK = new Set<string>(Object.keys((bank as { words: Record<string, string[]> }).words).map((w) => w.replace(/\u200c/g, "")));
/** Forms the word lists already correct («اطاق»، «رییس»): the lexicon rule reports them. */
const LISTED = new Set<string>([multiSpelling, hamza, arabic].flatMap((d) => (d.entries as Array<{ from: string[] }>).flatMap((e) => e.from)));

const ZWNJ = "‌";
const ALPHABET = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیآئؤءأ";
const SOUND_ALIKE = ["تط", "سصث", "زذضظ", "هح", "قغ", "اآع", "ئی", "ءئأؤ"];
const PREFIXES = [
    "نمی", "می", "بی", "نا", "ب", "ن",
    // prefixes the book writes joined or with ZWNJ («غیرمساوی»، «بازآفرینی»، «پیش‌بینی»)
    "غیر", "ضد", "سوء", "هم", "پیش", "پس", "بر", "در", "باز", "فرا", "فرو", "وا", "ور", "نیم", "تک", "میان", "درون", "برون"
];
const SUFFIXES = [
    "هایشان", "هایتان", "هایمان", "هایش", "هایت", "هایم", "هایی", "های", "ها", "ان", "ات", "ین",
    "ترین", "تر", "ی", "ای", "یی", "م", "ت", "ش", "مان", "تان", "شان", "ام", "اش", "یم", "ید", "ند", "د", "ه",
    "اند", "ایم", "اید", "است", "ست", "گی", "گان"
].sort((a, b) => b.length - a.length);
const FUNCTION_WORDS = new Set(["و", "در", "از", "به", "با", "که", "را", "این", "آن", "تا", "بر", "هم", "یا", "هر"]);
/** Buckets are floor(log2(count)): 9 ≈ 500 occurrences, 10 ≈ 1000. */
const SUGGEST_BUCKET = 9;
/** A letter left out or a homophone swapped: a word from ≈ 128 occurrences (1.6.4). */
const SURE_EDIT_BUCKET = 7;
const SPLIT_BUCKET = 10;
/** A neighbouring key or a look-alike letter in a written sentence: a word from ≈ 2,000 occurrences (1.6.5). */
const WRITTEN_NEAR_BUCKET = 11;

let LEX: Map<string, number> | null = null;
/**
 * Names, loanwords and spoken forms the corpora know but the Wikipedia lexicon does not (1.6.4,
 * scripts/spelling/build-accept.cjs): words of at least ten blog and forum sites, of two Wikipedia
 * articles, or of a Wikipedia title. Accepted by the checker only (never offered, never a reason
 * for another rule): checked after the run-together words («فکرکنم» stays «فکر کنم»).
 */
let ACCEPT = new Set<string>();
/**
 * Words of Wikipedia that blogs and forums hardly use (at least 50 times in Wikipedia, under one in seven
 * as often in blogs): mostly names («ژوکوف»، «کاستیا»، «موریسون»، «آپولون»). Never offered for a word one
 * letter away: «ژوکف»، «کستیا»، «مورسون»، «آپولن» are the same names spelled another way (1.6.4).
 */
let ENCYCLOPEDIC = new Set<string>();
/** First names: words that begin Wikipedia titles of two or three words («کارل»، «یوهان»، «کاترین»; 1.6.4). */
let NAME_FIRST = new Set<string>();
/** Wikipedia forms judged misspellings, with their corrections (1.17.0; scripts/spelling/apply-judged.cjs). */
let JUDGED = new Map<string, string>();
/** Is `w` a first name (the next word is then a name)? */
export function nameFirst(w: string): boolean {
    return NAME_FIRST.has(skeleton(normalize(w))) || NAMES.has(w);
}

/** Load the lexicon (the site loads it lazily; Node loads the bundled file). */
/** Lilak's words (1.15.0, scripts/spelling/add-lilak.cjs): words, and the corrections a word that exists nowhere may get. */
let LILAK = new Set<string>();
/**
 * Lilak counts in the spelling checks only (spellingCheck, nonwordFix, unaccounted): it has rare verb forms and pieces
 * («ابوا»، «لولید») that would change what the other rules (ZWJ, OCR) read as a word.
 */
/** Words judged right one by one (1.29.0; scripts/spelling/judged-pasban.tsv): no rule takes them apart («بکس» is no «به کس»). */
let RIGHT = new Set<string>();
let lilakOn = false;
function withLilak<T>(f: () => T): T {
    const was = lilakOn;
    lilakOn = true;
    try {
        return f();
    } finally {
        lilakOn = was;
    }
}
export function loadSpellingLexicon(data: { buckets: Record<string, string>; accept?: string; encyclopedic?: string; namefirst?: string; lilak?: string; judged?: string; right?: string }): void {
    const m = new Map<string, number>();
    for (const [b, words] of Object.entries(data.buckets)) {
        if (!words) continue;
        for (const w of words.split(" ")) m.set(w, Number(b));
    }
    LEX = m;
    RIGHT = new Set(data.right ? data.right.split(" ") : []);
    ACCEPT = new Set([...(data.accept ? data.accept.split(" ") : []), ...RIGHT]);
    // (a form the book's lists correct is no word, whatever Lilak has)
    LILAK = new Set(data.lilak ? data.lilak.split(" ").filter((w) => !LISTED.has(w)) : []);
    ENCYCLOPEDIC = new Set(data.encyclopedic ? data.encyclopedic.split(" ") : []);
    NAME_FIRST = new Set(data.namefirst ? data.namefirst.split(" ") : []);
    JUDGED = new Map(data.judged ? data.judged.split("|").map((x) => x.split("=") as [string, string]) : []);
}

/** A form judged a misspelling (1.17.0): its correction ("" when the judge gave none), or null. */
export function judgedFix(raw: string): string | null {
    if (!lex()) return null;
    const w = normalize(raw);
    return JUDGED.has(w) ? (JUDGED.get(w) ?? "") : null;
}

const RIGHT_ENDING = /\u200c?(?:های|هایی|ها|ی|م|ت|ش|مان|تان|شان)$/;
/** A word judged right (1.29.0), alone or with an ending: «بکس»، «بقالی‌ها»، «باتربیتی». */
export function judgedRight(raw: string): boolean {
    if (!lex()) return false;
    const w = normalize(raw);
    if (RIGHT.has(w)) return true;
    // (a short one only in the plural: «بکسی» is «به کسی» in old print)
    const stem = w.replace(RIGHT_ENDING, "");
    return RIGHT.has(stem) && (stem.length > 3 || /ها/.test(w.slice(stem.length)));
}

function lex(): Map<string, number> | null {
    if (!LEX && (lexiconData as { buckets?: Record<string, string> }).buckets) loadSpellingLexicon(lexiconData as { buckets: Record<string, string>; accept?: string; encyclopedic?: string; namefirst?: string; judged?: string; right?: string });
    return LEX;
}

/**
 * How common a form is in the corpus: floor(log2(count)), -1 if never seen; null while the
 * lexicon is not loaded (the page fetches it after it opens).
 */
export function corpusBucket(raw: string): number | null {
    const L = lex();
    if (!L || L.size === 0) return null;
    return L.get(skeleton(normalize(raw))) ?? -1;
}

/**
 * The longest a word gets a guess (1.6.18): no Persian word is near it (the longest in 95 million letters of blogs and
 * Wikipedia are some 25 letters, and everything longer is a stretch «سلاااام…» or words run together). The checker, the
 * spoken forms (util/colloquial.ts) and the spelling rule were quadratic in a word's length, or recursed once a letter.
 */
export const MAX_WORD = 40;

/**
 * In the lexicon or the word lists (1.6.18): such a word is never a typo, so the spelling rule asks nothing else about it
 * (checkWord returns null for it, whatever the sentence).
 */
export function inLexicon(raw: string, lilak = false): boolean {
    const L = lex();
    if (!L || L.size === 0) return false;
    const word = normalize(raw);
    const sk = skeleton(word);
    return L.has(sk) || (lilak && LILAK.has(sk)) || isKnown(word) || isKnown(sk);
}

export function spellingReady(): boolean {
    return lex() !== null && LEX!.size > 0;
}

const skeleton = (w: string) => w.replace(/‌/g, "");

/** Spelling ignores what other rules own: Arabic letters, ezafe marks, harakat, edge ZWNJs. */
function normalize(w: string): string {
    return w
        .replace(/ي|ى/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/ۀ/g, "ه")
        .replace(/هٔ/g, "ه")
        .replace(/[ً-ٰٟ]/g, "")
        .replace(/^‌+|‌+$/g, "");
}


/*
 * Persian given names (1.5.2: «مهردخت» was offered «مهرداد»): the lists in dict/names.json, and
 * names made of parts: «سید/محمد/امیر…» + a name, a name + «علی/سادات/دخت/بانو…», two names
 * («مهرانگیز» = «مهر» + «انگیز» is in the list; «ماه‌دخت»، «گل‌بانو»), and family names: a name or
 * a word + «پور/زاده/نیا/فر/راد/نژاد…» («رضاپور»، «کریمی‌نیا»، «حسین‌زاده»).
 */
const NAMES = new Set<string>((names as { names: string }).names.split(" "));
const NAME_PREFIXES = ["سید", "میرزا", "میر", "محمد", "امیر", "ملک", "شاه", "آقا", "حاجی", "حاج", "کربلایی", "مشهدی", "غلام", "ابو", "عبد", "بی‌بی"];
const NAME_SUFFIXES = ["السادات", "سادات", "بیگم", "بگم", "خانم", "خاتون", "دخت", "بانو", "ناز", "علی", "قلی", "الدین", "الدوله", "السلطنه", "الله", "اله", "رضا", "حسین", "بخش", "جان", "گل", "آقا", "خان"];
const FAMILY_SUFFIXES = ["زاده", "پور", "نیا", "فر", "راد", "نژاد", "وند", "لو", "کیا", "منش", "فرد", "زاد", "دوست", "مهر", "آبادی", "خانی", "یان"];
/** A name, or a word common enough to be one's part («مهر»، «گل»، «کریمی»). */
function namePart(w: string, L: Map<string, number>): boolean {
    return w.length >= 2 && (NAMES.has(w) || (L.get(w) ?? -1) >= 5 || isKnown(w));
}
function isName(w: string, L: Map<string, number>): boolean {
    if (NAMES.has(w)) return true;
    for (const p of NAME_PREFIXES) {
        const rest = w.slice(p.length);
        if (w.startsWith(p) && rest.length >= 3 && (NAMES.has(rest) || (L.get(rest) ?? -1) >= 8 || isName(rest, L))) return true;
    }
    for (const s of NAME_SUFFIXES) if (w.endsWith(s) && w.length - s.length >= 2 && (NAMES.has(w.slice(0, -s.length)) || (L.get(w.slice(0, -s.length)) ?? -1) >= 5)) return true;
    for (const s of FAMILY_SUFFIXES) if (w.endsWith(s) && w.length - s.length >= 2 && namePart(w.slice(0, -s.length), L)) return true;
    return false;
}

const NO_LEX = new Map<string, number>();
/**
 * The two-letter words and stems a piece the affixes leave may be (1.10.0): Hazm's two-letter words and verb stems that
 * Wikipedia has 16 times at least («دل»، «سر»، «سا» of «بساید»). Before, any two letters were a word, so junk was an
 * inflected form and never got a card: «ورفتند» = «ور» + «فت» + «ند»، «وبد» = «وب» + «د»، «سغید» = «سغ» + «ید».
 */
let SHORT: Set<string> | null = null;
function shortPiece(w: string, L: Map<string, number>): boolean {
    if (!SHORT) {
        const two = (a: string[]) => a.filter((x) => x.length === 2);
        SHORT = new Set([...two(hazmWords.words), ...two(hazmVerbs.present), ...two(hazmVerbs.past)].filter((x) => (L.get(x) ?? -1) >= 4));
    }
    return SHORT.has(w);
}
/**
 * After the prefix «ب» a verb (1.10.0): «بساید»، «بخورش»، «بنویس»; not any word («بسرسیم» was «ب» + «سرسیم», a name
 * Wikipedia has a few times). «ب» run into a noun is «به» (the joined-words rules), not an inflected form.
 */
function verbAfterB(w: string): boolean {
    const verb = (x: string) => verbForm(x) !== null || PRESENT_STEMS.has(x);
    return verb(w) || ["شان", "تان", "مان", "ش", "ت", "م"].some((s) => w.endsWith(s) && w.length - s.length >= 2 && verb(w.slice(0, -s.length)));
}
/**
 * `piece`: `w` is what the affixes left of a word, not the word itself. `loose`: the rule before 1.10.0 (any two letters a
 * word, «ب» before any word, «د» after any word), kept to tell a doubtful word (below, checkWord).
 */
/** The least bucket a piece needs to count (0: in the lexicon at all); nonwordFix asks for a piece seen ≈ 32 times. */
let pieceMin = 0;
/** unaccounted (1.17.0): a piece of a word is no Lilak word («ارکا» + «تر»: Lilak has odd pieces). */
let strictPieces = false;
/** weakNearFrequent (1.19.1): no «ه» after a pronoun ending, which only speech has («نمو» + «ت» + «ه» is no written word). */
let writtenOnly = false;
const PRONOUN_ENDINGS = new Set(["م", "ت", "ش", "مان", "تان", "شان", "ام", "ات", "اش"]);
function acceptedSkeleton(w: string, depth: number, piece = false, loose = false, outer = ""): boolean {
    const L = lex() ?? NO_LEX; // the page fetches the lexicon after it opens
    // unaccounted (1.18.0): two letters left by the affixes count only when they are a word and only one affix was taken
    // («همم» + «ی» ← «هم» + «م» + «ی» is no «هممی»)
    if (w.length <= 2 && piece && strictPieces) return depth > 0 && shortPiece(w, L);
    if (w.length <= 2) return loose || !piece || L.size === 0 || shortPiece(w, L);
    if ((pieceMin ? (L.get(w) ?? -1) >= pieceMin : L.has(w)) || (lilakOn && !(piece && strictPieces) && LILAK.has(w)) || isKnown(w) || verbForm(w) || LISTED.has(w) || isName(w, L)) return true;
    // infinitives: «انجامیدن» ← «انجامید»
    if (w.endsWith("ن") && PAST_STEMS.has(w.slice(0, -1))) return true;
    if (depth === 0) return false;
    for (const p of PREFIXES) {
        if (!w.startsWith(p) || w.length - p.length < 2) continue;
        const rest = w.slice(p.length);
        // unaccounted (1.18.0, the owner: «هممی» got no card): a prefix and two letters («هم» + «می»، «بی» + «کا») is no
        // word the lists missed; the real ones («همسر»، «همدم»، «بیکس») are in the lexicon
        if (strictPieces && rest.length <= 2) continue;
        // (weakNearFrequent: «ن» of the negative before a verb only, as «ب»: «ن» + «موته» is no word)
        if ((p === "ب" && !loose) || (p === "ن" && writtenOnly) ? verbAfterB(rest) : acceptedSkeleton(rest, depth - 1, true, loose)) return true;
    }
    for (const s of SUFFIXES) {
        // «د» is a verb's ending: the verb forms are verbForm's («گیرد»، «بیفتد»), not a word + «د» («فتن» + «د»، «وب» + «د»)
        if (!w.endsWith(s) || w.length - s.length < 2 || (s === "د" && !loose)) continue;
        // (nonwordFix: a common ending on a stem of three letters at least; «ذمین» is no «ذم» + «ین»)
        if (pieceMin && !strictPieces && (w.length - s.length < 3 || ["ین", "ان", "ات", "گان", "گی", "ه", "ست", "ند", "ید", "یم"].includes(s))) continue;
        if (writtenOnly && outer === "ه" && PRONOUN_ENDINGS.has(s)) continue;
        const stem = w.slice(0, -s.length);
        if (acceptedSkeleton(stem, depth - 1, true, loose, s)) return true;
        if ((s === "گی" || s === "گان") && acceptedSkeleton(stem + "ه", depth - 1, true, loose, s)) return true; // «خستگی» ← «خسته»
    }
    return false;
}

export function accepted(raw: string, loose = false): boolean {
    const word = normalize(raw);
    // a ZWNJ compound is fine when its parts are: «نیم‌فاصله»، «حاصل‌مصدرها»
    // («می‌بنم» is one word, not «می» and «بنم»: 1.19.0)
    if (word.includes(ZWNJ) && !/^ن?می\u200c[^\u200c]+$/.test(word)) {
        const parts = word.split(ZWNJ).filter((p: string) => p.length > 0);
        // (a part may carry the linking «و/تا/به/ا» of «هست‌ونیست»، «گوش‌تاگوش»)
        const ok = (p: string) => p.length <= 2 || acceptedSkeleton(p, 2, false, loose) || /^(و|تا|به|ا)/.test(p) && acceptedSkeleton(p.replace(/^(و|تا|به|ا)/, ""), 2, false, loose);
        if (parts.every(ok)) return true;
        if (isKnown(word)) return true;
    }
    return acceptedSkeleton(skeleton(word), 2, false, loose);
}

function* edits1(w: string): Generator<string> {
    for (let i = 0; i <= w.length; i++) {
        for (const c of ALPHABET) yield w.slice(0, i) + c + w.slice(i);
        if (i < w.length) {
            yield w.slice(0, i) + w.slice(i + 1);
            for (const c of ALPHABET) if (c !== w[i]) yield w.slice(0, i) + c + w.slice(i + 1);
        }
        if (i < w.length - 1) yield w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
    }
}

/*
 * The quality bar for a suggestion (since 1.5.0: «چمدون‌های» was offered «نمونهای»):
 * - one edit, or two only when one of them is a substitution of a neighbouring key or of a
 *   letter commonly confused with it (ت/ط، س/ص/ث، ب/پ، ک/گ…): a weighted distance of at most
 *   1.5, where such a substitution, or two letters swapped, costs 0.5 and any other edit 1;
 * - the same first letter, unless the first letter is the one swapped for a near one;
 * - the most frequent such word first (corpus count), a cheaper edit before a dearer one.
 * Words the old, looser search found candidates for but none passes are still reported,
 * without a replacement («در واژه‌نامه نیست»).
 */
const KEY_ROWS = ["ضصثقفغعهخحجچ", "شسیبلاتنمکگ", "ظطزرذدپو"];
const KEY_POS = new Map<string, [number, number]>();
KEY_ROWS.forEach((row, r) => [...row].forEach((c, i) => KEY_POS.set(c, [r, i])));
const CONFUSED = [...SOUND_ALIKE, "بپتثنی", "جچحخ", "دذ", "رزژ", "سش", "صض", "طظ", "عغ", "فق", "کگ", "وؤ", "اآأ", "هۀة"];

/** A substitution of a neighbouring key or of a commonly confused letter. */
export function nearLetters(a: string, b: string): boolean {
    if (CONFUSED.some((g) => g.includes(a) && g.includes(b))) return true;
    const pa = KEY_POS.get(a);
    const pb = KEY_POS.get(b);
    return !!pa && !!pb && Math.abs(pa[0] - pb[0]) <= 1 && Math.abs(pa[1] - pb[1]) <= 1;
}

/** Weighted Damerau–Levenshtein: near substitutions and swaps 0.5, other edits 1 (capped). */
export function editCost(a: string, b: string, cap = 2): number {
    const n = a.length;
    const m = b.length;
    if (Math.abs(n - m) > cap) return cap + 1;
    const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const sub = a[i - 1] === b[j - 1] ? 0 : nearLetters(a[i - 1], b[j - 1]) ? 0.5 : 1;
            let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 0.5);
            d[i][j] = v;
        }
    }
    return d[n][m];
}

/** Does `cand` pass the quality bar as a correction of `w`? Its cost, or null. */
function passes(w: string, cand: string): number | null {
    const c = editCost(w, cand);
    if (c > 1.5) return null;
    // the first letter stays (1.6.0: before, a near letter could replace it, «حروم» → «حروف» but also
    // «ارابش» → «ترابش»); «ا» and «آ» count as one
    if (w[0] !== cand[0] && !(ALEFS.includes(w[0]) && ALEFS.includes(cand[0]))) return null;
    // a verb keeps its shape: the same «می/نمی» and the same last letter («نمیذاشت» is not «نمی‌باشد»)
    const pre = w.match(/^ن?می/)?.[0];
    if (pre && (!cand.startsWith(pre) || cand[cand.length - 1] !== w[w.length - 1])) return null;
    // a short word: one letter more or less at most
    if (w.length <= 5 && Math.abs(w.length - cand.length) > 1) return null;
    return c;
}
const ALEFS = "اآأإ";
/**
 * What kind of edit turns `w` into `cand` (1.6.4). The judged cards of 1.6.3 (157 on blogs, 160 on
 * held-out Wikipedia) showed which kinds are typos: a letter left out («مشمل» ← «مشتمل»، «متسط» ←
 * «متوسط») or a homophone swapped («سراق» ← «سراغ») were real typos 17 times in 23, a neighbouring key
 * or two letters swapped mostly so; but a guess with a letter too many («ماهلر» → «ماهر»، «طاقک» →
 * «طاق»، «دانلودز» → «دانلود») or another letter changed («سنح» → «سطح»، «دخیا» → «دریا»، «شریع» →
 * «شروع») was right only 5 times in 56: names, loanwords, the wrong word. Only the first kinds are offered.
 */
export type EditKind = "missing" | "homophone" | "near" | "swap" | "double" | "extra" | "other";
/** Letters that are one letter written another way («مٶسسه» ← «مؤسسه»). */
const VARIANTS = ["ؤٶ", "یىيې", "کك", "هەة"];
export function editKind(w: string, cand: string): EditKind {
    if (cand.length === w.length + 1) {
        for (let i = 0; i < cand.length; i++) if (cand.slice(0, i) + cand.slice(i + 1) === w) return "missing";
        return "other";
    }
    if (cand.length === w.length - 1) {
        for (let i = 0; i < w.length; i++) {
            if (w.slice(0, i) + w.slice(i + 1) !== cand) continue;
            // a letter typed twice («اصللا»): a slip of the finger, not another word
            return (i > 0 && w[i] === w[i - 1]) || (i < w.length - 1 && w[i] === w[i + 1]) ? "double" : "extra";
        }
        return "other";
    }
    if (cand.length !== w.length) return "other";
    const d: number[] = [];
    for (let i = 0; i < w.length; i++) if (w[i] !== cand[i]) d.push(i);
    if (d.length === 2 && d[1] === d[0] + 1 && w[d[0]] === cand[d[1]] && w[d[1]] === cand[d[0]]) return "swap";
    if (d.length !== 1) return "other";
    const [a, b] = [w[d[0]], cand[d[0]]];
    if ([...SOUND_ALIKE, ...VARIANTS].some((g) => g.includes(a) && g.includes(b))) return "homophone";
    const pa = KEY_POS.get(a);
    const pb = KEY_POS.get(b);
    if (pa && pb && Math.abs(pa[0] - pb[0]) <= 1 && Math.abs(pa[1] - pb[1]) <= 1) return "near";
    return CONFUSED.some((g) => g.includes(a) && g.includes(b)) ? "near" : "other";
}
/** The kinds offered, and how much more a candidate counts for its kind than for its frequency alone. */
const EDIT_BONUS: Partial<Record<EditKind, number>> = { missing: 7, homophone: 7, double: 5, swap: 4, near: 3 };
/** Frequency counts up to ≈ 4,000 occurrences: past that a likelier edit wins («مشمل» ← «مشتمل», not «مشکل»). */
const RANK_BUCKET_CAP = 12;

/**
 * A letter too many, typed with the key next to a letter beside it (1.6.5): «مجدادا» ← «مجددا»، «سانتیگیراد» ← «سانتیگراد»،
 * «استدالال» ← «استدلال». Only in a spoken sentence (in a written one, on held-out Wikipedia and the blogs, as many
 * were names: «آمهاری»، «اسکاپن»، «کازرگاه»، «بیومار») and in a word of six letters or more: a letter too many in a
 * shorter word was a name or a loanword («ماهلر»، «دایسک»، «خامک»; 1.6.4 dropped them all).
 */
function extraNextToKey(w: string, cand: string, L: Map<string, number>): boolean {
    if (w.length < 6 || cand.length !== w.length - 1) return false;
    // (not two words of their own: «ماهیران» is «ماهی» + «ران», a name, not «ماهیان»)
    for (let i = 3; i <= w.length - 3; i++) if ((L.get(w.slice(0, i)) ?? -1) >= 7 && (L.get(w.slice(i)) ?? -1) >= 7) return false;
    for (let i = 0; i < w.length; i++) {
        if (w.slice(0, i) + w.slice(i + 1) !== cand) continue;
        const k = KEY_POS.get(w[i]);
        const adj = (x?: string) => {
            const q = x ? KEY_POS.get(x) : undefined;
            return !!k && !!q && x !== w[i] && Math.abs(k[0] - q[0]) <= 1 && Math.abs(k[1] - q[1]) <= 1;
        };
        if (adj(w[i - 1]) || adj(w[i + 1])) return true;
    }
    return false;
}
const EXTRA_BONUS = 3;
/** Letters of one shape, other dots: a first letter may be one of these for another (1.6.5). */
const LOOK_ALIKE = ["سش", "بپتثنی", "جچحخ", "دذ", "رزژ", "صض", "طظ", "عغ", "فق", "کگ"];
/** A homophone letter swapped (1.14.0, sureHomophone): a word from ≈ 1,000 occurrences. */
const HOMOPHONE_BUCKET = 10;
/** The homophone groups of a sure swap: not «ا/آ/ع» or «ئ/ی», whose words are spelt either way more often. */
const SURE_SOUND_ALIKE = ["تط", "سصث", "زذضظ", "هح", "قغ"];
/** A first letter changed for a neighbouring key or a look-alike: a word from ≈ 4,000 occurrences (1.6.5). */
const FIRST_LETTER_BUCKET = 12;
/**
 * Two nouns run together (1.6.5: «قراردادکاری» → «قرارداد کاری»، «امتیازویژه» → «امتیاز ویژه»): both words of
 * ≈ 4,000 occurrences or more and four letters at least, the first no prefix and the second no part that makes
 * compounds («وجودنامه»، «پولورود»، «پردیدگاه» are words or names; 1.6.4 dropped all such pairs).
 */
function nounPair(a: string, b: string, L: Map<string, number>): boolean {
    if (a.length < 4 || b.length < 4 || (L.get(a) ?? -1) < 12 || (L.get(b) ?? -1) < 12) return false;
    if (ENCYCLOPEDIC.has(a) || ENCYCLOPEDIC.has(b) || NAMES.has(a) || NAMES.has(b) || NAME_FIRST.has(a)) return false;
    if (a.startsWith("خود") || COMPOUND_HEADS.some((h) => a === h) || COMPOUND_TAILS.some((t) => b === t || (b.startsWith(t) && b.length - t.length <= 3))) return false;
    return true;
}
const COMPOUND_HEADS = ["روی", "پیش", "زیر", "میان", "درون", "بیرون", "خوش", "فوق", "غیر", "نیمه", "همه"];
const COMPOUND_TAILS = [
    "نامه", "شهر", "رود", "آباد", "بند", "دار", "گاه", "کده", "ستان", "سازی", "ساز", "گری", "خانه", "گذاری", "شناس",
    "نویس", "پذیر", "مند", "وار", "گیر", "بان", "دان", "فروش", "سرا", "زار", "پرداز", "آمیز", "انگیز", "بازی", "خوار",
    "سنج", "یاب", "مدار", "گزار", "پوش", "افزار", "کننده", "دهنده", "آور", "پرور", "تراش", "کوب", "ریز", "گونه", "وند"
];
/** Closed-class words: two frequent words run together are offered apart only with one of these or a verb. */
const CLOSED = new Set(
    ("و در از به با بر که را رو این آن اون تا هر هم یا اما ولی تنها فقط حتی نیز یعنی همه همه‌ی چند کمی خیلی بسیار دیگر دیگه هنوز " +
        "دقیقا اصلا واقعا مثلا من تو او ما شما ایشان آنها اینها اونا همین همان چه چی کی کجا چرا چطور برای واسه توسط روی بین " +
        "مثل مثه بدون بعد قبل ها های ای یه یکی هیچ کل کلی یک دو سه چهار پنج شش هفت هشت نه ده صد هزار").split(" ")
);
/**
 * Two words run together worth offering apart: one closed-class word or a verb among them. A short
 * closed word («ها»، «یا»، «کی»، «در») only at the end, after a word that is no name: «هاکارت»، «خزریا»،
 * «کیبرگ»، «حسیندر» were names. Not «زیر»، «پیش»، «پس»: they make words («زیرهنگ»، «زیرمیدان»).
 */
export function closedPair(a: string, b: string): boolean {
    if (a.length < 2 || b.length < 2) return false;
    // «خود» and a participle or a stem make one word, as «خودساخته»، «خودآموز» (1.6.5: «خودنامیده» was split)
    if (a === "خود" && ((b.endsWith("ه") && verbish(b)) || PRESENT_STEMS.has(b))) return false;
    // (a verb, not a stem with «ی»: «وادارسازی»، «جلدبندی»، «دوربری» are nouns of their own)
    const verb = (x: string) => verbish(x) && !x.endsWith("ی");
    if (a.length <= 2 && !verb(b)) return false;
    if (b.length <= 2 && (!END_CLOSED.has(b) || a.length < 3 || NAMES.has(a))) return false;
    // (not part of a name: «نیونیز» is «Núñez», not «نیو نیز»)
    if (ENCYCLOPEDIC.has(a) || ENCYCLOPEDIC.has(b)) return false;
    return CLOSED.has(a) || CLOSED.has(b) || verb(a) || verb(b);
}
const END_CLOSED = new Set(["از", "که", "را", "هم", "به", "با", "تا", "دو", "سه"]);
/** A verb form, an infinitive or a participle: «کنم»، «دادن»، «داشته»، «دارند»، «رسید». */
function verbish(x: string): boolean {
    if (verbForm(x) || PAST_STEMS.has(x) || /^ن?می/.test(x)) return true;
    if (/[نه]$/.test(x) && PAST_STEMS.has(x.slice(0, -1))) return true;
    return false;
}

/** Spoken endings: «بازیکنا»، «گوشیمو»، «سایتشون»، «رکوردشو»، «کتابارو» (1.6.0). */
const SPOKEN_ENDINGS = ["هامونو", "هاتونو", "هاشونو", "مونو", "تونو", "شونو", "هامون", "هاتون", "هاشون", "هارو", "ارو", "مون", "تون", "شون", "مو", "تو", "شو", "رو", "اس", "و", "ا", "ای", "ام", "ات", "اش", "م", "ت", "ش", "ه", "ن", "ین", "یم", "ی", "س"];
const OUTER = new Set(["و", "رو", "ا", "ه", "تون", "شون", "مون", "م", "ت", "ش", "ای", "مو", "تو", "شو", "مونو", "تونو", "شونو", "اس", "س"]);
const INNER = new Set(["م", "ت", "ش", "ا", "مون", "تون", "شون"]);
const AFTER_PRONOUN = new Set(["و", "رو", "ه", "اس", "س"]);
/** «نندازی»، «بفهمن»، «نمیذاشت»: a verb prefix, a stem as said, an ending. */
// a person's ending, then an object pronoun as said (1.19.0: every pair, not a few: «میذاریمشون»، «میچرخوننش»)
const VERB_ENDINGS = [...new Set(["", "م", "ی", "ه", "یم", "ین", "ید", "ن", "ند", "ت"].flatMap((p) => ["", "م", "ت", "ش", "مون", "تون", "شون"].map((o) => p + o)))];
/**
 * A known word with spoken endings, or a verb as it is said: never «not in the dictionary» (1.6.0;
 * the blog study found 71% of the checker's reports in informal text false). `loose` (a spoken
 * sentence): also «ون/وم» for «ان/ام» («حروم» ← «حرام»).
 */
export function spokenInflection(w: string, loose = false, depth = 2): boolean {
    const L = lex() ?? NO_LEX;
    const ok = (x: string) => (x.length >= 3 && (isKnown(x) || (L.get(x) ?? -1) >= 7 || INFORMAL.has(x))) || (x.length === 2 && (L.get(x) ?? -1) >= 9);
    if (INFORMAL.has(w)) return true;
    for (const e of SPOKEN_ENDINGS) {
        if (!w.endsWith(e) || w.length - e.length < 2) continue;
        const stem = w.slice(0, -e.length);
        // «علاقشو»، «اجارش»، «شدتون»: the silent «ه» drops before a spoken ending
        if (/^[شمتو]|^(مون|تون|شون)/.test(e) && ok(stem + "ه")) return true;
        if (stem.length < 3) continue;
        if (ok(stem)) return true;
        // two endings: a pronoun or the plural, then «و/رو/ا/ه» («گوشیمو»، «چشاتون»، «بازیکناشون»)
        // (1.19.1, the owner: «گازیتا» was «گازی» + «ت» + «ا»: after a pronoun only «و/رو/ه/اس» come, «کتابمو»، «کتابشه»)
        if (depth > 1 && OUTER.has(e) && SPOKEN_ENDINGS.some((e2) => INNER.has(e2) && (e2 === "ا" || AFTER_PRONOUN.has(e)) && stem.endsWith(e2) && stem.length - e2.length >= 2 && ok(stem.slice(0, -e2.length)))) return true;
    }
    // a verb, also with the spoken «را» or the «ها» of emphasis after it («گفتینو»، «میسازنا»; 1.6.1)
    const verbAt = (x: string) => {
        const v = x.match(/^(نمی|می|ن|ب)(.{2,})$/);
        if (!v) return false;
        const stemOk1 = (st: string) => PRESENT_STEMS.has(st) || PAST_STEMS.has(st) || PRESENT_STEMS.has("ا" + st) || PAST_STEMS.has("ا" + st) || PRESENT_STEMS.has("گ" + st) || PAST_STEMS.has("گ" + st) || SPOKEN_STEMS_SAID.has(st);
        // 1.19.0: the causative «ان» said «ون» («میخوابونم»، «میپوشوندن»، «میچرخوننش»)
        const stemOk = (st: string) => stemOk1(st) || (/ون(د)?$/.test(st) && stemOk1(st.replace(/ون(د)?$/, "ان$1")));
        return VERB_ENDINGS.some((e) => v[2].endsWith(e) && v[2].length - e.length >= 2 && stemOk(v[2].slice(0, v[2].length - e.length)));
    };
    if (verbAt(w) || (/[اوه]$/.test(w) && verbAt(w.slice(0, -1)))) return true;
    // 1.19.0: the «ها» of emphasis after a verb with «می» the checker accepts («میگیا»، «نمیگما»)
    if (/^ن?می..+ا$/.test(w) && accepted(w.slice(0, -1))) return true;
    // a past verb said with its object «را»: «گفتینو»، «دیدمشو»
    const past = w.match(/^(.{3,}?)(م|ی|یم|ین|ید|ن|ند|ه)?(ش|ت)?و$/);
    if (past && PAST_STEMS.has(past[1].replace(/^ن/, ""))) return true;
    if (loose && /و[نم]/.test(w)) {
        const f = w.replace(/و([نم])(?!.*و[نم])/, "ا$1");
        if (f !== w && ok(f)) return true;
    }
    return false;
}
/**
 * A word nothing the checker knows accounts for (1.8.0): not in the lexicon or the word lists, not a known word with
 * affixes, a verb form, a name, a word the blogs and forums use or a spoken form. Persian letters only (a letter of
 * another script or a digit beside it: the rule leaves the word alone); `MIN_STRANGE` letters at least.
 */
export function unaccounted(raw: string): boolean {
    return withLilak(() => unaccounted1(raw));
}
/** A verb's or a word's prefix is no word of a pair: «هممی» is no «هم می». */
const VERB_PREFIX_PIECES = new Set(["می", "نمی", "بی", "نا"]);
/** Pronouns and function words: «منرفتم»، «تویخانه». */
const SPLIT_CLOSED = new Set([...FUNCTION_WORDS, "من", "تو", "او", "ما", "شما", "ایشان", "آنها", "اینها", "توی", "روی", "زیر", "برای", "پیش", "پس", "بعد", "قبل", "مثل", "همه", "خود", "یک", "دو", "سه"]);
/** Both pieces of a glued pair are seen this often in Wikipedia at least (log2 bucket: 11 ≈ 2,000 times). */
const PAIR_BUCKET = 11;
/** Words of a closed class that a writer in a hurry runs into the next or the last word (1.24.0). */
const CLOSED_WORDS = new Set([
    ...SPLIT_CLOSED, "چرا", "چقدر", "چطور", "کجا", "خیلی", "دیگه", "دیگر", "فقط", "اما", "ولی", "اگر", "اگه", "وقتی", "یه", "رو", "هیچ", "همین", "همان",
    "اینجا", "آنجا", "اونجا", "اون", "امروز", "دیروز", "فردا", "الان", "بیشتر", "کمتر", "بعداز", "قبل‌از", "چون", "حتی", "هنوز", "شاید", "باید", "چه"
]);
CLOSED_WORDS.delete("و");
/** Is `x` one of the closed-class words of a glued run («از»، «من»، «چرا»)? */
export const isClosedWord = (x: string): boolean => CLOSED_WORDS.has(x);
/**
 * `sk` as two or three whole words, one at least of a closed class: the fewest words, then the most frequent rarest
 * word. A piece is a word of the dictionaries, the spoken bank or the informal list; a two-letter piece only a closed
 * word; an open piece seen 512 times in Wikipedia unless it is a spoken word.
 */
/** The two-letter words a written text runs into its neighbours: prepositions, «که»، «را»، «هم». */
const GLUE2 = new Set(["از", "با", "به", "در", "تا", "بر", "که", "را", "هم"]);
const PREPOSITIONS2 = new Set(["از", "با", "به", "در", "تا", "بر"]);
/** Does `x` begin with a closed word and go on with a word of the lexicon («ازاین»، «دربرابر»: a run itself)? */
const hasClosedHead = (x: string): boolean => {
    const L = lex() ?? NO_LEX;
    for (let i = 2; i <= Math.min(4, x.length - 2); i++) if (CLOSED_WORDS.has(x.slice(0, i)) && (CLOSED_WORDS.has(x.slice(i)) || (L.get(x.slice(i)) ?? -1) >= PAIR_BUCKET)) return true;
    return false;
};
function closedSplit(sk: string, L: Map<string, number>, spokenText: boolean): string[] | null {
    const solid = (x: string, plain = false): number => {
        if (x.length < 2 || SUFFIXES.includes(x) || VERB_PREFIX_PIECES.has(x)) return -1;
        const b = L.get(x) ?? -1;
        if (CLOSED_WORDS.has(x)) return Math.max(b, 12);
        if (x.length < 3) return -1;
        const spokenWord = BANK.has(x) || INFORMAL.has(x);
        // (a plain word: of the dictionaries or the spoken lists, or seen some 30 times in Wikipedia)
        if (plain) return isKnown(x) || spokenWord ? Math.max(b, 0) : -1;
        // (a run of two closed words is no word of a run: «بیشتر از این», not «بیشتر ازاین»)
        for (let i = 2; i <= x.length - 2; i++) if (CLOSED_WORDS.has(x.slice(0, i)) && CLOSED_WORDS.has(x.slice(i))) return -1;
        // (a word with its endings, five letters at least: «امیدوارم»، «برگردد»)
        const inflected = !plain && x.length >= 5 && accepted(x) && !unaccounted1(x);
        if (!(isKnown(x) || spokenWord || inflected || !!verbForm(x) || b >= PAIR_BUCKET)) return -1;
        // (a short spoken piece is no word of a run: «خودتونن» is no «خود تونن»)
        if (spokenWord && x.length < 5 && b < SUGGEST_BUCKET) return -1;
        return spokenWord || inflected ? Math.max(b, SUGGEST_BUCKET) : b >= SUGGEST_BUCKET ? b : -1;
    };
    let best: { parts: string[]; min: number } | null = null;
    const take = (parts: string[]) => {
        if (!parts.some((x) => CLOSED_WORDS.has(x))) return;
        const min = Math.min(...parts.map((x) => solid(x)));
        if (min < 0) return;
        // «یا/یه» after the first word: not when the «ی» is the word's own («بعدیا»، «بوشهریا»، «مهمونیه»)
        if (parts.some((x, k) => k > 0 && (x === "یا" || x === "یه") && (solid(parts[k - 1] + "ی", true) >= 0 || (L.get(parts[k - 1] + "ی") ?? -1) >= 5))) return;
        // a short closed word where a longer word begins is that word's beginning: «برنامتو» is «برنامه» + «تو», not
        // «بر نامتو»; «تاپیکهای» «تاپیک» + «های»; «دفترتالیفات» «دفتر تالیفات»
        let off = 0;
        for (const x of parts) {
            if (x.length <= 3 && CLOSED_WORDS.has(x)) {
                for (let n = Math.max(4, x.length + 1); off + n <= sk.length; n++) {
                    const longer = sk.slice(off, off + n);
                    const rest = sk.slice(off + n);
                    const word = isKnown(longer) || BANK.has(longer) || INFORMAL.has(longer) || isKnown(longer + "ه") || (/.{4}(?:ها|های)$/.test(longer) && isKnown(longer.replace(/(?:ها|های)$/, ""))) || (!hasClosedHead(longer) && (L.get(longer) ?? -1) >= SUGGEST_BUCKET);
                    if (word && (rest === "" || SUFFIXES.includes(rest) || SPOKEN_ENDINGS.includes(rest) || solid(rest, true) >= 0 || (L.get(rest) ?? -1) >= SUGGEST_BUCKET)) return;
                }
            }
            off += x.length;
        }
        // (of three words the middle short one only a preposition, «که»، «را» or «هم»: «کوچیکتیم» is no «کوچ یک تیم»)
        if (parts.length === 3 && parts[1].length === 2 && !GLUE2.has(parts[1])) return;
        // a written sentence (Wikipedia's names: «باربادو» is no «بار با دو»، «کوکابورا» no «کوک ابو را»): of the
        // two-letter words only a preposition, «که»، «را» or «هم»; of three words every other one a frequent word, and
        // the short word not the last
        if (!spokenText) {
            // («چرامن»: two words, both of the closed class)
            const bothClosed = parts.length === 2 && parts.every((x) => CLOSED_WORDS.has(x)) && sk.length >= 5;
            if (!bothClosed && parts.some((x) => x.length === 2 && !GLUE2.has(x))) return;
            // («ازخودتون»: after a preposition, a spoken word of five letters is a word too)
            const spokenRest = parts.length === 2 && PREPOSITIONS2.has(parts[0]) && parts[1].length >= 5 && (BANK.has(parts[1]) || INFORMAL.has(parts[1]));
            // (a written text: «ملیتوی ساردیس» is a name; the closed word of two is the first, or a preposition)
            if (parts.length === 2 && !bothClosed && !CLOSED_WORDS.has(parts[0]) && !GLUE2.has(parts[1])) return;
            if (!spokenRest && parts.some((x) => !CLOSED_WORDS.has(x) && (x.length < 3 || (L.get(x) ?? -1) < PAIR_BUCKET))) return;
            if (parts.length === 3 && (parts[2].length === 2 || parts.filter((x) => x.length === 2).length > 1)) return;
        } else if (parts.length === 3 && parts.filter((x) => x.length === 2).length > 1) return;
        if (!best || parts.length < best.parts.length || (parts.length === best.parts.length && min > best.min)) best = { parts, min };
    };
    // a word with one spoken ending is no run: «اینجوریه» is «اینجوری» + «ه», not «این جوریه»
    if (/[هاومتش]$/.test(sk) && (solid(sk.slice(0, -1), true) >= 0 || (L.get(sk.slice(0, -1)) ?? -1) >= 3)) return null;
    // two plain words run together are no run of three with a short word between («جانبازقطع» is no «جانب از قطع»،
    // «خدایاشکرت» no «خدا یا شکرت»)
    for (let i = 3; i <= sk.length - 3; i++) {
        const [a, b] = [sk.slice(0, i), sk.slice(i)];
        if (!CLOSED_WORDS.has(a) && !CLOSED_WORDS.has(b) && solid(a, true) >= 0 && solid(b, true) >= 0) return null;
    }
    for (let i = 2; i <= sk.length - 2; i++) {
        take([sk.slice(0, i), sk.slice(i)]);
        for (let j = i + 2; j <= sk.length - 2; j++) take([sk.slice(0, i), sk.slice(i, j), sk.slice(j)]);
    }
    return best ? (best as { parts: string[]; min: number }).parts : null;
}
/**
 * Two frequent words run together (1.19.0, the Fable audit: «کتابخوب»، «برایمن»، «وقتیآمد», 1,365 times in 1.7 million
 * blog words, about 39 in 40 real): a word nothing accounts for (as unaccounted, but for the run-together pieces), cut in
 * exactly one place into two words of the lexicon seen some 2,000 times each. The two words, or null.
 */
export function gluedPair(raw: string, spokenText = false): string[] | null {
    return withLilak(() => {
        const L = lex();
        if (!L || L.size === 0 || raw.length > MAX_WORD || raw.includes(ZWNJ)) return null;
        const word = normalize(raw);
        const sk = skeleton(word);
        if (sk !== word || sk.length < 4 || ![...sk].every((c) => ALPHABET.includes(c))) return null;
        if (L.has(sk) || LILAK.has(sk) || isKnown(sk) || ACCEPT.has(sk) || NAMES.has(sk) || LISTED.has(sk) || verbForm(sk)) return null;
        const cuts: [string, string][] = [];
        for (let i = 2; i <= sk.length - 2; i++) {
            const a = sk.slice(0, i);
            const b = sk.slice(i);
            // (a two-letter piece only a very frequent word: «تکرم» is no «تک رم»، «گرمال» no «گرم ال»; an ending is no
            // piece: «منطقیون»، «اندنشان»)
            const often = (x: string) => (L.get(x) ?? -1) >= (x.length === 2 ? PAIR_BUCKET + 1 : PAIR_BUCKET) && !SUFFIXES.includes(x) && !VERB_PREFIX_PIECES.has(x);
            if (often(a) && often(b)) cuts.push([a, b]);
        }
        // («برایمن»: «برای من»، not «برا یمن»: when two cuts, the one cut into two words of the dictionaries)
        if (cuts.length > 1) cuts.splice(0, cuts.length, ...cuts.filter(([a, b]) => isKnown(a) && isKnown(b)));
        // (1.24.0, the second long-text test: a spoken text that drops its spaces, «چرامن»، «بیشترازاین»، «ازخودتون»،
        // «دیروزبه»: two or three words, one of them a preposition, a pronoun or another word of a closed class)
        const one = cuts.length === 1 ? cuts[0] : closedSplit(sk, L, spokenText);
        if (!one) return null;
        cuts.splice(0, cuts.length, one as [string, string]);
        pieceMin = 5;
        strictPieces = true;
        let ok: boolean;
        try {
            ok = accepted(word, true);
        } finally {
            pieceMin = 0;
            strictPieces = false;
        }
        if (ok) return null;
        // («ازخودتون»: the spoken ending is on the second word, «از خودتون», not on a word «ازخود»)
        const [first, ...rest] = cuts[0];
        const afterPreposition = (cuts[0].every((x) => CLOSED_WORDS.has(x)) && !/^ی[اه]$/.test(rest[rest.length - 1])) || (PREPOSITIONS2.has(first) && rest.every((x) => CLOSED_WORDS.has(x) || accepted(x) || spokenInflection(x, true)));
        return !afterPreposition && spokenInflection(sk, true) ? null : cuts[0];
    });
}
/**
 * A word that reads as two words of the dictionaries (1.19.0, the Fable audit: «منرفتم» is «من رفتم»، not «می‌رفتم»;
 * «تویخانه» «توی خانه»، not «توپ‌خانه»): one piece seen some 2,000 times in Wikipedia, the other 128 times (spoken and
 * first-person forms are rare there: «رفتم»، «توی»). The first such cut, or null. A typo fix is then no sure one.
 */
export function knownSplit(raw: string): [string, string] | null {
    const L = lex();
    if (!L || L.size === 0 || raw.length > MAX_WORD || raw.includes(ZWNJ)) return null;
    const w = normalize(raw);
    for (let i = 2; i <= w.length - 2; i++) {
        const a = w.slice(0, i);
        const b = w.slice(i);
        const ba = L.get(a) ?? -1;
        const bb = L.get(b) ?? -1;
        const ok = (x: string, bx: number) => (isKnown(x) || !!verbForm(x) || INFORMAL.has(x) || bx >= SUGGEST_BUCKET) && !SUFFIXES.includes(x) && bx >= (x.length === 2 ? PAIR_BUCKET + 1 : SURE_EDIT_BUCKET);
        if ((SPLIT_CLOSED.has(a) || SPLIT_CLOSED.has(b)) && ok(a, ba) && ok(b, bb) && Math.max(ba, bb) >= PAIR_BUCKET) return [a, b];
    }
    return null;
}
function unaccounted1(raw: string): boolean {
    const L = lex();
    if (!L || L.size === 0 || raw.length > MAX_WORD) return false;
    const word = normalize(raw);
    const sk = skeleton(word);
    if (sk.length < MIN_STRANGE || ![...sk].every((c) => ALPHABET.includes(c))) return false;
    if (L.has(sk) || LILAK.has(sk) || isKnown(word) || isKnown(sk) || ACCEPT.has(sk) || BANK.has(sk) || NAMES.has(sk) || LISTED.has(sk) || verbForm(sk)) return false;
    // 1.17.0: a word + an ending only when the word is seen in Wikipedia 32 times at least («چرپ» + «ند» is no word)
    pieceMin = 5;
    strictPieces = true;
    let ok: boolean;
    try {
        ok = accepted(word, true);
    } finally {
        pieceMin = 0;
        strictPieces = false;
    }
    if (ok || spokenInflection(sk, true) || wordsRunTogether(sk, L, 2)) return false;
    // (1.19.0) a verb with «می» written with «آ» for «ا» («میآد»: «درست‌کن» writes the «آ» of «آمدن») or with «و» for
    // the spoken «اُ» («میوفته» ← «می‌افته» of the colloquial bank): the form with «ا»
    const mi = sk.match(/^(ن?می)([آو])(.+)$/);
    return !(mi && !unaccounted1(mi[1] + "ا" + mi[3]));
}
/** 1.17.0 (the owner: «ماع»، «مکخ» got no card): three letters at least, was six. */
export const MIN_STRANGE = 3;
/**
 * Two or three words of the lexicon (seen eight times at least) run together: «گزارشخبرگزاری»، «اسکندرشهر». The checker
 * offers no split of two nouns (1.6.4: names and compounds); the letter model would find their seam strange (1.8.0).
 */
function wordsRunTogether(w: string, L: Map<string, number>, more: number, min = 7, len = w.length < 7 ? 3 : 2): boolean {
    // (1.17.0: a short word only of pieces of three letters seen 128 times at least: «ارک» + «اتر» is no «ارکاتر»)
    // (1.19.1, the owner: «باذکنمک»، «پیژاتنی»، «گارکران» got no card: a long word was any pieces seen 8 times, «باذ» + «کن» +
    // «مک»، «گا» + «رک» + «ران»; now every piece is seen 128 times at least, and a piece of two letters 2,000 times: «در»، «هم»)
    const piece = (x: string) => x.length >= len && (L.get(x) ?? -1) >= (x.length === 2 ? PAIR_BUCKET : min);
    if (piece(w)) return true;
    if (more === 0) return false;
    for (let i = len; i <= w.length - len; i++) if (piece(w.slice(0, i)) && wordsRunTogether(w.slice(i), L, more - 1, min, len)) return true;
    return false;
}

/**
 * How unlike a Persian word a word looks (1.8.0): a letter model of the lexicon's words (each form once; a letter after the
 * four before it, with the shorter contexts mixed in), and the most surprising run of three letters, in bits. The words of
 * the lexicon score up to about 15 («شوارتزنگر» 11, «پیتزافروشی» 11), a word typed at random far more («الصالرتنر» 25).
 * Built on first use from the loaded lexicon: every n-gram of up to five letters, packed in a number and sorted.
 */
const ORDER = 5;
let letterModel: { sym: Map<string, number>; grams: Uint32Array[]; total: number } | null = null;
function buildLetterModel(L: Map<string, number>): NonNullable<typeof letterModel> {
    const sym = new Map<string, number>([["^", 1], ["$", 2]]);
    const code = (c: string) => {
        let v = sym.get(c);
        if (v === undefined) sym.set(c, (v = Math.min(sym.size + 1, 63)));
        return v;
    };
    let total = 0;
    for (const w of L.keys()) total += w.length + 2;
    const grams = Array.from({ length: ORDER }, () => new Uint32Array(total));
    const fill = new Array<number>(ORDER).fill(0);
    for (const w of L.keys()) {
        const cs = [1, ...Array.from(w, code), 2];
        for (let i = 0; i < cs.length; i++) {
            let k = 0;
            for (let n = 0; n < ORDER && i + n < cs.length; n++) {
                k = k * 64 + cs[i + n];
                grams[n][fill[n]++] = k;
            }
        }
    }
    return { sym, grams: grams.map((g, n) => g.subarray(0, fill[n]).sort()), total: fill[0] };
}
/** How many times the n-gram `k` (packed, n letters) is in the lexicon's words. */
function gramCount(g: Uint32Array, k: number): number {
    const bound = (upper: boolean) => {
        let lo = 0;
        let hi = g.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (g[mid] < k || (upper && g[mid] === k)) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    return bound(true) - bound(false);
}
export function strangeness(raw: string): number {
    const L = lex();
    if (!L || L.size === 0) return 0;
    const M = (letterModel ??= buildLetterModel(L));
    const cs = [1, ...Array.from(skeleton(normalize(raw)), (c) => M.sym.get(c) ?? 63), 2];
    // P(letter i | the n - 1 before it): the n-gram's share of its context's count, mixed with the shorter context's
    // estimate by the context's count (a context seen twice is trusted half)
    const p = (i: number, n: number): number => {
        if (n === 1) return (gramCount(M.grams[0], cs[i]) + 1) / (M.total + 64);
        let h = 0;
        for (let j = i - n + 1; j < i; j++) h = h * 64 + cs[j];
        const low = p(i, n - 1);
        const t = gramCount(M.grams[n - 2], h);
        if (!t) return low;
        const l = t / (t + 2);
        return (l * gramCount(M.grams[n - 1], h * 64 + cs[i])) / t + (1 - l) * low;
    };
    const bits = cs.slice(1).map((_, k) => -Math.log2(p(k + 1, Math.min(ORDER, k + 2))));
    let most = 0;
    for (let i = 0; i + 3 <= bits.length; i++) most = Math.max(most, bits[i] + bits[i + 1] + bits[i + 2]);
    return most;
}

/** Present stems as they are said («ذار»، «نداز»، «تون»، «گ»). */
const SPOKEN_STEMS_SAID = new Set(["ذار", "زار", "ذاشت", "نداز", "تون", "تونست", "دون", "دونست", "خون", "خوند", "مون", "موند", "رسون", "شین", "گیر", "اومد", "یومد", "ومد", "خوا", "ری", "ذا", "یار", "یاورد"]);

export type SpellResult = { suggestions: string[] } | { note: true } | null;
const memo2 = new Map<string, SpellResult>();

/** Up to three suggestions for a word the lexicon does not accept, or null. */
export function spellingSuggestions(raw: string): string[] | null {
    const r = spellingCheck(raw);
    return r && "suggestions" in r ? r.suggestions : null;
}

/**
 * The checker's answer for a word: suggestions that pass the quality bar; a note
 * (`note`: unknown, nothing convincing to offer); or null (accepted, or no reason to doubt it).
 */
/**
 * A homophone letter swapped, sure (1.14.0; the pmeter/persian-language-datasets set: «غانون»، «ثحبت»، «متالعه»): a word
 * of four letters or more that the lexicon has not, not even as an inflected or a spoken form, one swap in the groups
 * ت/ط، س/ص/ث، ز/ذ/ض/ظ، ه/ح، ق/غ away from exactly one word of ≈ 1,000 occurrences, and no other frequent word a likely
 * typo away («مطال» is «متال» or «مطالب»، «برطر» «برتر» or «برطرف»). Not a tanvin without its mark («ظهرا» is
 * «ظهراً») nor a function word run into a word («باخط» is «با خط»), nor a first name («یوحان»، «یوهان»). On 22 MB of
 * blogs, held-out Wikipedia and a book it marked 37 words, every one a typo. null: not sure.
 */
export function sureHomophone(raw: string): string | null {
    const L = lex();
    if (!L || L.size === 0 || raw.length > MAX_WORD) return null;
    // (the swap is made on the word as written, its ZWNJs kept: «لحضه‌ای» ← «لحظه‌ای»)
    const wz = normalize(raw);
    const w = skeleton(wz);
    if (w.length < 4 || L.has(w) || isKnown(w) || accepted(raw)) return null;
    if (/ا$/.test(w) && isKnown(w.slice(0, -1))) return null;
    const fw = w.match(/^(?:با|از|به|در|که|بر|تا|هر|و)/)?.[0];
    if (fw && (L.get(w.slice(fw.length)) ?? -1) >= HOMOPHONE_BUCKET) return null;
    const found = new Set<string>();
    for (let i = 0; i < wz.length; i++) {
        for (const g of SURE_SOUND_ALIKE) {
            if (!g.includes(wz[i])) continue;
            for (const c of g) {
                if (c === wz[i]) continue;
                const y = wz.slice(0, i) + c + wz.slice(i + 1);
                if ((L.get(skeleton(y)) ?? -1) >= HOMOPHONE_BUCKET) found.add(y);
            }
        }
    }
    if (found.size !== 1) return null;
    const [only] = found;
    // a first name has its foreign spellings («یوحان» for «یوهان»): a guess, never red
    if (nameFirst(skeleton(only))) return null;
    // (another typo as likely: a letter left out, a neighbouring key, two letters swapped; not a letter too many or
    // another letter changed, which were seldom right (editKind): «ثحبت» is no «ثبت»، «غانون» no «کانون»)
    for (const c of edits1(w)) {
        if (c === skeleton(only) || (L.get(c) ?? -1) < SUGGEST_BUCKET) continue;
        const kind = editKind(w, c);
        if (kind === "missing" || kind === "near" || kind === "swap") return null;
    }
    return only;
}

export function spellingCheck(raw: string, spokenSentence = false): SpellResult {
    const L = lex();
    if (!L || L.size === 0 || raw.length > MAX_WORD) return null;
    const word = normalize(raw);
    const mk = (spokenSentence ? "s\0" : "") + word;
    const cached = memo2.get(mk);
    if (cached !== undefined) return cached;
    const result = keepZwnj(word, withLilak(() => checkWord(word, L, spokenSentence)));
    if (memo2.size > 20000) memo2.clear();
    memo2.set(mk, result);
    return result;
}

/**
 * Two words run together are found on the letters alone; the parts keep the word's own ZWNJs (1.6.5: «ازماشین‌های»
 * was offered «از ماشینهای», which the plural «ها» rule put back: a loop with «همیشه جدا»).
 */
function keepZwnj(word: string, r: SpellResult): SpellResult {
    if (!r || !("suggestions" in r) || !word.includes(ZWNJ)) return r;
    const sk = skeleton(word);
    return {
        suggestions: r.suggestions.map((s) => {
            const parts = s.split(" ");
            if (parts.length !== 2 || parts.join("") !== sk) return s;
            // the word's letters up to the first part's length, then the rest
            let n = 0;
            let i = 0;
            while (i < word.length && n < parts[0].length) {
                if (word[i] !== ZWNJ) n++;
                i++;
            }
            return word.slice(0, i).replace(/\u200c+$/, "") + " " + word.slice(i).replace(/^\u200c+/, "");
        })
    };
}

/**
 * «و» run into the next word («وبدنش»، «وعمدی»، «وزنبور») or «که» onto the last one («حالتیکه»): the
 * two words, when the rest is a word (1.6.1; before, a word two letters away was guessed).
 */
function runTogether(w: string, L: Map<string, number>, written = false): string | null {
    // «و» before a word of a «w/v» sound is a foreign name, not «و» run into a word: «ووفورد» (Wofford)، «وورفلین»;
    // and in a written sentence «و» before a word the lexicon hardly has and only takes apart («ولینگبی»، «وگوروس»،
    // «ولورینز»): on held-out Wikipedia and the judged blog cards such pairs were names 16 times in 25 (1.6.5)
    if (w.startsWith("وو") && (L.get(w.slice(1)) ?? -1) < 8) return null;
    if (written && w.startsWith("و") && (L.get(w.slice(1)) ?? -1) < 4 && !isKnown(w.slice(1)) && !spokenInflection(w.slice(1))) return null;
    // «وقصه»: four letters too when the rest is a frequent word (1.6.4; it was guessed «وقفه»)
    if (w.startsWith("و") && w.length === 4 && !w.startsWith("وو") && (L.get(w.slice(1)) ?? -1) >= 9) return "و " + w.slice(1);
    if (w.startsWith("و") && w.length >= 5) {
        const rest = w.slice(1);
        if (!rest.startsWith("و") && (L.get(rest) ?? -1) >= 4 && accepted(rest)) return "و " + rest;
        if (rest.length >= 4 && (spokenInflection(rest) || (accepted(rest) && rest.length >= 5))) return "و " + rest;
    }
    if (w.endsWith("که") && w.length >= 6) {
        const head = w.slice(0, -2);
        if ((L.get(head) ?? -1) >= 6 || isKnown(head)) return head + " که";
    }
    return null;
}

/** Short words a spoken sentence runs into the next one: «بااون»، «روعالی»، «مثلاچی». */
const SPOKEN_FUNCTION = ["با", "رو", "تو", "از", "به", "که", "این", "اون", "یه", "هم", "چه", "چی", "مثلا", "واسه", "برای", "دیگه", "هر"];

/**
 * In a spoken sentence (1.5.0): two words run together first (any frequent first word, or a
 * short spoken one: «امروزسه» → «امروز سه»، «بااون» → «با اون»), and one edit only.
 */
function checkWord(word: string, L: Map<string, number>, spokenSentence = false, written = !spokenSentence): SpellResult {
    if (spokenSentence) {
        const w = skeleton(word);
        if (accepted(word) || spokenInflection(w, true)) return null;
        const run = runTogether(w, L);
        if (run) return { suggestions: [run] };
        for (let i = 2; i <= w.length - 2; i++) {
            const a = w.slice(0, i);
            const b = w.slice(i);
            const aOk = SPOKEN_FUNCTION.includes(a) || (L.get(a) ?? -1) >= 11;
            const bOk = SPOKEN_FUNCTION.includes(b) || ((L.get(b) ?? -1) >= 10 && (b.length >= 3 || (L.get(b) ?? -1) >= 12));
            // two frequent words: with a closed-class word or a verb among them (1.6.4: «ماهیران»، «ریپیر»، «پرفایل»)
            if (aOk && bOk && (SPOKEN_FUNCTION.includes(a) || SPOKEN_FUNCTION.includes(b) || closedPair(a, b))) return { suggestions: [a + " " + b] };
        }
        const r = checkWord(word, L, false, false);
        if (!r || !("suggestions" in r)) return r;
        const one = r.suggestions.filter((c) => c.includes(" ") || editCost(w, skeleton(normalize(c))) <= 1 || /اً$/.test(c));
        return one.length ? { suggestions: one } : { note: true };
    }
    // a function word run into the next word: «درکانادا» → «در کانادا» (checked first:
    // the affix rules would otherwise accept «در» + «کانادا» as a prefixed word); not a word the writer
    // joined with a ZWNJ on purpose («به‌نشان»، «به‌مرکزیت»: the book's compound prepositions; 1.6.4)
    const sk = skeleton(word);
    if (!L.has(sk) && !isKnown(word) && !isKnown(sk)) {
        for (const f of ["و", "در", "از", "به", "با", "که", "را", "این", "آن", "تا", "هر"]) {
            if (!sk.startsWith(f) || word.startsWith(f + ZWNJ)) continue;
            const rest = sk.slice(f.length);
            // («آنامی» is a name, not «آن امی»: after «آن/این» four letters at least; a verb after «و» too, unless the
            // word is a verb itself: «ورفتند» → «و رفتند», not «وزند»، «ورزم»; 1.10.0)
            if (rest.length >= (f === "آن" || f === "این" ? 4 : 3) && (L.get(rest) ?? -1) >= SPLIT_BUCKET && (!verbForm(rest) || (f === "و" && !verbForm(sk)))) return { suggestions: [f + " " + rest] };
        }
    }
    if (accepted(word) || spokenInflection(sk)) return null;
    const w = sk;
    // a tanvin typed as «آ» or «أ» («واقعآ»، «قبلأ»، «حدودآ»): the word with «اً» (1.6.4; it was guessed «واقع»، «قبل»)
    if (/[آأ]$/.test(w) && w.length >= 4 && (L.get(w.slice(0, -1) + "ا") ?? -1) >= 8) return { suggestions: [w.slice(0, -1) + "اً"] };
    const run = runTogether(sk, L, written);
    if (run) return { suggestions: [run] };
    // Arabic names and terms with the article: «المعلی»، «الدروس»
    if (word.startsWith("ال") && word.length >= 5) return null;
    // two words run together: a function word and a frequent word («همهاز»), or two frequent words
    // with a closed-class word or a verb among them («فکرکنم»، «تنهامحصول»، «باوردارند»; 1.6.4: not
    // two nouns, «چاهدراز»، «اسکندرشهر»، «پرفایل» were names and compounds)
    let looseSplit = false;
    let split: string | null = null;
    for (let i = 1; i < w.length - 1; i++) {
        const a = w.slice(0, i);
        const b = w.slice(i);
        if ((FUNCTION_WORDS.has(a) || (L.get(a) ?? -1) >= SPLIT_BUCKET) && (L.get(b) ?? -1) >= SPLIT_BUCKET) {
            looseSplit = true;
            if (FUNCTION_WORDS.has(a) && b.length >= 2) split = a + " " + b;
            else if (!word.includes(ZWNJ) && (closedPair(a, b) || nounPair(a, b, L))) split = a + " " + b;
            break;
        }
    }
    if (split && FUNCTION_WORDS.has(split.split(" ")[0])) return { suggestions: [split] };
    // a name, a loanword or a spoken form many sites or Wikipedia use (1.6.4)
    if (ACCEPT.has(w)) return null;
    // a word the rule before 1.10.0 took for an inflected form (two letters a word: «درار»، «پچش»، «زجان») is often a rare
    // real word, a name or a spoken form: on fresh blogs and Wikipedia a guess one edit away was wrong one time in four,
    // two words run together hardly ever. Only that is offered.
    if (accepted(word, true)) return split ? { suggestions: [split] } : null;
    // frequent words one edit away, of the kinds that are typos (editKind); two edits: never offered
    // (1.6.1: «وعمدی» → «واحدی»، «وبودر» → «ورودی» were the guesses people judged wrong)
    // (a letter left out or a homophone: a less frequent word too, «غرمجاز» ← «غیرمجاز», «اویز» ← «آویز»)
    const loose = new Map<string, number>();
    const pass = new Map<string, number>();
    const first = new Map<string, number>();
    for (const c of edits1(w)) {
        const b = L.get(c);
        if (b === undefined || b < SURE_EDIT_BUCKET || ENCYCLOPEDIC.has(c)) continue;
        const kind = editKind(w, c);
        if (b < SUGGEST_BUCKET && kind !== "missing" && kind !== "homophone") continue;
        // in a written sentence (1.6.5): a neighbouring key or a look-alike letter only for a word of ≈ 2,000
        // occurrences («محمع» → «مجمع»): below that the word was a name 7 times in 8 on held-out Wikipedia
        // («پخیر» → «پنیر»، «یانج» → «یانگ»، «کاثرین» → «کاترین»); a vowel letter typed twice
        // («انجییر»، «سییا») is a foreign «ee/oo» below ≈ 1,000
        if (written && kind === "near" && b < WRITTEN_NEAR_BUCKET) continue;
        if (written && kind === "double" && /(یی|وو|اا)/.test(w) && b < 10) continue;
        loose.set(c, b);
        const bonus = EDIT_BONUS[kind] ?? (!written && extraNextToKey(w, c, L) && b >= SUGGEST_BUCKET ? EXTRA_BONUS : undefined);
        if (bonus !== undefined && passes(w, c) !== null) pass.set(c, Math.min(b, RANK_BUCKET_CAP) + bonus);
        // the first letter a look-alike of the word's, the same shape with other dots («شریع» → «سریع»; 1.6.5): only a word of
        // ≈ 4,000 occurrences and more, and only when no candidate keeps the first letter
        else if (kind === "near" && b >= FIRST_LETTER_BUCKET && w.length >= 4 && w[0] !== c[0] && LOOK_ALIKE.some((g) => g.includes(w[0]) && g.includes(c[0]))) first.set(c, b);
        // or a homophone of it, for a word of ≈ 1,000 occurrences (1.14.0: «غانون» ← «قانون»، «ذیاد» ← «زیاد»)
        else if (kind === "homophone" && b >= HOMOPHONE_BUCKET && w.length >= 4 && w[0] !== c[0]) first.set(c, b);
    }
    if (!pass.size) for (const [c, b] of first) pass.set(c, b);
    const ranked = [...pass.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
    const out = ranked.slice(0, 3);
    if (split) out.push(split);
    if (out.length) return { suggestions: out.slice(0, 3) };
    return loose.size || looseSplit ? { note: true } : null;
}

/**
 * A letter typed twice by mistake (1.6.7): «دووست» ← «دوست»، «وععده» ← «وعده»، «توججه» ← «توجه». Certain only when
 * the word is unseen (not three times in Wikipedia, not accepted from the blogs, no word of the lists), removing one
 * of the two letters gives one word only, a frequent one (≈ 1,000 occurrences), of three letters or more, and no
 * other reading is possible: a doubled last letter that can be an ending is left out («اسمم» my name, «جوونن» they
 * are young, «کرسیی»), and so is a letter three times or more (a stretch: «خیلیییی»). `vowelsToo`: «ا، و، ی»
 * doubled, a stretch in speech («خووب»), only in a written sentence. null if not loaded or not certain.
 */
/** Is the doubled letter at i, i+1 part of a known word inside `word` (a prefix or an ending around it)? */
function pairInWord(word: string, i: number): boolean {
    const L = lex() ?? NO_LEX;
    const ok = (w: string) => w.length >= 3 && (isKnown(w) || (L.get(w) ?? -1) >= 6);
    for (const p of ["", ...PREFIXES]) {
        if (!word.startsWith(p) || p.length > i) continue;
        for (const s of ["", ...SUFFIXES]) {
            if (!word.endsWith(s) || word.length - s.length < i + 2 || (p === "" && s === "")) continue;
            if (ok(word.slice(p.length, word.length - s.length))) return true;
        }
    }
    return false;
}

export function doubledTypo(word: string, vowelsToo = true, spokenHe = false): string | null {
    if (!/^[آ-ی]+$/.test(word) || /([آ-ی])\1\1/.test(word) || !/([آ-ی])\1/.test(word)) return null;
    const b = corpusBucket(word);
    if (b === null || b >= 0 || isKnown(word) || verbForm(word) || ACCEPT.has(word) || NAMES.has(word) || LISTED.has(word)) return null;
    const found = new Set<string>();
    for (let i = 0; i + 1 < word.length; i++) {
        const c = word[i];
        if (c !== word[i + 1]) continue;
        // an ending after the same letter («سهامم» my shares), a prefix before it («ببرد»، «ننوشت»، «ممکن»)
        if (i + 2 === word.length && "متشین".includes(c)) return null;
        // the spoken «ه» (is) after a pronounced one: «شبیهه»، «متوجهه»، «اشتباهه» (1.29.0); `spokenHe`: in a spoken
        // sentence or closing its clause (a written «توجهه کنید» is the slip)
        if (spokenHe && i + 2 === word.length && c === "ه" && pronouncedHe(word.slice(0, -1))) return null;
        // and «و» joined to a word that starts with «و» («ووطن» is «و وطن»)
        if (i === 0 && "بنمو".includes(c)) return null;
        // «اال»: «لا» turned round (copied from a PDF: «باال» is «بالا»), not an «ا» too many
        if (c === "ا" && word[i + 2] === "ل") return null;
        // the pair belongs to a word with an ending or a prefix: «مرددی» is «مردد» + «ی», not «مردی»
        if (pairInWord(word, i)) return null;
        if (!vowelsToo && "اوی".includes(c)) return null;
        const w = word.slice(0, i) + word.slice(i + 1);
        if (w.length >= 3 && isKnown(w) && (corpusBucket(w) ?? -1) >= 10) found.add(w);
    }
    return found.size === 1 ? [...found][0] : null;
}

/**
 * A word that exists nowhere (1.15.0, the owner: «چیزی که وجود نداره حتما قرمز بگیره»): not in the lexicon, the word lists,
 * the blogs' words, the names, no verb form or spoken form, and one frequent word one typing slip away. Returns that word,
 * and how it was found, or null.
 */
export type NonwordFix = { to: string; kind: EditKind; bucket: number; margin: number; affix: boolean; known: boolean; encyclopedic: boolean; split: number; others?: string[] };
const NONWORD_BONUS: Record<EditKind, number> = { homophone: 6, missing: 5, double: 5, swap: 4, near: 3, extra: 1, other: 0 };
/** Is `w` (letters only) a word of some list, the lexicon, the blogs' words or a form of one? */
function exists(w: string, L: Map<string, number>, blogs = true): boolean {
    return L.has(w) || LILAK.has(w) || isKnown(w) || (blogs && ACCEPT.has(w)) || NAMES.has(w) || LISTED.has(w) || INFORMAL.has(w) || !!verbForm(w) || spokenInflection(w, true) || isName(w, L);
}
/** The best word one edit from `w` (letters only), and how far ahead of the next it is. */
function bestEdit(w: string, L: Map<string, number>, minBucket: number): Omit<NonwordFix, "affix" | "split"> | null {
    const scored: Array<{ c: string; b: number; kind: EditKind; s: number }> = [];
    const seen = new Set<string>();
    for (const c of edits1(w)) {
        if (seen.has(c)) continue;
        seen.add(c);
        const b = L.get(c);
        if (b === undefined || b < minBucket) continue;
        const kind = editKind(w, c);
        scored.push({ c, b, kind, s: Math.min(b, 14) + NONWORD_BONUS[kind] });
    }
    if (!scored.length) return null;
    scored.sort((a, b) => b.s - a.s);
    const [top, next] = scored;
    return { to: top.c, kind: top.kind, bucket: top.b, margin: next ? top.s - next.s : 99, known: isKnown(top.c) || LILAK.has(top.c), encyclopedic: ENCYCLOPEDIC.has(top.c) };
}
/**
 * The word one sure homophone letter away from `w` (ت/ط، س/ص/ث، ز/ذ/ض/ظ، ه/ح، ق/غ), when it is the only common one: no
 * other such word within three buckets (≈ 8 times as rare).
 */
function homophoneOf(w: string, L: Map<string, number>): Omit<NonwordFix, "affix" | "split"> | null {
    const found: Array<[string, number]> = [];
    for (let i = 0; i < w.length; i++) {
        const g = SURE_SOUND_ALIKE.find((x) => x.includes(w[i]));
        if (!g) continue;
        for (const a of g) {
            if (a === w[i]) continue;
            const c = w.slice(0, i) + a + w.slice(i + 1);
            const b = L.get(c);
            if (b !== undefined && b >= 4) found.push([c, b]);
        }
    }
    if (!found.length) return null;
    found.sort((a, b) => b[1] - a[1]);
    const [[c, b], next] = found;
    const known = (x: string) => isKnown(x) || LILAK.has(x);
    if (next && next[1] >= b - 3) {
        // two common words («هیاط»: «حیاط» or «حیات»): wrong for sure, which one is the writer's to say
        const both = found.filter(([x, xb]) => xb >= 8 && known(x) && !ENCYCLOPEDIC.has(x)).map(([x]) => x);
        if (both.length >= 2 && found.filter(([, xb]) => xb >= b - 3).length === both.length) return { to: both[0], kind: "homophone", bucket: b, margin: 0, known: true, encyclopedic: false, others: both.slice(1) };
        return null;
    }
    return { to: c, kind: "homophone", bucket: b, margin: next ? b - next[1] : 99, known: known(c), encyclopedic: ENCYCLOPEDIC.has(c) };
}
/** Endings a misspelt word may carry («صعیفی»، «داشکده‌ها»): the correction is the stem's, the ending kept. */
const NONWORD_ENDINGS = ["هایشان", "هایتان", "هایمان", "هایی", "های", "ها", "ترین", "تر", "ای", "یی", "ی", "ام", "ات", "اش", "مان", "تان", "شان", "م", "ت", "ش", "ان"];
/**
 * A word that exists nowhere (1.15.0, the owner: «چیزی که وجود نداره حتما قرمز بگیره»): not in the lexicon, the word lists,
 * Lilak, the blogs' words, the names, no verb form or spoken form; and the most likely word one edit away, or of its stem
 * when it carries an ending. `raw` keeps its ZWNJs in the answer («داشکده‌ها» → «دانشکده‌ها»).
 */
export function nonwordFix(raw: string, minBucket = 5): NonwordFix | null {
    return withLilak(() => nonwordFix1(raw, minBucket));
}
function nonwordFix1(raw: string, minBucket: number): NonwordFix | null {
    const L = lex();
    if (!L || L.size === 0 || raw.length > MAX_WORD) return null;
    const word = normalize(raw);
    const w = skeleton(word);
    if (w.length < 3 || ![...w].every((c) => ALPHABET.includes(c))) return null;
    if (isKnown(word) || exists(w, L, false)) return null;
    // a sure homophone of a frequent word: wrong though many blogs write it («لحضه»، «اظافه») or it reads as a word with an
    // ending («ثورت» = «ثور» + «ت», «هرکت»)
    const homo = homophoneOf(w, L);
    if (homo && homo.bucket >= 11) return { ...homo, affix: false, split: -1 };
    if (ACCEPT.has(w)) return null;
    // a known word with affixes, each part common («کودکمان»، «همکارتان»، «سوالم»): a word (but «خاسیت» is no «خاسی» + «ت»)
    pieceMin = 5;
    let strong = false;
    try {
        strong = accepted(word);
    } finally {
        pieceMin = 0;
    }
    if (strong) return null;
    // two words run together («رویاست»، «هاشناخته»، «ازمد»): how common the rarer of the two is (a function word or
    // «است» counts as very common), for nonwordRed to weigh against the correction
    let split = -1;
    for (let i = 1; i < w.length - 1; i++) {
        const a = w.slice(0, i);
        const b = w.slice(i);
        const f = (x: string) => (FUNCTION_WORDS.has(x) || x === "ها" || x === "ست" || x === "است" ? 20 : x.length >= 3 ? (L.get(x) ?? (isKnown(x) || LILAK.has(x) ? 8 : -1)) : -1);
        split = Math.max(split, Math.min(f(a), f(b)));
    }
    const affix = accepted(word);
    if (homo && homo.bucket >= 6 && !affix) return { ...homo, affix, split };
    const whole = bestEdit(w, L, minBucket);
    if (whole && whole.bucket >= NONWORD_BUCKET) return { ...whole, affix, split };
    for (const e of NONWORD_ENDINGS) {
        // the ending as written: after a ZWNJ or joined
        const m = word.match(new RegExp(`^(.{3,}?)(\u200c?)${e}$`));
        if (!m) continue;
        const stem = skeleton(m[1]);
        if (exists(stem, L)) return null; // a word with an ending: «ضعیفی» is not reached here
        const r = bestEdit(stem, L, minBucket);
        // (a stem ending in «ه» takes its endings another way: «تغذیه‌مان»، «خانه‌ای»)
        if (r && r.bucket >= NONWORD_BUCKET && (m[2] || !r.to.endsWith("ه"))) return { ...r, to: r.to + m[2] + e, affix, split };
    }
    return whole ? { ...whole, affix, split } : null;
}

/**
 * A word that exists nowhere with one clear correction (1.15.0): red. `sure`: a typing slip of a kind that was right on the
 * judged corpora (a homophone, a letter left out, typed twice or one too many inside the word, two letters swapped, a
 * neighbouring key or look-alike letter): «درست‌کن» makes it. Otherwise (another letter changed, «پلتورم» ← «پلتفرم»)
 * the word is wrong but the correction a guess: red, a button, never made without asking.
 */
export const NONWORD_BUCKET = 9;
/**
 * Is there a word two sure homophone letters away from `w` as common as the one-edit correction `r`? Then which one is
 * meant is not sure («مثلحت»: «مصلحت» or «مسلحت»; «هیاط»: «حیاط» or «حیات»): `r` only when there is none.
 */
function twoHomophones(w: string, r: NonwordFix): NonwordFix | null {
    const L = lex() ?? NO_LEX;
    const alts = (c: string) => SURE_SOUND_ALIKE.find((g) => g.includes(c))?.split("").filter((x) => x !== c) ?? [];
    for (let i = 0; i < w.length; i++)
        for (const a of alts(w[i]))
            for (let j = i + 1; j < w.length; j++)
                for (const b of alts(w[j])) {
                    const c = w.slice(0, i) + a + w.slice(i + 1, j) + b + w.slice(j + 1);
                    if ((L.get(c) ?? -1) >= Math.min(r.bucket - 1, 6)) return null;
                }
    return r;
}
/** The letter `long` has and `short` (one letter shorter) has not. */
function missingLetter(short: string, long: string): string {
    for (let i = 0; i < long.length; i++) if (short[i] !== long[i]) return long[i];
    return "";
}
/** Do `a` and `b` (one letter apart) differ by two letters of one of `groups`? */
function sameGroup(a: string, b: string, groups: string[]): boolean {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) return groups.some((g) => g.includes(a[i]) && g.includes(b[i]));
    return false;
}
export function nonwordRed(raw: string): { to: string; sure: boolean; others?: string[] } | null {
    const w = skeleton(normalize(raw));
    // a hamza letter (the hamza rules), «ئ» inside a word (mostly a foreign name: «بوئنگ»، «شئر»); a verb with «می»
    // (a spoken form: «میشناسنت») or «تو» run into a word («تومتن»): the verb and run-together checks
    // (1.19.0: a «می» word only when it is a verb the checker knows, as written or as said; «میگوبند» ← «میگویند»)
    if (/[ءأؤإ]/.test(w) || /ئ./.test(w) || (/^ن?می/.test(w) && (accepted(w) || spokenInflection(w, true))) || (w.startsWith("تو") && inLexicon(w.slice(2)))) return null;
    // a «گذار/گزار» word of the closed list with one more letter of the same shape or sound wrong (1.18.0, the owner:
    // «سپاشگذارم» ← «سپاسگزارم»): the list's right form, when only one such form is near
    const gz = gozarNear(w);
    if (gz) return { to: gz, sure: true };
    const r0 = nonwordFix(raw, 5);
    // two homophones swapped («مثلحت» ← «مصلحت», not «مسلحت»): the likelier word wins over one edit
    const r = r0 && r0.kind === "homophone" ? twoHomophones(w, r0) : r0;
    if (!r || !r.known || r.encyclopedic || r.bucket < (r.kind === "homophone" ? 6 : NONWORD_BUCKET) || (r.margin < 3 && !r.others)) return null;
    // a letter too many at the start is a word run into the next one («وپرچم» is «و پرچم»): the run-together checks
    if (r.kind === "extra" && w.slice(1) === skeleton(r.to)) return null;
    if (r.affix && r.bucket < NONWORD_BUCKET + 1) return null;
    // (1.19.0 review: a rare word with an ending, «مدبران»، «مدبرانه», is a form never seen because its stem is rare, no slip
    // of a look-alike or a neighbouring key; a frequent stem's unseen form, «تولیدان»، «تغییران», is the slip)
    if (r.affix && r.kind !== "homophone" && rareStem(w, L0())) return null;
    // a long vowel letter left out of a name («سرکوزی» ← «سارکوزی», not «سرکوبی»)
    if (vowelLeftOutOfName(w, L0(), r.bucket)) return null;
    // two words run together, about as common as the correction: a space left out, not a typo («ذوباره» is «دوباره»)
    if (r.split >= r.bucket - 2) return null;
    // «و» run into a word («وجانان»، «وشستن»): «و» and the word
    if (w.startsWith("و") && (inLexicon(w.slice(1)) || ACCEPT.has(w.slice(1)))) return null;
    // a letter too many or another letter changed: on held-out Wikipedia and the blogs mostly a name or a spoken form
    // («کارکی» → «کاری»، «خالدان» → «خاندان»، «بهنره» for «بهتره»)
    if (r.kind === "extra" || r.kind === "other") return null;
    // a homophone of the sure groups only (not «ا/آ/ع» or «ئ/ی», words spelt either way)
    if (r.kind === "homophone" && !sameGroup(w, skeleton(r.to), SURE_SOUND_ALIKE)) return null;
    const to = skeleton(r.to);
    // the first letter changed, left out or swapped: on held-out Wikipedia mostly a name («تیروس» → «ویروس»، «قوقی» →
    // «حقوقی»، «لهل» → «اهل»); only a sure homophone or the same shape with other dots, of a frequent word («صعیف» → «ضعیف»)
    if (w[0] !== to[0] && !(r.kind === "homophone" || (r.kind === "near" && r.bucket >= 11 && LOOK_ALIKE.some((g) => g.includes(w[0]) && g.includes(to[0]))))) return null;
    // a vowel letter left out: a name spelt another way («فرملی» ← «فرمولی»)
    if (r.kind === "missing" && /[اوی]/.test(missingLetter(w, to))) return null;
    // a frequent word one sure slip away, commoner than the correction («جذایی»: «جدایی», not «جزایی»): both, a button
    const fn = frequentNeighbour(raw);
    if (fn && fn !== r.to && (L0().get(fn) ?? -1) > r.bucket) return { to: fn, sure: false, others: [r.to, ...(r.others ?? [])] };
    return r.others ? { to: r.to, sure: false, others: r.others } : { to: r.to, sure: true };
}
const L0 = () => lex() ?? NO_LEX;
/** `w` is a word of the lexicon seen under 512 times with an ending of NONWORD_ENDINGS or «انه». */
function rareStem(w: string, L: Map<string, number>): boolean {
    for (const e of [...NONWORD_ENDINGS, "انه"]) {
        if (!w.endsWith(e) || w.length - e.length < 3) continue;
        const b = L.get(w.slice(0, -e.length));
        if (b !== undefined && isKnown(w.slice(0, -e.length))) return b < 9;
    }
    return false;
}
/**
 * `w` with a long vowel letter put back is a word of the lexicon and of no dictionary, at most 32 times rarer than the
 * correction (`bucket`): a name spelt without its vowel («سارکوزی»), not «سیلیسی» beside «سیاسی».
 */
function vowelLeftOutOfName(w: string, L: Map<string, number>, bucket: number): boolean {
    for (let i = 1; i < w.length; i++)
        for (const v of "اوی") {
            const c = w.slice(0, i) + v + w.slice(i);
            if ((L.get(c) ?? -1) >= Math.max(5, bucket - 5) && !isKnown(c)) return true;
        }
    return false;
}

/**
 * A frequent dictionary word one sure slip from `raw` (1.19.0 review): a letter left out, also with «أ» for «ا» («تامن» ←
 * «تأمین»), a sure homophone, or a look-alike letter. A reading that makes the other answer («تا من»، «جزایی») a guess.
 */
export function frequentNeighbour(raw: string, minBucket = 11, anyMissing = false): string | null {
    const L = lex();
    if (!L || L.size === 0) return null;
    const w = skeleton(normalize(raw));
    let best: [string, number] | null = null;
    // `c` as spelt, `k` the form the edit is judged on (the same, but «ا» for its «أ»)
    const consider = (c: string, k: string) => {
        if (c === w || k[0] !== w[0]) return;
        const b = L.get(c) ?? -1;
        const kind = editKind(w, k);
        // (a homophone: from 128 times; a vowel letter left out, not «ه»: «بمن» is «به من», not «بهمن»)
        // (1.21.0: also a letter typed twice inside, «متغییر» ← «متغیر»; not the last one: «منن» is «متن» more than «من»)
        const ok = kind === "homophone" ? b >= Math.min(minBucket, 7) : kind === "missing" ? anyMissing || /[اوی]/.test(diffLetter(w, k, 1)) : (kind === "double" && c !== w.slice(0, -1)) || (kind === "near" && LOOK_ALIKE.some((g) => g.includes(diffLetter(w, k, 0)) && g.includes(diffLetter(w, k, 1))));
        if (!ok || (kind !== "homophone" && b < minBucket) || !(isKnown(c) || LILAK.has(c)) || ENCYCLOPEDIC.has(c)) return;
        if (!best || b > best[1]) best = [c, b];
    };
    for (const c of edits1(w)) {
        consider(c, c);
        for (let i = c.indexOf("ا"); i >= 0; i = c.indexOf("ا", i + 1)) consider(c.slice(0, i) + "أ" + c.slice(i + 1), c);
    }
    return best ? best[0] : null;
}
/**
 * A word only weakly accounted for, one sure slip from a frequent word (1.19.1, the owner: «منن نموته برجورد» got no card,
 * though «متن»، «نمونه»، «برخورد» are one look-alike or homophone letter away): seen in Wikipedia under 8 times or never,
 * in no dictionary, list or spoken bank, and no frequent word with endings; the neighbour a dictionary word seen 2,000 times
 * at least and 512 times as often. Before, a rare Wikipedia form («منن»), a rare piece with an ending («بر» + «جورد») or a
 * spoken reading («نمو» + «ته») let the word off with no card. The neighbour, or null.
 */
export function weakNearFrequent(raw: string): string | null {
    return withLilak(() => {
        const L = lex();
        if (!L || L.size === 0 || raw.length > MAX_WORD || raw.includes(ZWNJ)) return null;
        const word = normalize(raw);
        const w = skeleton(word);
        if (w.length < 3 || ![...w].every((c) => ALPHABET.includes(c)) || /[ءأؤإئ]/.test(w)) return null;
        if (isKnown(word) || isKnown(w) || LILAK.has(w) || BANK.has(w) || NAMES.has(w) || LISTED.has(w) || INFORMAL.has(w) || verbForm(w)) return null;
        // a word of the blogs list that Wikipedia does not have (not three times) is no shield when it is not said so
        // either (1.21.0: «متغییر»، «پبشنهاد»، «تیدیل» are in ten blogs; of 340 such words beside a frequent word nearly all
        // are typos)
        if (ACCEPT.has(w) && (L.has(w) || spokenInflection(w, true))) return null;
        const b = L.get(w) ?? -1;
        if (b > 2) return null;
        // (1.24.0, the second long-text test: «فرستده» ← «فرستنده»: any letter left out of a long word that is in no list at
        // all, not only a vowel letter)
        const fn = frequentNeighbour(raw, 11, b === -1 && w.length >= 6 && !ACCEPT.has(w));
        const fb = fn ? (L.get(fn) ?? -1) : -1;
        if (!fn || fb < b + 9) return null;
        // a word with endings counts when its pieces are within 16 times as common as the neighbour («کتابش»), not a rare
        // piece beside a frequent word («نمو» + «ت» + «ه» beside «نمونه»)
        // (a word of the dictionaries with an ending is a word however rare: «مدبران» beside «مدیران»)
        pieceMin = Math.max(5, fb - 4);
        strictPieces = true;
        writtenOnly = true;
        let strong: boolean;
        try {
            strong = accepted(word);
        } finally {
            pieceMin = 0;
            strictPieces = false;
            writtenOnly = false;
        }
        return strong ? null : fn;
    });
}
/** The letter where `a` and `b` first differ: of `a` (0) or of `b` (1). */
function diffLetter(a: string, b: string, which: 0 | 1): string {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return (which ? b[i] : a[i]) ?? "";
    return "";
}

/**
 * A verb with «می/نمی» in no list whose rest, one sure homophone letter changed, is a verb the checker knows, also as
 * said (1.19.0, a reader: «می‌طونستم» ← «می‌تونستم»): that verb, when only one.
 */
export function miHomophone(raw: string): string | null {
    const w = normalize(raw);
    const m = w.match(/^(ن?می)\u200c?([^\u200c]{3,})$/);
    if (!m || !unaccounted(w)) return null;
    const rest = m[2];
    const found = new Set<string>();
    for (let i = 0; i < rest.length; i++) {
        const g = SURE_SOUND_ALIKE.find((x) => x.includes(rest[i]));
        if (!g) continue;
        for (const c of g) {
            if (c === rest[i]) continue;
            const v = rest.slice(0, i) + c + rest.slice(i + 1);
            if (verbForm(v) || spokenInflection(m[1] + v)) found.add(m[1] + ZWNJ + v);
        }
    }
    return found.size === 1 ? [...found][0] : null;
}

/** One letter changed for one of the same shape (other dots) or a sure homophone gives a «گذار/گزار» word the rule corrects. */
function gozarNear(w: string): string | null {
    const found = new Set<string>();
    for (let i = 0; i < w.length; i++) {
        const g = [...LOOK_ALIKE, ...SURE_SOUND_ALIKE].filter((x) => x.includes(w[i])).join("");
        for (const c of new Set(g)) {
            if (c === w[i]) continue;
            const v = w.slice(0, i) + c + w.slice(i + 1);
            const to = gozarCorrection(v) ?? gozarRight(v);
            if (to) found.add(to);
        }
    }
    return found.size === 1 ? [...found][0] : null;
}

/**
 * A word that exists nowhere, one frequent word away by an edit nonwordRed does not trust (another letter changed: «پلتورم»
 * ← «پلتفرم»): a guess, yellow (1.15.0). The word, or null.
 */
export function nonwordGuess(raw: string): string | null {
    const w = skeleton(normalize(raw));
    if (/[ءأؤإ]/.test(w) || /ئ./.test(w)) return null;
    const r = nonwordFix(raw, 5);
    if (!r || !r.known || r.encyclopedic || r.bucket < NONWORD_BUCKET || r.margin < 3 || r.split >= r.bucket || r.affix) return null;
    if (r.kind !== "other" || w[0] !== skeleton(r.to)[0] || w.length < 5) return null;
    return r.to;
}
