/*
 * نشانه‌گذاری و حروف‌چینی
 *
 * دستور خط دربارۀ نشانه‌گذاری قاعده‌ای ندارد. این قاعده قراردادهای رایج
 * نگارش فارسی را اجرا می‌کند (همان‌هایی که ویراستار و ویراستیار هم اجرا
 * می‌کنند)، و فقط در متن فارسی: کنار حروف لاتین، عدد انگلیسی، نشانی
 * اینترنتی و ایمیل دست نمی‌زند.
 *
 * - «,» «;» «?» ← «،» «؛» «؟»
 * - گیومۀ انگلیسی ("…"، '…'، ''…''، “…”) ← «…»
 * - «...» ← «…»
 * - فاصله پیش از نشانه‌ها حذف، پس از آن‌ها یک فاصله؛ فاصلۀ داخل پرانتز و گیومه حذف
 * - «؟؟؟» ← «؟»، «!!!» ← «!»، «!؟»/«?!» ← «؟!»
 * - چند فاصلۀ پشت سر هم ← یک فاصله
 * - «((…))» و «<<…>>» ← «…»
 * - دو نشانۀ پشت سر هم («هستند،:»، «.،»، «؛.»، «؟،») ← یکی، قوی‌تر: «؟ !» بر «:»، «:» بر «.»،
 *   «.» بر «؛»، «؛» بر «،» («؟!» می‌ماند)
 * - «؛» در پایان بند ← «.» یا، اگر فهرست یا توضیحی در پی است، «:» (پیشنهاد)
 * - سه‌نقطۀ چسبیده به کلمۀ بعد («آمد…دیوارها») ← «آمد… دیوارها»
 * - خط تیره میان دو واژه «—» با یک فاصله از دو طرف (سمیعی، ص ۲۳۹): «ساختمان—مثل»، «فرقه - حشاشیون»،
 *   «او ـ که» ← «… — …»؛ آغاز گفت‌وگو «— »
 * - گیومۀ “…” درون «…» دست نمی‌خورد (الگوی «“ ”» برای نقل‌قول تودرتو)
 * - گیومه و کمانک بی‌جفت: پیشنهاد، روی خود نشانه؛ گیومۀ باز در پایان جمله بسته می‌شود
 * - پرانتز درون پرانتز: فقط پیشنهاد، توضیحِ درون کمانک در قلاب «[ ]» می‌آید
 * - رقم انگلیسی در متن فارسی ← رقم فارسی («12%» ← «۱۲٪»، «2024» ← «۲۰۲۴»، «1/8/90» ← «۱/۸/۹۰»): پیشنهاد (آبی)، نه
 *   غلط؛ بی‌اصلاح خودکار (1.6.6)
 * - جداکنندۀ عدد به رسم ویکی‌پدیای فارسی (1.6.17، util/number-separators.ts): ممیز «٫»، جداکنندۀ سه‌رقمی «٬»
 *   («۱٫۲۵۰٫۰۰۰»، «1,250,000»، «۳.۵» ← «۱٬۲۵۰٬۰۰۰»، «۱٬۲۵۰٬۰۰۰»، «۳٫۵»)؛ «۳.۵۰۰» قرمز با دو گزینه، مگر متن روشن کند
 *
 * هر بخش را می‌شود خاموش کرد: { "digits": false }، { "quotes": false }…
 */
import { dotInWord } from "./spelling";
import { createPatternRule, PatternResult, documentText, strStart } from "../util/pattern-rule";
import { toPersianDigits } from "../util/persian";
import { joinsNumber } from "../util/number-compounds";
import { nbspPlaces, isUnit, CITATIONS, LETTERS } from "../util/nbsp";
import { isKnown } from "../util/words";
import { NUMBER_TOKEN, classify, evidenceOf, persianWords, groupedValue, isDate, SepClass } from "../util/number-separators";
import { isTanvinStem } from "./hamza-tanvin";
import commonNouns from "../dict/hazm-common-nouns.json";
import { tail, wordsBack } from "../util/tail";

const COMMON_NOUNS_P = new Set<string>(commonNouns.words);

export interface Options {
    marks?: boolean;
    dashes?: boolean;
    quotes?: boolean;
    ellipsis?: boolean;
    spacing?: boolean;
    repeated?: boolean;
    digits?: boolean;
    /** Report quotes and brackets that are opened and not closed (or the reverse). */
    pairs?: boolean;
}

const SOURCE = "قراردادهای رایج نشانه‌گذاری فارسی (در دستور خط نیامده)";

/**
 * How many «…» are open at `index` on its line (the «« before it less the »» before it), with the counts of the last line
 * kept (1.6.18: each mark counted its line again from the start).
 */
let depthLine: { text: string; a: number; b: number; depth: Int32Array } | null = null;
function guillemetDepth(text: string, index: number): number {
    if (!(depthLine && depthLine.text === text && index >= depthLine.a && index <= depthLine.b)) {
        const a = text.lastIndexOf("\n", index - 1) + 1;
        const nl = text.indexOf("\n", index);
        const b = nl < 0 ? text.length : nl;
        const depth = new Int32Array(b - a + 1);
        for (let k = a; k < b; k++) depth[k - a + 1] = depth[k - a] + (text[k] === "«" ? 1 : text[k] === "»" ? -1 : 0);
        depthLine = { text, a, b, depth };
    }
    return depthLine.depth[index - depthLine.a];
}
/**
 * The straight double quotes of the line at `index`, for the one-line quotation check (kept for the last line, 1.6.18):
 * their count is even; `before[k]`, how many come before the line's k-th letter; `other`, the line has a «"» that is
 * something else (a tanvin, an escaped one, an inch mark); `nested`, more than one pair and two in a row that look
 * like openers or like closers.
 */
type QuoteFacts = { text: string; a: number; b: number; even: boolean; before: Int32Array; other: boolean; nested: boolean };
let quoteFactsLine: QuoteFacts | null = null;
function quoteFacts(text: string, index: number): QuoteFacts {
    const q = quoteFactsLine;
    if (q && q.text === text && index >= q.a && index <= q.b) return q;
    const a = text.lastIndexOf("\n", index - 1) + 1;
    const nl = text.indexOf("\n", index);
    const b = nl < 0 ? text.length : nl;
    const line = text.slice(a, b);
    const before = new Int32Array(line.length + 1);
    for (let k = 0; k < line.length; k++) before[k + 1] = before[k] + (line[k] === '"' ? 1 : 0);
    const marks = [...line.matchAll(/"/g)].map((x) => {
        const p = line[x.index! - 1] ?? " ", n = line[x.index! + 1] ?? " ";
        return /[\s(\[{:،؛]/.test(p) && !/\s/.test(n) ? "o" : !/\s/.test(p) && /[\s)\]}.،؛:!؟?,;]/.test(n) ? "c" : "x";
    }).join("");
    const other = /[\u0600-\u06FF]اً?"(?=[\s.،؛:!؟?]|$)/.test(line) || /\\"/.test(line) || /[0-9۰-۹]"/.test(line);
    return (quoteFactsLine = { text, a, b, even: before[line.length] % 2 === 0, before, other, nested: marks.length > 2 && /oo|cc/.test(marks) });
}

/** Letters of drawings and decorations around a bracket: «*(¸.•*¨»، «♥)». */
const ORNAMENT = /[¸•*¨´`~^°♥❤☆★✿❀♡]/;
/** «۱)»، «الف)» at a line's start: `/(^|\n)\s*\S{1,3}$/` on the text before `i`, looking at its last letters only. */
function listMarker(text: string, i: number): boolean {
    let j = i;
    while (j > 0 && i - j <= 3 && !/\s/.test(text[j - 1])) j--;
    if (i - j < 1 || i - j > 3 || (j > 0 && !/\s/.test(text[j - 1]))) return false;
    return /(^|\n)\s*\S{1,3}$/.test(tail(text, i, /\S/, /\s/));
}
/** Unmatched «» () [] in a text, by position (memoized per text). */
let pairText = "";
let unmatched = new Set<number>();
const OPEN: Record<string, string> = { "«": "»", "(": ")", "[": "]" };
const CLOSE: Record<string, string> = { "»": "«", ")": "(", "]": "[" };
function unmatchedAt(text: string, index: number): boolean {
    if (text !== pairText) {
        pairText = text;
        unmatched = new Set();
        const stack: number[] = [];
        const smiley = new Set<number>();
        for (const [a, b] of smileySpans(text)) for (let k = a; k < b; k++) smiley.add(k);
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (smiley.has(i)) continue;
            // «1) … 2) …» anywhere in a line (a list run on: «پدر و مادر2) داشتن»)
            if (c === ")" && /(?:^|[^0-9۰-۹])[0-9۰-۹]{1,2}$/.test(text.slice(Math.max(0, i - 3), i)) && !/\([^()]*$/.test(text.slice(text.lastIndexOf("\n", i - 1) + 1, i))) continue;
            if (OPEN[c]) stack.push(i);
            else if (CLOSE[c]) {
                // «۱)»، «الف)»: a list marker; «:)»: a smiley
                // (1.6.0: also after a sentence's end, with a space: «بخواب! 8 ) خیلی سال بعد»)
                // (1.6.18: the few letters before it, not the whole text before it for each «)»)
                if (c === ")" && (listMarker(text, i) || /[.!؟?]\s+[0-9۰-۹]{1,2} ?$/.test(tail(text, i, / /, /[0-9۰-۹]/, /\s/)) || /[:;]/.test(text[i - 1] ?? ""))) continue;
                const top = stack[stack.length - 1];
                if (top !== undefined && text[top] === CLOSE[c]) stack.pop();
                else unmatched.add(i);
            }
        }
        for (const i of stack) unmatched.add(i);
        // a run of one bracket left without pairs («((((((»، «پاپه))!!!») is emphasis or a smiley, and a
        // bracket in ornaments («*(¸.•*¨») is drawing: not reported (1.6.1)
        for (const i of [...unmatched]) {
            const c = text[i];
            if (text[i - 1] === c || text[i + 1] === c || ORNAMENT.test(text[i - 1] ?? "") || ORNAMENT.test(text[i + 1] ?? "")) unmatched.delete(i);
        }
    }
    return unmatched.has(index);
}
/*
 * Guillemets typed the wrong way round (1.5.2: the keyboard mirrors them, «»سلام«» for «سلام»), and
 * a space on the wrong side of one («فلک »حتی» for «فلک» حتی»). Per line:
 * - balanced as typed: a space inside a quote moves outside (no space inside, one outside, none
 *   before a mark: «فلک»،»);
 * - balanced only with every «» swapped, and the spaces agree (each one opens a word and the other
 *   closes one): typed backwards, swapped (red, with the typing fixes);
 * - neither: a quote with a space on its inner side may be either; one yellow card, both readings.
 */
type QuoteLine = { kind: "ok" | "mirrored" | "unclear"; quotes: number[]; lone?: number };
let quoteText = "";
let quoteLines = new Map<number, QuoteLine>();
const balanced = (cs: string[]) => {
    let d = 0;
    for (const c of cs) if ((d += c === "«" ? 1 : -1) < 0) return false;
    return d === 0;
};
function quoteLine(text: string, index: number): QuoteLine {
    if (text !== quoteText) {
        quoteText = text;
        quoteLines = new Map();
    }
    const start = text.lastIndexOf("\n", index - 1) + 1;
    let q = quoteLines.get(start);
    if (q) return q;
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    const quotes: number[] = [];
    for (let i = start; i < end; i++) if (text[i] === "«" || text[i] === "»") quotes.push(i);
    const cs = quotes.map((i) => text[i]);
    const swapped = cs.map((c) => (c === "«" ? "»" : "«"));
    // the spaces say «opens» (space or start before, a letter after) or «closes» (the reverse)
    const opens = (i: number) => (i === start || /[\s(\[«—–-]/.test(text[i - 1])) && i + 1 < end && !/\s/.test(text[i + 1]);
    const closes = (i: number) => i > start && !/\s/.test(text[i - 1]) && (i + 1 >= end || /[\s.،؛:!؟…)\]»]/.test(text[i + 1]));
    let kind: QuoteLine["kind"] = "unclear";
    if (balanced(cs)) kind = "ok";
    else if (cs.length >= 2 && balanced(swapped) && quotes.every((i, k) => (swapped[k] === "«" ? !closes(i) : !opens(i)))) kind = "mirrored";
    q = { kind, quotes };
    quoteLines.set(start, q);
    return q;
}
/** The fix for the quote at `i` as `glyph` (opening «, closing »): from the spaces around it to its spacing. */
function quoteFix(text: string, i: number, glyph: string): { from: number; to: number; text: string } {
    let a = i;
    while (a > 0 && text[a - 1] === " ") a--;
    let b = i + 1;
    while (b < text.length && text[b] === " ") b++;
    const before = a > 0 ? text[a - 1] : "\n";
    const after = b < text.length ? text[b] : "\n";
    if (glyph === "«") {
        // one space before it (not at a line's start or after another opening mark), none after
        const sp = /[\n(\[«\u200c]/.test(before) || a === 0 ? "" : " ";
        return { from: a, to: b, text: sp + "«" };
    }
    // none before it, one after (not before a mark or at a line's end)
    const sp = /[\n.،؛:!؟…)\]»]/.test(after) ? "" : " ";
    return { from: a, to: b, text: "»" + sp };
}

const FA = "\\u0600-\\u06FF";
const FA_LETTER = "[\\u0621-\\u063A\\u0641-\\u064A\\u0671-\\u06D3\\u06CC\\u06A9\\u06AF\\u067E\\u0686\\u0698]";

/**
 * Inside a URL, an e-mail address or a Latin word: leave alone. The answer holds for every index of one token (from the
 * whitespace before it to the whitespace after), so the last token's is kept: each long token is walked once, not once
 * per mark in it (1.6.18: a 20,000-letter token took seconds).
 */
let foreignAt: { text: string; a: number; b: number; foreign: boolean } | null = null;
function inForeignToken(text: string, index: number): boolean {
    if (foreignAt && foreignAt.text === text && index >= foreignAt.a && index <= foreignAt.b) return foreignAt.foreign;
    let a = index;
    while (a > 0 && !/\s/.test(text[a - 1])) a--;
    let b = index;
    while (b < text.length && !/\s/.test(text[b])) b++;
    const token = text.slice(a, b);
    // (a mark on its own: not foreign)
    const foreign = /[A-Za-z0-9\u0600-\u06FF]/.test(token) && (/:\/\/|www\.|@|\.(com|org|net|ir|io)\b/i.test(token) || (/^[A-Za-z0-9_.,;:?!'"()\-/%]+$/.test(token) && !/[0-9]/.test(token)));
    foreignAt = { text, a, b, foreign };
    return foreign;
}

/** The text around index (same line) has Persian letters. (The last line's answer is kept, as inForeignToken's.) */
let persianAt: { text: string; a: number; b: number; persian: boolean } | null = null;
const FA_LETTER_RE = new RegExp(FA_LETTER);
/** The letters after a closing guillemet, up to a ZWNJ or anything else (1.9.0). */
const FA_WORD_START = new RegExp(`^${FA_LETTER}+`);
/**
 * What may stay glued to a closing guillemet (1.9.0): a suffix, as the straight quotes' fix keeps it («"رسا"ی»), plus the
 * possessive and plural forms the book joins («»هایش»، «»شان»، «»تر»).
 */
const QUOTE_SUFFIX = /^(?:ی|یی|ئی|ای|ایی|ها|های|هایی|هاست|هایند|هایم|هایت|هایش|هایمان|هایتان|هایشان|ام|ات|اش|مان|تان|شان|یم|یت|یش|یمان|یتان|یشان|ان|یان|گان|ه|ست|اند|ایم|اید|تر|ترین|وار|گری?|م|ت|ش)$/;
function persianContext(text: string, index: number): boolean {
    if (text[index] === "\n") return false; // (the line after it, from its start to this «\n»: nothing)
    if (persianAt && persianAt.text === text && index >= persianAt.a && index < persianAt.b) return persianAt.persian;
    const lineStart = text.lastIndexOf("\n", index) + 1;
    const lineEnd = text.indexOf("\n", index);
    const b = lineEnd < 0 ? text.length : lineEnd;
    const persian = FA_LETTER_RE.test(text.slice(lineStart, b));
    persianAt = { text, a: lineStart, b, persian };
    return persian;
}

/** «بی ـ، می ـ»: a hyphen after these marks an affix, not a dash. */
const AFFIXES = new Set(["ب", "ﺑ", "بی", "می", "نمی", "همی", "هم", "نا", "ن", "م", "به"]);

/**
 * Smileys (1.6.0): «:)»، «:))))»، «:(»، «;)»، «=)»، «:-)»، «:D»، «(:» are neither brackets nor marks:
 * no pair is missing, no space moves, «;» stays. «:(» before a word may open a bracket
 * («پاسخ:(الف)»): only a run that stops at a space, a mark or the end.
 */
const SMILEY = /[:;=][-']?(?:[()]+|[DPp](?![A-Za-z]))|(?<=^|\s)[()]+[:;](?=\s|$)/g;
let smileyText = "";
let smileyList: Array<[number, number]> = [];
function smileySpans(text: string): Array<[number, number]> {
    if (text !== smileyText) {
        smileyText = text;
        smileyList = [];
        for (const m of text.matchAll(SMILEY)) {
            const end = m.index! + m[0].length;
            if (/^[:;=][-']?\(/.test(m[0]) && /[^\s.!؟?،)]/.test(text[end] ?? " ")) continue;
            smileyList.push([m.index!, end]);
        }
    }
    return smileyList;
}

/** URLs, e-mail addresses, file names, HTML tags and entities: never touched. */
const PROTECTED = /(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w-]+\.[\w.-]+|<[^>\n]*>|&[a-z]+;|&#\d+;/gi;
let protText = "";
let protSpans: Array<[number, number]> = [];
function isProtected(text: string, start: number, end: number): boolean {
    if (text !== protText) {
        protText = text;
        protSpans = [...text.matchAll(PROTECTED)].map((m) => [m.index!, m.index! + m[0].length] as [number, number]);
    }
    return protSpans.some(([a, b]) => start < b && end > a) || smileySpans(text).some(([a, b]) => start < b && end >= a);
}


/*
 * Numbers (1.6.17): their separators by Persian Wikipedia (ویکی‌پدیا:نشانه‌های نگارشی) and CLDR, the decimal mark «٫»,
 * the thousands separator «٬», «/» for dates and fractions only (util/number-separators.ts); Latin digits a blue
 * recommendation (1.6.6), with the separators folded into it.
 */
const S_NUMBER = "ویکی‌پدیای فارسی، نشانه‌های نگارشی (در دستور خط نیامده)";
/** Words before a number that is a version, a section or a time: «نسخۀ ۱.۶»، «بند ۲.۳»، «ساعت ۵.۳۰». */
const NUMBER_NAME = /(?:^|[^\p{L}\u200c])(?:نسخه|نسخۀ|نسخهٔ|نسخه‌ی|ورژن|ورژنِ|ویرایش|بیلد|آپدیت|اندروید|ios|بند|ماده|مادۀ|مادهٔ|فصل|بخش|تبصره|تبصرۀ|اصل|قسمت|شکل|جدول|نمودار|درس|گام|مرحله|صفحه|صفحۀ|ص|آیه|آیۀ|سوره|شماره|شمارۀ|کد|ساعت|ساعتِ|پلاک|کدپستی|تلفن|تلفنِ|تماس|موبایل|فکس|isbn|شابک)\s*:?\s*$/iu;
/** A version after a product's name, a word or two back: «ویندوز ۸.۱»، «ورژن ویبولتین 4.2»، «پچ‌های 1.82». */
const VERSION_NEAR = /^(?:نسخه|ورژن|ویرایش|بیلد|آپدیت|به‌روزرسانی|بروزرسانی|پچ|ویندوز|اندروید|آی‌اواس|مکینتاش|مک|لینوکس|اوبونتو|فایرفاکس|کروم|پایتون|جاوا|وردپرس|جوملا|ویبولتین|فون|سیستم‌عامل|نگارش|ریلیز|ورژنِ|بلوتوث|بلوتوٹ|پی‌اچ‌پی|دایرکت‌ایکس)/;
/** Words that count or measure what the number is: «۵.۵ میلیون»، «۳۰۰/۲۵۰ تومان». */
const AMOUNT = /^(?:میلیون|میلیارد|هزار|تومان|تومن|ریال|دلار|یورو|پوند|روپیه|درهم|لیر|درصد|٪|متر|مترمربع|کیلومتر|کیلومترمربع|سانتی‌متر|سانتیمتر|میلی‌متر|میلیمتر|کیلو|کیلوگرم|گرم|تن|لیتر|نفر|هکتار|مگاوات|کیلووات|اینچ|اینچی|مگابایت|گیگابایت|برابر|سال|ماه|روز|ساعت|دقیقه|ثانیه|مایل|فوت|درجه|ولت|آمپر|وات)(?![\p{L}])/u;
/** The word after a position (skipping spaces). */
const wordAfter = (text: string, at: number) => text.slice(at).match(/^[ \u00A0]*([\p{L}\u200c٪]+)/u)?.[1] ?? "";
/** A time of day after the number: «۵.۳۰ صبح». */
const TIME_AFTER = /^\s*(?:صبح|عصر|شب|ظهر|بامداد|بعدازظهر|بعد‌از‌ظهر|بعد از ظهر|دقیقه)/;

/** May a number at `index` of `text` be reported (the guards of the Latin-digit card since 1.6.1, and more)? */
function numberContextOk(text: string, index: number, tok: string): boolean {
    if (!persianContext(text, index) || inForeignToken(text, index)) return false;
    if (isProtected(text, index, index + tok.length)) return false;
    // the word before or after is Latin: «IBM 96», «Windows 10» stay
    const before = text.slice(Math.max(0, index - 20), index);
    const after = text.slice(index + tok.length, index + tok.length + 20);
    if (/[A-Za-z][A-Za-z\-]*\s*$/.test(before) || /^\s*[A-Za-z]/.test(after)) return false;
    // part of a longer code: a time («12:30»), «10..20», a number after «+»
    if (/^[:]/.test(after) || /^\.\./.test(after) || /[+]$/.test(before)) return false;
    if (/[.,،٫٬/]/.test(tok)) {
        if (NUMBER_NAME.test(text.slice(Math.max(0, index - 30), index))) return false;
        if (TIME_AFTER.test(after) && /^[0-9۰-۹]{1,2}[.٫/][0-9۰-۹]{2}$/.test(tok)) return false;
        // a numbered heading: at the start of a line («۱.۲ مقدمه», not «۵.۵ میلیون یورو»), or ending in a dot («۲.۳.»)
        if (/\./.test(tok)) {
            const lineStart = /^[ \t\-–—•*#(]*$/.test(text.slice(text.lastIndexOf("\n", index - 1) + 1, index));
            if (lineStart && (/^\./.test(after) || !AMOUNT.test(wordAfter(text, index + tok.length)))) return false;
            if (/^\.(?:\s|$)/.test(after) && /^[0-9۰-۹]{1,2}(?:\.[0-9۰-۹]{1,2})+$/.test(tok)) return false;
            // a version a word or two after a product's name
            const prev = text.slice(Math.max(0, index - 50), index).split(/[\s()،,:]+/).filter(Boolean).slice(-4);
            if (prev.some((w) => VERSION_NEAR.test(w))) return false;
            // numbered sections: «۶.۱ … ۶.۲ … ۶.۳» in the same paragraph
            const sec = /^([0-9۰-۹]{1,2})\.([0-9۰-۹])$/.exec(tok);
            if (sec) {
                const d = Number(sec[2].replace(/[۰-۹]/, (c) => String(c.charCodeAt(0) - 0x06f0)));
                const near = (k: number) => k >= 0 && k <= 9 && new RegExp(`(?<![0-9۰-۹.])${sec[1]}\\.[${k}${String.fromCharCode(0x06f0 + k)}](?![0-9۰-۹])`).test(text);
                if (near(d - 1) || near(d + 1)) return false;
            }
        }
        // a chapter and verse in a citation: «(بندهش ۳۵.۳)»، «(یشت ۱۹.۳۸)»
        if (/\./.test(tok) && /^\)/.test(after) && /\((?:[^()\s]+\s+){0,2}$/.test(text.slice(Math.max(0, index - 30), index)) && /^[0-9۰-۹]{1,3}\.[0-9۰-۹]{1,3}$/.test(tok)) return false;
        // a pair of coordinates or a set: «(۰٬۰)»، «(1,0)»
        if (/^\($/.test(text.slice(index - 1, index)) && /^\)/.test(after) && /^[0-9۰-۹]{1,2}[,،٬][0-9۰-۹]{1,2}$/.test(tok)) return false;
    }
    return true;
}

/** The blue card of a number in Latin digits (1.6.6): a recommendation, never an error, never made silently. */
function latinDigitCard(fixed: string): PatternResult {
    return { message: `در متن فارسی رقم فارسی به کار می‌رود: «${fixed}»`, replacement: fixed, fix: false, kind: "suggestion", source: SOURCE };
}

/** The numbers of a whole text with their classes (memoized): the evidence of how the writer uses each mark. */
let evText = "";
let evidence = evidenceOf([]);
function textEvidence(text: string) {
    if (text !== evText) {
        evText = text;
        const found: Array<{ tok: string; cls: SepClass }> = [];
        for (const x of text.matchAll(NUMBER_TOKEN)) {
            if (!/[.,،٫٬/]/.test(x[0]) || !numberContextOk(text, x.index!, x[0])) continue;
            found.push({ tok: x[0], cls: classify(x[0]) });
        }
        evidence = evidenceOf(found);
    }
    return evidence;
}

function numberCheck(text: string, index: number, tok: string): PatternResult | null {
    const latin = /[0-9]/.test(tok);
    const hasSep = /[.,،٫٬/]/.test(tok);
    if (!latin && !hasSep) return null;
    if (!numberContextOk(text, index, tok)) return null;
    let cls = classify(tok);
    // a year and a page or a number after it («توین بی، ۱۳۷۹٬۷۵»، «۱۳۸۸،۸۹»): not a decimal
    const g = tok.split(/[.,،٫٬/]/);
    if (g.length === 2 && /^(?:1[34]|19|20|۱[۳۴]|۱۹|۲۰)[0-9۰-۹]{2}$/.test(g[0]) && (cls.kind === "comma" || (cls.kind === "fix" && cls.rule === "decimal"))) cls = { kind: "skip" };
    // «۳۰۰/۲۵۰»: a single «/» is often a fraction, a score, a volume and page («۷/۳۲۹»): two answers only before
    // what counts or measures it («۳۰۰/۲۵۰ تومان»), and never after a lone «۱» («1/200 ثانیه»)
    if (cls.kind === "amb" && cls.mark === "/" && (/^[1۱]$/.test(g[0]) || !AMOUNT.test(wordAfter(text, index + tok.length)))) cls = { kind: "skip" };
    // Latin digits: the whole number in Persian digits (and «%» → «٪»)
    const pct = latin && text[index + tok.length] === "%";
    const out = (s: string) => (latin ? toPersianDigits(s) + (pct ? "٪" : "") : s);
    const end = tok.length + (pct ? 1 : 0);
    const plain = () => (latin ? { ...latinDigitCard(out(tok)), end } : null);
    const LATIN = "در متن فارسی رقم فارسی به کار می‌رود";
    const say = (why: string, to: string): PatternResult => ({
        message: latin ? `${LATIN}، و ${why}: «${out(to)}»` : `${why}: «${to}»`,
        replacement: out(to),
        end,
        source: S_NUMBER
    });
    const shown = out(tok);
    switch (cls.kind) {
        case "date":
            return plain();
        case "ok":
            return plain();
        case "skip":
            return hasSep ? null : plain();
        case "fix": {
            const why = {
                group: "جداکنندۀ سه‌رقمی (هزارگان) «٬» است",
                mixed: "جداکنندۀ سه‌رقمی «٬» و ممیز (جداکنندۀ اعشار) «٫» است",
                comma: "جداکنندۀ سه‌رقمی «٬» است، نه ویرگول",
                decimal: "ممیز (جداکنندۀ اعشار) «٫» است، چون جداکنندۀ سه‌رقمی همیشه پیش از سه رقم می‌آید",
                thousand: "«۰۰۰» پس از جداکننده یعنی هزارگان، و جداکنندۀ سه‌رقمی «٬» است",
                zero: "عددی که بخش صحیحش «۰» است اعشاری است و ممیز «٫» است"
            }[cls.rule];
            return say(why, cls.to);
        }
        case "comma":
            return {
                message: `اگر «${shown}» یک عدد اعشاری است، ممیز «٫» است: «${out(cls.decimal)}»؛ اگر دو عدد است، پس از ویرگول فاصله می‌آید: «${out(cls.list)}»`,
                replacement: out(cls.decimal),
                alternatives: [out(cls.list)],
                fix: false,
                end,
                source: S_NUMBER
            };
        case "ambDecimal": {
            const ev = textEvidence(documentText() || text).get("٫");
            if (!ev?.group || ev.decimal) return plain();
            return say(`این متن «٫» را جداکنندۀ سه‌رقمی هم به کار برده است («${ev.group}»)، و جداکنندۀ سه‌رقمی «٬» است`, cls.thousands);
        }
        case "amb": {
            const ev = textEvidence(documentText() || text).get(cls.mark);
            if (ev?.group && !ev.decimal) return say(`این متن «${cls.mark}» را جداکنندۀ سه‌رقمی به کار برده است («${ev.group}»)، و جداکنندۀ سه‌رقمی «٬» است`, cls.thousands);
            if (ev?.decimal && !ev.group) return say(`این متن «${cls.mark}» را ممیز به کار برده است («${ev.decimal}»)، و ممیز «٫» است`, cls.decimal);
            const words = persianWords(groupedValue(cls.thousands));
            return {
                message: `«${cls.mark}» در عدد نمی‌آید: اگر «${shown}» ${words ? `${words} است` : "عدد درستی است"}، جداکنندۀ سه‌رقمی «٬» است («${out(cls.thousands)}»)؛ اگر اعشاری است، ممیز «٫» («${out(cls.decimal)}»)`,
                replacement: out(cls.thousands),
                alternatives: [out(cls.decimal)],
                choice: true,
                end,
                source: S_NUMBER
            };
        }
    }
}

/**
 * 1.6.8: is the guillemet at `at` (offset in the whole text) one end of a quotation that runs over a line break
 * inside one paragraph: «« … \n … »» with no blank line between, at most four line breaks, no other guillemet
 * between, and the partner «"» or the right guillemet (a straight mark there is converted by its own check)?
 */
function guillemetAcrossLines(text: string, at: number): boolean {
    const c = text[at];
    // 1.23.0 (the long-text test): parentheses too, in a text with hard line breaks («(در شرح جنگ‌های ایران و ⏎ یونان باستان)»)
    if (c === "(" || c === ")") {
        const fwd = c === "(";
        let n = 0;
        for (let i = at + (fwd ? 1 : -1); i >= 0 && i < text.length && Math.abs(i - at) <= 600; i += fwd ? 1 : -1) {
            const ch = text[i];
            if (ch === "\n") {
                if (++n > 2) return false;
                if (/^[ \t]*\n/.test(fwd ? text.slice(i + 1) : text.slice(0, i).split("").reverse().join(""))) return false;
                continue;
            }
            if (ch === (fwd ? ")" : "(")) return n > 0;
            if (ch === c) return false;
        }
        return false;
    }
    // a quotation of several paragraphs (a letter in a story): each paragraph opens with «, only the last one closes.
    // The closer's partner is the nearest guillemet before it, an opener that starts its paragraph; such an opener is
    // followed, paragraphs later, by another paragraph-opening « or by the closer.
    const paraStart = (i: number) => /(?:^|\n)[ \t]*$/.test(text.slice(Math.max(0, i - 40), i));
    if (c === "»") {
        for (let i = at - 1; i >= 0 && at - i <= 4000; i--) {
            if (text[i] === "»") break;
            if (text[i] === "«") {
                if (paraStart(i) && /\n[ \t]*\n/.test(text.slice(i, at))) return true;
                break;
            }
        }
    } else if (c === "«" && paraStart(at)) {
        for (let i = at + 1; i < text.length && i - at <= 4000; i++) {
            if (text[i] === "»") {
                if (/\n[ \t]*\n/.test(text.slice(at, i))) return true;
                break;
            }
            if (text[i] === "«") {
                if (paraStart(i) && /\n[ \t]*\n/.test(text.slice(at, i))) return true;
                break;
            }
        }
    }
    const step = c === "«" ? 1 : -1;
    const want = c === "«" ? "»" : "«";
    let lines = 0;
    for (let i = at + step; i >= 0 && i < text.length && Math.abs(i - at) <= 1200; i += step) {
        const ch = text[i];
        if (ch === "\n") {
            if (++lines > 4) return false;
            const j = i + step;
            if (/^[ \t]*\n/.test(step > 0 ? text.slice(j) : text.slice(0, i).split("").reverse().join(""))) return false; // a blank line
            continue;
        }
        if (ch === want || ch === '"') return lines > 0;
        if (ch === c) return false;
    }
    return false;
}

/**
 * 1.6.8: straight double quotes «"» in Persian text, all of them. Every «"» of a paragraph (the text between
 * blank lines) is paired by order: the 1st with the 2nd, the 3rd with the 4th…, whatever the spaces say and
 * across line breaks. Before pairing, marks that are not quotation marks are set aside: an escaped «\"», a run
 * «""», a paragraph with an HTML attribute («="»); and, when the count would not pair up otherwise, a tanvin
 * typed as «"» («حتما"») or an inch/ditto mark after a digit («۵"»). A pair is converted only when it holds a
 * Persian letter, is not inside «…» already (a quotation inside a quotation keeps its marks) and is not
 * absurdly long. Returns each converted mark's offset → its partner's.
 */
const PAIRS_CACHE = { text: "\u0000", pairs: new Map<number, number>() };
export function straightQuotePairs(text: string): Map<number, number> {
    if (PAIRS_CACHE.text === text) return PAIRS_CACHE.pairs;
    const pairs = new Map<number, number>();
    const faLetter = new RegExp(FA_LETTER);
    const maybe = (i: number) => {
        if (text[i] !== '"' || !/^(?:[\s.،؛:!؟?)\u200c]|$)/.test(text.slice(i + 1, i + 2))) return false;
        // an inch mark after a digit, or a tanvin typed as «"» after an adverb of the tanvin lists («حتما"»)
        if (/[0-9۰-۹]/.test(text[i - 1] ?? "")) return true;
        const w = /([\u0600-\u06FF]+)ا\u064B?$/.exec(text.slice(Math.max(0, i - 30), i));
        return !!w && isTanvinStem(w[1]);
    };
    // order the marks of `list` into pairs, or null: doubtful marks set aside when the count is odd or one would
    // open a pair; guillemets in their place; no narration ending in «:» between two quotations
    const order = (list: number[]): number[] | null => {
        if (list.length % 2 === 1 || list.some((i, k) => k % 2 === 0 && maybe(i))) {
            const rest = list.filter((i) => !maybe(i));
            if (rest.length % 2 === 1 || rest.length === list.length) return null;
            list = rest;
        }
        if (list.some((i, k) => (text[i] === "«" && k % 2 === 1) || (text[i] === "»" && k % 2 === 0))) return null;
        // more than one pair: no two marks in a row that both look like openers or both like closers (a quotation
        // inside another one written with the same marks: «"… و "قهرمان…" …"»)
        if (list.length > 2) {
            const shape = list.map((i) => {
                const b = text[i - 1] ?? " ", a = text[i + 1] ?? " ";
                return text[i] === "«" ? "o" : text[i] === "»" ? "c" : /[\s(\[{:،؛]/.test(b) && !/\s/.test(a) ? "o" : !/\s/.test(b) && /[\s)\]}.،؛:!؟?,;]/.test(a) ? "c" : "x";
            }).join("");
            if (/oo|cc/.test(shape)) return null;
        }
        if (list.some((i, k) => k % 2 === 0 && /:\s*$/.test(text.slice(i + 1, list[k + 1])))) return null;
        return list;
    };
    const take = (list: number[]) => {
        for (let k = 0; k + 1 < list.length; k += 2) {
            const o = list[k], c = list[k + 1];
            if (text[o] !== '"' && text[c] !== '"') continue;
            const inner = text.slice(o + 1, c);
            if (!faLetter.test(inner) || inner.length > 1500 || (inner.match(/\n/g) ?? []).length > 6) continue;
            if (!inner.trim() || /[|[\]{}]/.test(inner)) continue;
            // already inside «…» on its line: a quotation within a quotation keeps its marks
            if (text[o] === '"' && guillemetDepth(text, o) > 0) continue;
            if (text[o] === '"') pairs.set(o, c);
            if (text[c] === '"') pairs.set(c, o);
        }
    };
    const blockRe = /\n[ \t]*\n/g;
    const bounds: Array<[number, number]> = [];
    let from = 0, bm: RegExpExecArray | null;
    while ((bm = blockRe.exec(text)) !== null) { bounds.push([from, bm.index]); from = bm.index + bm[0].length; }
    bounds.push([from, text.length]);
    for (const [bs, be] of bounds) {
        const block = text.slice(bs, be);
        if (!block.includes('"')) continue;
        // not quotation marks: a run «""», an escaped «\"», and the marks of a line with an HTML attribute («="»)
        // (the line's «="» looked for once per line, not once per mark: 1.6.18)
        let attrLine = false;
        const skip = (i: number) => text[i - 1] === "\\" || text[i - 1] === '"' || text[i + 1] === '"' || attrLine;
        // a guillemet without its partner in the paragraph counts too: the writer may have fixed one end already
        const lone = new Set<number>();
        const stack: number[] = [];
        for (let i = bs; i < be; i++) {
            if (text[i] === "«") stack.push(i);
            else if (text[i] === "»") { if (stack.length) stack.pop(); else lone.add(i); }
        }
        for (const i of stack) lone.add(i);
        // first each line on its own (as before 1.6.8): a line whose marks pair up keeps its pairs; the marks
        // of the lines that do not are then paired across lines, in order
        const pool: number[] = [];
        let ls = bs;
        while (ls <= be) {
            let le = text.indexOf("\n", ls);
            if (le < 0 || le > be) le = be;
            const marks: number[] = [];
            attrLine = text.slice(ls, le).includes('="');
            for (let i = ls; i < le; i++) if ((text[i] === '"' && !skip(i)) || lone.has(i)) marks.push(i);
            // a line's own pairs are the one-line check's (as before 1.6.8); a line with an odd number of «"» leaves
            // one mark for a partner on another line: its first if that one closes (it ends a word and a space or a
            // mark follows), else its last; a guillemet left over from elsewhere joins too
            const raw = marks.filter((i) => text[i] === '"');
            // doubtful marks (a tanvin typed as «"», an inch mark) are set aside only when the line's count is odd
            const mine = raw.length % 2 === 1 ? raw.filter((i) => !maybe(i)) : raw;
            const hasLone = marks.some((i) => text[i] !== '"');
            if (hasLone && marks.some((i) => text[i] === '"')) {
                // «"» and a guillemet without its partner on one line («بهترین بازی‌ها" …): the one-line checks' case
            } else if (mine.length % 2 === 1) {
                const f = mine[0];
                const closes = !/\s/.test(text[f - 1] ?? " ") && f !== ls && /^(?:[\s)\]}.،؛:!؟?,;(]|$)/.test(text.slice(f + 1, f + 2));
                const cand = closes ? f : mine[mine.length - 1];
                // not a mark right after «ا» (a tanvin typed as «"»: «واقعا"‌حسابی»، «عموما"کتب»)
                if (!/ا\u064B?$/.test(text.slice(cand - 2, cand))) pool.push(cand);
            }
            if (!marks.some((i) => text[i] === '"')) pool.push(...marks);
            ls = le + 1;
        }
        pool.sort((a, b) => a - b);
        if (pool.some((i) => text[i] === '"')) {
            const across = order(pool);
            // only pairs that run over a line break (the rest is the one-line check's), and only where the opening
            // mark does not look like a closing one (it ends a word and a space or a mark follows) and the closing
            // mark does not look like an opening one (a space or the line start before it, a letter after it)
            const looksClosing = (i: number) => text[i] === "»" || (text[i] === '"' && !/\s/.test(text[i - 1] ?? "\n") && /^(?:[\s)\]}.،؛:!؟?,;]|$)/.test(text.slice(i + 1, i + 2)));
            const looksOpening = (i: number) => text[i] === "«" || (text[i] === '"' && /[\s(\[{]/.test(text[i - 1] ?? "\n") && /[^\s.،؛:!؟?,;)\]}]/.test(text[i + 1] ?? " "));
            if (across) {
                const keep: number[] = [];
                for (let k = 0; k + 1 < across.length; k += 2) {
                    const o = across[k], c = across[k + 1];
                    if (!text.slice(o, c).includes("\n") || looksClosing(o) || looksOpening(c)) continue;
                    keep.push(o, c);
                }
                take(keep);
            }
        }
    }
    PAIRS_CACHE.text = text;
    PAIRS_CACHE.pairs = pairs;
    return pairs;
}
/** The fix for one paired «"» at `at`: [start, end, replacement] in the whole text, spaces put right. */
export function straightQuoteFix(text: string, at: number): [number, number, string] | null {
    const partner = straightQuotePairs(text).get(at);
    if (partner === undefined) return null;
    guillemetDepth(text, at); // (its line's bounds, kept for the next mark)
    const lineStart = depthLine!.a;
    const lineEnd = depthLine!.b;
    if (partner > at) {
        // opening: «… "سلام» / «…" سلام» → «… «سلام»: one space before (none at a line start or after a bracket), none after
        let e = at + 1;
        while (e < lineEnd && text[e] === " ") e++;
        const before = text[at - 1];
        const space = at > lineStart && !/[\s(\[{«‌]/.test(before ?? "") ? " " : "";
        return [at, e, space + "«"];
    }
    // closing: «سلام "» / «سلام"و» → «سلام» و»: none before, one after unless a mark, a suffix or the line end follows
    let s = at;
    while (s > lineStart && text[s - 1] === " " && s - 1 > partner) s--;
    const rest = text.slice(at + 1, lineEnd);
    const space = rest !== "" && !/^[\s.،؛:!؟?,;)\]}»…\-–—\u200c\u200e\u200f]/.test(rest) && !/^(?:ی|یی|ئی|ها|های|هایی|ای|اش|ام|ات|ان)(?![\u0600-\u06FF])/.test(rest) ? " " : "";
    return [s, at + 1, "»" + space];
}

export default createPatternRule<Options>((options) => {
    const on = (k: keyof Options) => options[k] !== false;
    const checks: Array<{ pattern: RegExp; check: (m: RegExpExecArray) => PatternResult | null }> = [];

    if (on("marks")) {
        checks.push({
            // «,» «;» «?» after a Persian letter or closing mark, not between digits («1,000»)
            // (spaces before it go too: «سلام ,» → «سلام،»)
            pattern: new RegExp(`(?<=[${FA}»)\\]}]) *([,;?])(?![0-9۰-۹])`, "g"),
            check: (m) => {
                if (inForeignToken(m.input, m.index + m[0].length - 1)) return null;
                const fa = ({ ",": "،", ";": "؛", "?": "؟" } as Record<string, string>)[m[1]];
                return { message: `در متن فارسی «${fa}» به کار می‌رود، نه «${m[1]}»`, replacement: fa, source: SOURCE };
            }
        });
    }

    if (on("quotes")) {
        checks.push({
            // a pair of English quotes around Persian text, on one line
            pattern: new RegExp(`(''|"|“|'|\`\`|\`)([^"“”'\`\\n]*${FA_LETTER}[^"“”'\`\\n]*?)(''|"|”|'|\`\`|\`)`, "g"),
            check: (m) => {
                const [, open, inner, close] = m;
                // same kind of quote on both sides (“…” is a pair)
                if (!(open === close || (open === "“" && close === "”"))) return null;
                if (m.input[m.index - 1] === "=") return null; // an HTML attribute: title="…"
                // part of a longer run of quotes (wiki markup), or too long to be a quotation
                if (/['"`]/.test(m.input[m.index - 1] ?? "") || /['"`]/.test(m.input[m.index + m[0].length] ?? "")) return null;
                if (inner.length > 200) return null;
                // an opening quote starts a word and a closing one ends it: «"که اساساً» opens, not closes
                const before = m.input[m.index - 1] ?? " ";
                const after = m.input[m.index + m[0].length] ?? " ";
                let lead = "", trail = "";
                const spacedRight = /[\s(\[{:،؛]/.test(before) && !(/^\s/.test(inner) && open !== "''") && !(/\s$/.test(inner) && open !== "''")
                    && /[\s)\]}.،؛:!؟?,;]/.test(after);
                if (!spacedRight) {
                    // 1.6.5: «اینکه" برو … میخوره" کاشف», «گفت" برو "و رفت»: straight double quotes typed against
                    // the word on the wrong side. On a line whose «"» pair up, the 1st, 3rd… open and the 2nd,
                    // 4th… close, whatever the spaces say: the pair becomes «…» with the spaces put right.
                    if (open !== '"') return null;
                    // (what the line says is found once per line, 1.6.18)
                    const L = quoteFacts(m.input, m.index);
                    const ls = L.a;
                    const le = L.b < m.input.length ? L.b : -1;
                    if (!L.even) return null;
                    if (L.before[m.index - ls] % 2 !== 0) return null;
                    if (!inner.trim() || /^\s*$/.test(inner)) return null;
                    // not a «"» that is something else (measured on Wikipedia and the blogs): a tanvin typed as «"»
                    // («حتما"»، «معمولا"»), an escaped one («\"»), an inch or ditto mark («۵"»), wiki markup inside
                    // («|بندانگشتی|»، «[[…»), or narration between two quotations that ends in «:» («."دانشجو گفت: "…»)
                    if (L.other) return null;
                    if (/[|[\]{}]/.test(inner) || /:\s*$/.test(inner)) return null;
                    // more than one pair on the line: only when no two marks in a row look like openers or like closers
                    // (one quotation inside another: «… "کانال‌ها … زیاد "رودخانه‌ها … " … "»)
                    if (L.nested) return null;
                    lead = /[\s(\[{]/.test(before) || m.index === ls ? "" : " ";
                    // (a suffix or a ZWNJ after the closing mark stays attached: «"رسا"ی دلواپسان» → «رسا»ی)
                    const rest = m.input.slice(m.index + m[0].length);
                    trail = /[\s)\]}.،؛:!؟?,;\u200c\u200e\u200f]/.test(after) || m.index + m[0].length >= (le < 0 ? m.input.length : le) || /^(?:ی|یی|ئی|ها|های|هایی|ه|ای|اش|ام|ات|ان)(?![\u0600-\u06FF])/.test(rest) ? "" : " ";
                }
                // a single «'» is also an apostrophe: only short, all-Persian quotations
                if (open === "'" && (inner.length > 40 || /[A-Za-z]/.test(inner))) return null;
                if (inForeignToken(m.input, m.index) && !/[؀-ۿ]/.test(inner)) return null;
                // a quotation inside «…» keeps its own marks: «او گفت “نه”»
                if (m.input[m.index] !== "\n" && guillemetDepth(m.input, m.index) > 0) return null;
                return { message: "در متن فارسی گیومۀ فارسی «» به کار می‌رود", replacement: `${lead}«${inner.trim()}»${trail}`, source: SOURCE };
            }
        });
    }

    if (on("quotes")) {
        checks.push({
            // 1.6.8: every paired «"» (straightQuotePairs), each mark its own fix
            pattern: /"/g,
            check: (m) => {
                const base = strStart();
                const fix = straightQuoteFix(documentText(), base + m.index);
                if (!fix) return null;
                const [fs, fe, replacement] = fix;
                return { message: "در متن فارسی گیومۀ فارسی «» به کار می‌رود", replacement, start: 0, end: 1, fixStart: fs - base - m.index, fixEnd: fe - base - m.index, source: SOURCE };
            }
        });
    }

    if (on("quotes")) {
        checks.push({
            // «((…))»، «<<…>>» used as quotation marks
            pattern: new RegExp(`\\(\\(([^()\\n]*${FA_LETTER}[^()\\n]*)\\)\\)|<<([^<>\\n]*${FA_LETTER}[^<>\\n]*)>>`, "g"),
            check: (m) => ({
                message: "«(( ))» و «<< >>» گیومه نیستند؛ گیومۀ فارسی «» به کار می‌رود",
                replacement: `«${(m[1] ?? m[2]).trim()}»`,
                source: SOURCE
            })
        });
    }

    if (on("pairs")) {
        checks.push({
            // reported on the mark itself; the suggestion closes (or opens) it in its sentence
            pattern: /[«»()\[\]]/g,
            check: (m) => {
                if (!persianContext(m.input, m.index) || !unmatchedAt(m.input, m.index)) return null;
                const c = m[0];
                // 1.6.8: a quotation that runs over a line break inside a paragraph is closed on a later line
                if ((c === "«" || c === "»" || c === "(" || c === ")") && guillemetAcrossLines(documentText(), strStart() + m.index)) return null;
                // a guillemet typed backwards, or one the guillemet check asks about (1.5.2): that check's
                if (c === "«" || c === "»") {
                    const line = quoteLine(m.input, m.index);
                    if (line.kind === "mirrored") return null;
                    // «» :»»تسلیم…»»: two or more guillemets without a pair on a line; no telling which go (1.6.1)
                    // (counted once per line: 1.6.18)
                    line.lone ??= line.quotes.filter((q) => unmatchedAt(m.input, q)).length;
                    if (line.lone >= 2) return null;
                    const t = m.input;
                    const i = m.index;
                    const inner = c === "«" ? t[i + 1] === " " : t[i - 1] === " ";
                    const outer = c === "«" ? t[i - 1] : t[i + 1];
                    if (line.kind === "unclear" && inner && outer && !/\s/.test(outer)) return null;
                }
                const open = OPEN[c] !== undefined;
                const message = open ? `«${c}» باز شده و بسته نشده است` : `«${c}» بسته شده ولی باز نشده است`;
                const text = m.input;
                if (open) {
                    // close at the end of the line, before a final «. ! ؟»; a quotation that is a
                    // whole sentence («او گفت: «می‌آیم.»») takes the final mark inside
                    let e = text.indexOf("\n", m.index);
                    if (e < 0) e = text.length;
                    while (e > m.index + 1 && /\s/.test(text[e - 1])) e--;
                    const before = text.slice(text.lastIndexOf("\n", m.index - 1) + 1, m.index).trimEnd();
                    const wholeSentence = c === "«" && (before === "" || /[:.!؟]$/.test(before));
                    if (!wholeSentence) while (e > m.index + 1 && /[.!؟…]/.test(text[e - 1])) e--;
                    if (e <= m.index + 1) return { message, fix: false, source: SOURCE };
                    const close = OPEN[c];
                    return { message, replacement: close, fixStart: e - m.index, fixEnd: e - m.index, fix: false, source: SOURCE };
                }
                // a closing mark without its opening: open it where its sentence starts, or drop it
                const lineStart = text.lastIndexOf("\n", m.index - 1) + 1;
                const head = text.slice(lineStart, m.index);
                const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("؟ "), head.lastIndexOf(": "));
                let s0 = lineStart + (cut >= 0 ? cut + 2 : 0);
                while (s0 < m.index && /\s/.test(text[s0])) s0++;
                const opening = CLOSE[c];
                if (s0 >= m.index) return { message, replacement: "", fix: false, source: SOURCE };
                return { message, replacement: opening, fixStart: s0 - m.index, fixEnd: s0 - m.index, fix: false, source: SOURCE };
            }
        });
        checks.push({
            // «(… (…) …)»: an explanation inside brackets goes in square brackets
            pattern: new RegExp(`\\(([^()\\n]*)\\(([^()\\n]*${FA_LETTER}[^()\\n]*)\\)([^()\\n]*)\\)`, "g"),
            check: (m) => {
                if (!persianContext(m.input, m.index) || !new RegExp(FA_LETTER).test(m[1] + m[3])) return null;
                const start = 1 + m[1].length; // relative to the match
                return {
                    message: `پرانتز درون پرانتز خوانا نیست؛ توضیحِ درون کمانک در قلاب می‌آید: «[${m[2]}]»`,
                    replacement: `[${m[2]}]`,
                    fix: false,
                    start,
                    end: start + m[2].length + 2,
                    source: SOURCE
                };
            }
        });
    }

    if (on("ellipsis")) {
        checks.push({
            // «. . .»: three dots with spaces between them are the ellipsis too (1.6.1: «کنیم؟ . . .» went
            // round in circles between «space before a mark» and «two marks in a row»)
            pattern: / *\.(?: \.){2,}(?! *\.)/g,
            check: (m) => {
                if (!persianContext(m.input, m.index) || inForeignToken(m.input, m.index + m[0].length - 1)) return null;
                const message = "سه‌نقطه یک نویسه است («…») و بی‌فاصله به کلمۀ پیش از خود می‌چسبد";
                const glued = new RegExp(`^${FA_LETTER}`).test(m.input.slice(m.index + m[0].length));
                return { message, replacement: glued ? "… " : "…", source: SOURCE };
            }
        });
        checks.push({
            pattern: / *\.{3,}|(?<=\S) +…/g,
            check: (m) => {
                if (!persianContext(m.input, m.index) || inForeignToken(m.input, m.index + m[0].length - 1)) return null;
                // «(ماده…، …، ……)»: after a comma the «…» stands for words left out and keeps its space (1.23.0)
                if (!m[0].includes(".") && /[،؛:]/.test(m.input[m.index - 1] ?? "")) return null;
                const message = "سه‌نقطه یک نویسه است («…») و بی‌فاصله به کلمۀ پیش از خود می‌چسبد";
                // after a dash («— ...آره»، «او — ... که»), not after a word: the dash keeps its space
                // (the dialogue dash: one space after it), only the dots become «…» (1.5.1)
                const lineBefore = m.input.slice(m.input.lastIndexOf("\n", m.index - 1) + 1, m.index);
                if (/(?:^|\s)[—–ـ-]+\s*$/.test(lineBefore + m[0].match(/^ */)![0])) {
                    if (!m[0].includes(".")) return null;
                    const lead = m[0].match(/^ */)![0].length;
                    return { message, replacement: "…", start: lead, source: SOURCE };
                }
                // «آمد...دیوارها»: and a space after it, before the next word
                const glued = new RegExp(`^${FA_LETTER}`).test(m.input.slice(m.index + m[0].length)) && m.index > 0 && /\S/.test(m.input[m.index - 1]);
                return { message, replacement: glued ? "… " : "…", source: SOURCE };
            }
        });
        checks.push({
            // «می‌گیری.. دنیا»: two dots are a full stop typed twice, or a short ellipsis (1.5.2). Red
            // with «.», and «…» as a second button (not in URLs, numbers «1..5» or Latin)
            pattern: new RegExp(`(?<=${FA_LETTER}|[»)]) *\\.\\.(?!\\.)(?<!\\.\\.\\.)`, "g"),
            check: (m) => {
                if (!persianContext(m.input, m.index) || inForeignToken(m.input, m.index + m[0].length - 1)) return null;
                const after = m.input.slice(m.index + m[0].length);
                const sp = new RegExp(`^${FA_LETTER}|^«`).test(after) ? " " : "";
                // «..!»، «..؟»: the mark after it ends the sentence; the dots go, or become «…»
                if (/^ *[!؟?]/.test(after)) {
                    return { message: "دو نقطه پشت سر هم نشانه نیست: «!/؟» کافی است، یا سه‌نقطه «…»", replacement: "", alternatives: ["…"], source: SOURCE };
                }
                // «یک..دو..سه»: between two words with no space, a pause («…») as likely as a full stop: the
                // writer's choice, the ellipsis first (1.6.1; red before)
                if (sp && m[0][0] === "." && /\S/.test(m.input[m.index - 1] ?? " ")) {
                    return { message: "دو نقطه پشت سر هم نشانه نیست: سه‌نقطه «…» یا نقطه «.»", replacement: "…" + sp, alternatives: ["." + sp], fix: false, source: SOURCE };
                }
                return {
                    message: "دو نقطه پشت سر هم نشانه نیست: نقطه «.» یا سه‌نقطه «…»",
                    replacement: "." + sp,
                    alternatives: ["…" + sp],
                    source: SOURCE
                };
            }
        });
        checks.push({
            // «آمد…دیوارها»: the ellipsis ends the word before it; a space before the next one
            pattern: new RegExp(`(?<=${FA_LETTER}|[»)])…(?=${FA_LETTER}|«)`, "g"),
            check: (m) => (persianContext(m.input, m.index) ? { message: "پس از سه‌نقطه یک فاصله می‌آید", replacement: "… ", source: SOURCE } : null)
        });
    }

    if (on("repeated")) {
        checks.push({
            pattern: /[!?؟]{2,}/g,
            check: (m) => {
                if (!persianContext(m.input, m.index)) return null;
                const q = /[?؟]/.test(m[0]);
                const e = m[0].includes("!");
                const fixed = q && e ? "؟!" : q ? "؟" : "!";
                if (fixed === m[0]) return null;
                // «!؟»، «؟!!»، «?!»: a question with surprise is «؟!» (1.6.0: made with the typing fixes)
                if (fixed === "؟!") return { message: "پرسش همراه با تعجب: «؟!»", replacement: fixed, source: SOURCE };
                return { message: `نشانه‌های تکراری: «${fixed}» کافی است`, replacement: fixed, source: SOURCE };
            }
        });
    }

    if (on("repeated")) {
        const STRENGTH: Record<string, number> = { "؟": 5, "!": 5, ":": 4, ".": 3, "؛": 2, "،": 1 };
        checks.push({
            // two different marks in a row: «هستند،:» → «هستند:»، «.،» → «.»، «؛.» → «.»، «؟،» → «؟»
            // (not «؟!», not «...»/«…», not the dot of an abbreviation «ق.م.»، not between digits)
            pattern: /(?<![.])([،؛:.؟!])( *)([،؛:.؟!])(?![.])/g,
            check: (m) => {
                const [, a, , b] = m;
                if (!persianContext(m.input, m.index)) return null;
                if (a === b && a !== "،" && a !== "؛" && a !== ":") return null; // «!!»، «؟؟»: the next check
                if (/[؟!]/.test(a) && /[؟!]/.test(b)) return null; // «؟!»
                // (the two letters before it are all these look at)
                const prev = m.input.slice(Math.max(0, m.index - 2), m.index);
                if (a === "." && /(?:^|[\s.])\S$/.test(prev)) return null; // «ق.م.،»
                if (/[0-9۰-۹]$/.test(prev) && /^[0-9۰-۹]/.test(m.input.slice(m.index + m[0].length))) return null;
                if (inForeignToken(m.input, m.index)) return null;
                const keep = STRENGTH[b] >= STRENGTH[a] ? b : a;
                const dropsComma = (keep === a ? b : a) === "،";
                // «نه؟ .راستش» → «نه؟ راستش»: the space the next word needs after the mark comes with it (1.5.1)
                const space = new RegExp(`^${FA_LETTER}`).test(m.input.slice(m.index + m[0].length)) ? " " : "";
                return {
                    message: dropsComma ? `ویرگول پیش یا پس از نشانۀ دیگر نمی‌آید: «${keep}» کافی است` : `دو نشانه پشت سر هم: «${keep}» کافی است`,
                    replacement: keep + space,
                    source: SOURCE
                };
            }
        });
        checks.push({
            // «…متعجبم؛» at the end of a paragraph: a semicolon does not end one
            pattern: /؛(?=[ \t]*(?:\n|$))/g,
            check: (m) =>
                persianContext(m.input, m.index)
                    ? {
                          message: "نقطه‌ویرگول بند را تمام نمی‌کند: «.»؛ اگر فهرست یا توضیحی در پی است، «:»",
                          replacement: ".",
                          alternatives: [":"],
                          fix: false,
                          source: SOURCE
                      }
                    : null
        });
    }

    if (on("spacing")) {
        checks.push(
            {
                // a word run into an opening parenthesis: «کارشناسی(بجز موارد…)» → «کارشناسی (بجز موارد…)» (1.23.0, the
                // long-text test: five of five missed). Only an aside of two words at least, closed on its line: «کتاب(ها)»،
                // «علی(ع)»، «فساد(۱)» (a suffix, an honorific, a note's number) are written that way on purpose.
                pattern: new RegExp(`(?<=${FA_LETTER})\\((?=([^()\\n]{4,})\\))`, "g"),
                check: (m) => {
                    const inside = m[1];
                    if (!new RegExp(FA_LETTER).test(inside) || !/\S\s+\S/.test(inside.trim())) return null;
                    if (inForeignToken(m.input, m.index - 1)) return null;
                    return { message: "پیش از پرانتزِ باز یک فاصله می‌آید", replacement: " (", source: SOURCE };
                }
            },
            {
                // space before a mark: «سلام ،» → «سلام،»
                // (closing brackets are the next check's; «...» is the ellipsis check's)
                // (not before a dot that starts a Latin token: «دامنۀ .gt»، «فایل .pdf»)
                pattern: new RegExp(`(?<=[${FA}»)\\]…!؟]) +(?=(?:[،؛:!؟…]|\\.(?![.A-Za-z]| \\.))(?![0-9۰-۹]))`, "g"),
                check: (m) => {
                    if (inForeignToken(m.input, m.index - 1)) return null;
                    // «:)»، «;(»: a smiley, not a colon
                    if (/^[:;][()DP]/.test(m.input.slice(m.index + m[0].length, m.index + m[0].length + 2))) return null;
                    // «(ماده…، …، ……)»: a «…» after a comma stands for words left out, a list item of its own (1.23.0)
                    if (/[،؛:]/.test(m.input[m.index - 1]) && m.input[m.index + m[0].length] === "…") return null;
                    return { message: "پیش از نشانه فاصله نمی‌آید", replacement: "", source: SOURCE };
                }
            },
            {
                // no space after a mark before a Persian letter: «سلام،جهان» → «سلام، جهان»، «افتاد:خانه» → «افتاد: خانه»
                // (letters on both sides: never «۱۲:۳۰»، «http:»، «::»)
                pattern: new RegExp(`(?<=${FA_LETTER})([،؛!؟:])(?=${FA_LETTER}|«)`, "g"),
                check: (m) => ({ message: "پس از نشانه یک فاصله می‌آید", replacement: m[1] + " ", source: SOURCE })
            },
            {
                // no space after a period between two words: «است.این» → «است. این»
                // (abbreviations stay: «ه.ق»، «ق.م»، «ج.ا.ا»)
                pattern: new RegExp(`(?<=${FA_LETTER})\\.(?=${FA_LETTER})`, "g"),
                check: (m) => {
                    const before = tail(m.input, m.index, /[^\s.]/).match(/[^\s.]*$/)![0];
                    const after = m.input.slice(m.index + 1).match(/^[^\s.]*/)![0];
                    // an earlier dot in the same token: an abbreviation («ج.ا.ا»): the letter before `before` is a dot
                    // (1.6.18: not the whole token again for each dot)
                    const dotBefore = m.input[m.index - before.length - 1] === ".";
                    if (before.length < 2 || after.length < 2 || dotBefore) return null;
                    // a dot inside one word («می.شود»، «گروه.های»): the spelling rule's (1.19.0)
                    const la = before.match(/[\p{L}\u200c]+$/u)?.[0] ?? "";
                    const lb = after.match(/^[\p{L}\u200c]+/u)?.[0] ?? "";
                    if (la.length >= 2 && lb.length >= 2 && !/^\.\p{L}/u.test(m.input.slice(m.index + 1 + lb.length)) && dotInWord(la, lb)) return null;
                    return { message: "پس از نقطه یک فاصله می‌آید", replacement: ". ", source: SOURCE };
                }
            },
            {
                // spaces inside brackets: «( متن )» → «(متن)»; the space goes outside if a word is
                // glued there («فلک )حتی» → «فلک) حتی») — guillemets are the next check's
                pattern: new RegExp(`([(\\[{]) +(?=\\S)|(?<=\\S) +([)\\]}])`, "g"),
                check: (m) => {
                    if (!persianContext(m.input, m.index)) return null;
                    const t = m.input;
                    const end = m.index + m[0].length;
                    const replacement = m[1]
                        ? (m.index > 0 && /[\p{L}\p{N}]/u.test(t[m.index - 1]) ? " " : "") + m[1]
                        : m[2] + (end < t.length && /[\p{L}\p{N}«(]/u.test(t[end]) ? " " : "");
                    return { message: "داخل پرانتز و گیومه، کنار نشانه فاصله نمی‌آید", replacement, source: SOURCE };
                }
            },
            {
                // guillemets: a space on the inner side, or the pair typed backwards (quoteLine above)
                pattern: /[«»]/g,
                check: (m) => {
                    if (!persianContext(m.input, m.index)) return null;
                    const t = m.input;
                    const i = m.index;
                    const line = quoteLine(t, i);
                    const k = line.quotes.indexOf(i);
                    const at = (f: { from: number; to: number; text: string }) => ({ start: f.from - i, end: f.to - i, replacement: f.text });
                    const spaceInside = (g: string) => (g === "«" ? t[i + 1] === " " : t[i - 1] === " ");
                    if (line.kind === "mirrored") {
                        const g = t[i] === "«" ? "»" : "«";
                        const f = quoteFix(t, i, g);
                        return { message: "گیومه‌ها وارونه تایپ شده‌اند: گیومۀ باز «، گیومۀ بسته »", ...at(f), source: SOURCE };
                    }
                    if (line.kind === "ok") {
                        if (!spaceInside(t[i])) return null;
                        const f = quoteFix(t, i, t[i]);
                        if (t.slice(f.from, f.to) === f.text) return null;
                        return { message: "داخل پرانتز و گیومه، کنار نشانه فاصله نمی‌آید", ...at(f), source: SOURCE };
                    }
                    // unclear: a quote with a space inside and a word on its other side may be either
                    if (!spaceInside(t[i])) return null;
                    const other = t[i] === "«" ? "»" : "«";
                    const otherSide = t[i] === "«" ? t[i - 1] : t[i + 1];
                    const keep = quoteFix(t, i, t[i]);
                    if (!otherSide || /\s/.test(otherSide)) {
                        if (t.slice(keep.from, keep.to) === keep.text) return null;
                        return { message: "داخل پرانتز و گیومه، کنار نشانه فاصله نمی‌آید", ...at(keep), source: SOURCE };
                    }
                    const flip = quoteFix(t, i, other);
                    // the likelier first: flipped only if that, and not the glyph as typed, pairs up the line
                    const cs = line.quotes.map((j) => t[j]);
                    const flipped = cs.map((c, j) => (j === k ? other : c));
                    const keepFirst = !(balanced(flipped) && !balanced(cs));
                    const [a, b] = keepFirst ? [keep, flip] : [flip, keep];
                    const w0 = t.slice(0, a.from).match(/[\p{L}\u200c]*$/u)![0];
                    const w1 = t.slice(a.to).match(/^[\p{L}\u200c]*/u)![0];
                    const show = (f: { text: string }) => `${w0}${f.text}${w1}`;
                    return {
                        message: `گیومه یا جای فاصله‌اش اشتباه است یا خودش وارونه تایپ شده: «${show(a)}» یا «${show(b)}»`,
                        start: a.from - i,
                        end: a.to - i,
                        replacement: a.text,
                        alternatives: [b.text],
                        fix: false,
                        source: SOURCE
                    };
                }
            },
            {
                // 1.9.0: a word glued to a guillemet on a line whose «» pair up as typed: «"خیر"گفت» → «خیر» گفت،
                // «بودکه«خیر»» → «بودکه «خیر»». Not a suffix after the closing one («رسا»ی، «کتاب»ها، «خانه»اش: the
                // book's «"ها"ی غیرملفوظ»، ص ۴۸); «را» is a word of its own (ص ۳۴: «"خیر" را»).
                pattern: new RegExp(`(?<=${FA_LETTER})«|»(?=${FA_LETTER})`, "g"),
                check: (m) => {
                    if (!persianContext(m.input, m.index)) return null;
                    const t = m.input;
                    const i = m.index;
                    if (quoteLine(t, i).kind !== "ok") return null;
                    // a space inside the pair as well («خیر »گفت»): the check above moves it out, one card
                    if (t[i] === "»" ? /\s/.test(t[i - 1] ?? "") : /\s/.test(t[i + 1] ?? "")) return null;
                    // a quote that does not look the way it is typed («بهتر،»اوانجلیکال»، «کتاب«.»): maybe the other glyph, not a space
                    if (t[i] === "»" ? /^[،؛,;:(\[«—–-]?$/.test(t[i - 1] ?? "") : /^[.،؛:!؟…)\]»]?$/.test(t[i + 1] ?? "")) return null;
                    if (t[i] === "»") {
                        // (the Arabic «ي، ى، ك» read as Persian: «»هایى»)
                        const next = t.slice(i + 1).match(FA_WORD_START)![0].replace(/[يى]/g, "ی").replace(/ك/g, "ک");
                        if (QUOTE_SUFFIX.test(next)) return null;
                        return { message: "پس از گیومۀ بسته یک فاصله می‌آید", start: 0, end: 1, replacement: "» ", source: SOURCE };
                    }
                    return { message: "پیش از گیومۀ باز یک فاصله می‌آید", start: 0, end: 1, replacement: " «", source: SOURCE };
                }
            },
            {
                // spaces at the end of a line (not at the end of a text node: in Markdown a
                // node ends before a link or emphasis, and that space is real)
                pattern: /(?<=\S)[ \t]+(?=\n)/g,
                check: (m) => (persianContext(m.input, m.index) ? { message: "فاصلۀ اضافه در پایان سطر", replacement: "", source: SOURCE } : null)
            },
            {
                // several spaces between words
                pattern: /(?<=\S) {2,}(?=\S)/g,
                check: (m) => {
                    if (!persianContext(m.input, m.index)) return null;
                    // a table or aligned columns: the spaces are layout
                    const lineStart = m.input.lastIndexOf("\n", m.index) + 1;
                    const lineEnd = m.input.indexOf("\n", m.index);
                    const line = m.input.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
                    if (line.includes("|") || line.includes("\t") || / {4,}/.test(line)) return null;
                    return { message: "بین دو کلمه یک فاصله کافی است", replacement: " ", source: SOURCE };
                }
            }
        );
    }

    if (on("spacing")) {
        let placesText = "";
        let places = new Map<number, string>();
        const WHAT: Record<string, string> = { unit: "عدد و واحدش", citation: "نشانۀ ارجاع و شماره‌اش", date: "روز و ماه" };
        checks.push({
            // a no-break space where the two sides must stay on one line (1.4.0): «۲۰ درصد»، «ص ۲۳۹»، «۲۵ مهر ۱۴۰۳»
            pattern: new RegExp(`(?<=[0-9۰-۹٠-٩]|(?<![${LETTERS}])(?:${CITATIONS.join("|")}))[ \u00A0]+(?=[${LETTERS}0-9۰-۹٠-٩])`, "g"),
            check: (m) => {
                if (m.input !== placesText) {
                    placesText = m.input;
                    places = new Map(nbspPlaces(m.input).map((p) => [p.at, p.what]));
                }
                const what = places.get(m.index);
                if (!what || m[0] === "\u00A0") return null;
                // a recommendation, not an error (1.14.0, the owner: «۵ ساعت» red was too much): blue, never made silently
                return { message: `میان ${WHAT[what]} فاصلۀ نشکن می‌آید تا در دو سطر نیفتند`, replacement: "\u00A0", fix: false, kind: "suggestion", source: SOURCE };
            }
        });
    }

    if (on("spacing")) {
        const glued = (m: RegExpExecArray): PatternResult | null => {
                const word = m[2];
                // «۳ـگیاه‌ها»: a numbering, the spelling rule's dash (1.16.0)
                if (word.startsWith("\u0640")) return null;
                // suffixes and number compounds the book writes joined (ب-۱۰، ص ۶۵: «۴۷سالگی»):
                // «۵م»، «۲۰امین»، «۳تایی»، «۵ساله»، «۴۷سالگی»، «۷۵درصدی»، «۵گانه»; one letter: «۱۳۰۰ق»، «۲۰۰۰م».
                // The compounds are the «numbers» rule's own list: the book wins, never a ping-pong.
                if (word.length <= 1 || /^(ام|امین|امی|مین|ین|ها|های|تا|تایی|ای|یی|ی)$/.test(word)) return null;
                if (joinsNumber(word)) return null;
                // an adjective made with the number, a known word + «ی/ه» («۵کیلویی»، «۴کاناله»): the book joins these
                // («۵ساله»، «۷۵درصدی»، ص ۶۵), so no space is asked for (1.6.1; a blue suggestion before). A noun
                // («۳۹دقیقه»، «۲۶۶مدرسه») still gets its suggestion
                const adjective = /(ی|ه|گی)$/.test(word);
                if (adjective && !COMMON_NOUNS_P.has(word) && isKnown(word.replace(/(یی|ی|ه|گی)$/, ""))) return null;
                return {
                    message: "میان عدد و کلمۀ پس از آن یک فاصله می‌آید",
                    replacement: m[1] + (isUnit(word) ? "\u00A0" : " ") + word,
                    // a word in «ی/ه» may still be an adjective made with the number: only a suggestion
                    fix: adjective ? false : undefined,
                    kind: adjective ? "suggestion" : undefined,
                    source: SOURCE
                };
        };
        checks.push({
            // a number glued to the next word: «۵سال» → «۵ سال»
            // (Arabic-Indic digits «٠-٩» and «٪ ٫ ٬» sit inside «آ-ی»: they are not letters here)
            pattern: /(?<![A-Za-z0-9۰-۹٠-٩_\-/.:#])([0-9۰-۹]+)((?:(?![٠-٩٪٫٬٭])[آ-ی])(?:(?![٠-٩٪٫٬٭])[آ-ی\u200c])*)/g,
            check: glued
        });
        checks.push({
            // 1.6.17: a date glued to the next word, the same: «از تاریخ 1/8/90کلیهٔ» → «1/8/90 کلیهٔ»
            pattern: /(?<![A-Za-z0-9۰-۹٠-٩_\-/.:#])([0-9۰-۹]{1,4}\/[0-9۰-۹]{1,2}\/[0-9۰-۹]{1,4})((?:(?![٠-٩٪٫٬٭])[آ-ی])(?:(?![٠-٩٪٫٬٭])[آ-ی\u200c])*)/g,
            check: (m) => (isDate(m[1].split("/")) && persianContext(m.input, m.index) ? glued(m) : null)
        });
    }

    if (on("dashes")) {
        // the dash: «—» with one space on each side, between words (نگارش و ویرایش، سمیعی، ص ۲۳۹:
        // «یک روزِ تمام — اگر حاجت باشد، دو روز — برای انجام دادنِ این کار فرصت دارید»). Number
        // ranges («۴-۵»، «۱۳۹۰–۱۴۰۰»)، Latin compounds and a hyphen starting a line (a list) stay.
        const DASH = "خط تیره (—) میان دو واژه با یک فاصله از دو طرف نوشته می‌شود";
        const S_DASH = "نگارش و ویرایش، احمد سمیعی گیلانی، ص ۲۳۹";
        // a dash between Persian words, however it was typed: «--»، «-»، «–»، «ـ» with spaces, «—» with any spacing
        const SP = "[ \\u00A0]";
        const DASH_RE = new RegExp(`(?<=${FA_LETTER}[»)]?)(?:${SP}*[—–]${SP}*|${SP}+(?:-{1,3}|ـ)${SP}+)(?=[«(]?${FA_LETTER})`, "g");
        /**
         * The right form of the dash at `index` (since 1.4.0): «—» with a normal space outside and a
         * no-break space inside, so it stays with its phrase and never ends or starts a line alone.
         * The first of a pair opens (« —\u00A0»), the second closes («\u00A0— »); a dash alone opens.
         */
        // (the dashes of the last sentence are kept: each is found once, not once per dash; 1.6.18)
        let dashes: { text: string; a: number; b: number; order: Map<number, number> } | null = null;
        const dashForm = (text: string, index: number): string => {
            if (!(dashes && dashes.text === text && index >= dashes.a && index <= dashes.b)) {
                let a = index;
                while (a > 0 && !/[.!؟?\n]/.test(text[a - 1])) a--;
                let b = index;
                while (b < text.length && !/[.!؟?\n]/.test(text[b])) b++;
                const all = [...text.slice(a, b).matchAll(DASH_RE)].map((x) => a + x.index!);
                dashes = { text, a, b, order: new Map(all.map((p, i) => [p, i])) };
            }
            const i = dashes.order.get(index) ?? -1;
            return dashes.order.size >= 2 && i % 2 === 1 ? "\u00A0— " : " —\u00A0";
        };
        checks.push({
            // «تهران - مشهد»، «فرقه – حشاشیون»، «او ـ که»، «علی -- رضا»، «ساختمان—مثل»، «موزی–که»
            pattern: DASH_RE,
            check: (m) => {
                if (!persianContext(m.input, m.index)) return null;
                if (/ـ/.test(m[0])) {
                    // «بی ـ، می ـ»: a hyphen marking an affix, not a dash
                    const prev = wordsBack(m.input, m.index, 1)[0];
                    if (AFFIXES.has(prev)) return null;
                }
                const form = dashForm(m.input, m.index);
                if (m[0] === form) return null;
                return { message: DASH, replacement: form, source: S_DASH };
            }
        });
        checks.push(
            {
                // a dash starting a line of dialogue: «— سلام.» (a kashida or an en dash there too), one space after it.
                // Not before a closing mark (1.6.18: «—)» became «— )», which the bracket check takes back: on every keystroke)
                pattern: /^[ \t]*[—–ـ](?! )(?=[^\s)\]}»])|^[ \t]*[–ـ](?= )|^[ \t]*— {2,}(?![)\]}»])/gm,
                check: (m) => {
                    if (!persianContext(m.input, m.index)) return null;
                    const lead = m[0].match(/^[ \t]*/)![0];
                    return { message: "خط تیرۀ آغاز گفت‌وگو «—» است و یک فاصله پس از آن می‌آید", replacement: lead + "— ", end: m[0].length + (m.input.slice(m.index + m[0].length).match(/^ */)![0].length), source: S_DASH };
                }
            }
        );
    }

    if (on("digits")) {
        checks.push({
            pattern: /(?<=[۰-۹])%/g,
            check: () => ({ message: "نشانۀ درصد فارسی «٪» است", replacement: "٪", source: SOURCE })
        });
        checks.push({
            // a number: its separators (1.6.17, Persian Wikipedia's «٫» and «٬»), and Latin digits («3» ← «۳»)
            pattern: NUMBER_TOKEN,
            check: (m) => numberCheck(m.input, m.index, m[0])
        });
        checks.push({
            // a date written with «-» in Latin digits («2023-05-12» ← «۲۰۲۳-۰۵-۱۲»): the digit card, never a separator
            pattern: /(?<![0-9۰-۹٠-٩A-Za-z_\-/.,،٫٬:#%$={^+@\u200c])(?:[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}|[0-9]{1,2}-[0-9]{1,2}-[0-9]{4})(?![0-9۰-۹٠-٩A-Za-z_\-/$}]|[.,،٫٬:][0-9۰-۹A-Za-z])/g,
            check: (m) => {
                const parts = m[0].split("-");
                const [a, b, c] = parts.map(Number);
                const ok = parts[0].length === 4 ? b >= 1 && b <= 12 && c >= 1 && c <= 31 : a >= 1 && a <= 31 && b >= 1 && b <= 31;
                if (!ok || !numberContextOk(m.input, m.index, m[0])) return null;
                return latinDigitCard(toPersianDigits(m[0]));
            }
        });
    }

    // nothing inside a URL, an e-mail address or an HTML tag
    const guarded = checks.map(({ pattern, check }) => ({
        pattern,
        check: (m: RegExpExecArray) => (!m[0].startsWith("<<") && isProtected(m.input, m.index, m.index + m[0].length) ? null : check(m))
    }));
    return { source: SOURCE, checks: guarded };
});
