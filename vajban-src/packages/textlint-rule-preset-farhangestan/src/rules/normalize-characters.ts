/*
 * یکدست‌سازی نویسه‌ها
 *
 * این قاعده در دستور خط به‌صورت یک بند جدا نیامده، ولی پیش‌شرط همۀ قواعد
 * دیگر است: جدول ۱ و ۲ («نشانه‌های خطّ فارسی») فقط نشانه‌های فارسی را
 * فهرست می‌کند. نویسه‌های عربی، شکل‌های نمایشی، کشیده و نویسه‌های جهت‌نما
 * در میان کلمه، متن را برای جست‌وجو و پردازش خراب می‌کنند.
 *
 * - «ي» و «ى» عربی ← «ی» فارسی؛ «ك» عربی ← «ک» فارسی
 * - شکل‌های نمایشی (U+FB50–U+FDFF، U+FE70–U+FEFF) ← نویسۀ پایه
 * - کشیده (ـ) میان حروف ← حذف
 * - RLM/LRM میان دو حرف (به‌جای نیم‌فاصله) ← نیم‌فاصله
 * - ارقام عربی (٠–٩) ← ارقام فارسی (۰–۹)
 * - «ی» + همزۀ بالا (یٔ) ← «ئ»
 *
 * نقل‌قول عربی: در متن یا نقل‌قول عربی نویسه‌های عربی نباید خودکار فارسی
 * شوند. پس «ي/ك» در عبارتی که عربی به نظر می‌رسد (چند واژۀ «ال‌»دار، یا «ة»، تنوین، «ى») فقط پیشنهاد می‌شود.
 */
import { createPatternRule, visible } from "../util/pattern-rule";
import { LETTER, ZWNJ } from "../util/persian";
import { isKnown } from "../util/words";
import { verbForm } from "./mi-prefix";

export interface Options {
    /** Convert Arabic-Indic digits to Persian digits. Default: true. */
    digits?: boolean;
}

const SOURCE = "دستور خط، جدول‌های ۱ و ۲ (نشانه‌های خط فارسی)، ص ۲۹–۳۳";

const ARABIC_TO_PERSIAN: Record<string, string> = {
    "ي": "ی", // ي
    "ى": "ی", // ى
    "ك": "ک", // ك
    "ہ": "ه", // ہ
    "ە": "ه", // ە
    "ھ": "ه", // ھ
    "ے": "ی", // ے Urdu yeh barree
    "ۍ": "ی", // ۍ Pashto yeh
    "ڪ": "ک", // ڪ swash kaf
    "ۃ": "ة" // ۃ teh marbuta goal
};

/** Map a presentation-form character to its base letter(s) via NFKC. */
function basePresentationForm(ch: string): string {
    const base = ch.normalize("NFKC");
    return base
        .split("")
        .map((c) => ARABIC_TO_PERSIAN[c] ?? c)
        .join("");
}

/** What each foreign letter is, for the message. */
const FOREIGN: Record<string, string> = {
    "ي": "حرف عربی",
    "ى": "حرف عربی (الف مقصوره)",
    "ك": "حرف عربی",
    "ہ": "حرف اردو",
    "ە": "حرف کردی",
    "ھ": "حرف عربی (هاء دوچشم)",
    "ے": "حرف اردو",
    "ۍ": "حرف پشتو",
    "ڪ": "شکل دیگری از «ک»",
    "ۃ": "حرف اردو"
};

/** Persian words that start with «ال»: not a sign of Arabic. */
const PERSIAN_AL = new Set(["البته", "الان", "الآن", "الگو", "الگوی", "الماس", "الهام", "الف", "الزام", "الزامی", "الکترونیک", "الکترونیکی", "الوار", "الک", "الاغ", "الو", "الیاف", "الهی"]);

/** Persian words Arabic does not have: two in a phrase make it Persian whatever its letters. */
const PERSIAN_WORDS = new Set(["است", "را", "این", "برای", "یک", "که", "هم", "شد", "شده", "کرد", "کند", "کنند", "خود", "ها", "های", "بود", "نیست", "هست", "باشد", "شود", "اند", "می", "نمی", "آن", "شما", "ایشان", "اینکه", "چه", "کرده", "دارد", "نیز", "اگر", "ولی", "همه", "پس", "میشود", "میکند"]);

/**
 * Is the phrase around index Arabic? The phrase is the quotation it sits in,
 * else its sentence. Arabic: three words with the article «ال‌», or two plus a
 * letter or mark Persian does not write («ة»، «ى»، tanvin, «إ»).
 */
function arabicPhrase(text: string, index: number): boolean {
    const P = phrasesOf(text);
    const open = before(P.open, index);
    const close = after(P.close, index);
    let a: number;
    let b: number;
    if (open >= 0 && close > index && before(P.close, index) < open) {
        a = open + 1;
        b = close;
    } else {
        a = Math.max(0, before(P.starts, index) + 1);
        const end = after(P.ends, index);
        b = end >= 0 ? end : text.length;
    }
    const k = a + ":" + b;
    let r = P.answers.get(k);
    if (r === undefined) P.answers.set(k, (r = arabicText(text.slice(a, b))));
    return r;
}
/**
 * Where the guillemets and the marks that bound a phrase are in a text, found once per text, and each phrase's answer
 * (1.6.18: each «ي» or «ك» looked for them from its own place, and split its whole phrase again: quadratic in a long
 * paragraph of them).
 */
type Phrases = { text: string; open: number[]; close: number[]; starts: number[]; ends: number[]; answers: Map<string, boolean> };
let phrases: Phrases | null = null;
function phrasesOf(text: string): Phrases {
    if (phrases && phrases.text === text) return phrases;
    const P: Phrases = { text, open: [], close: [], starts: [], ends: [], answers: new Map() };
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === "«") P.open.push(i);
        else if (c === "»") P.close.push(i);
        else if (c === "." || c === "!" || c === "؟" || c === "?" || c === "\n") {
            P.starts.push(i);
            P.ends.push(i);
        } else if (c === ":") P.starts.push(i);
    }
    return (phrases = P);
}
/** The last position in `list` (ascending) at or before `i`, or -1 (as lastIndexOf). */
function before(list: number[], i: number): number {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] <= i) lo = mid + 1;
        else hi = mid;
    }
    return lo > 0 ? list[lo - 1] : -1;
}
/** The first position in `list` at or after `i`, or -1 (as indexOf). */
function after(list: number[], i: number): number {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] < i) lo = mid + 1;
        else hi = mid;
    }
    return lo < list.length ? list[lo] : -1;
}
/** Is this phrase Arabic? */
function arabicText(phrase: string): boolean {
    const words = phrase.split(/[\s،؛,()«»]+/).filter(Boolean);
    const al = words.filter((w) => w.startsWith("ال") && w.length >= 4 && !PERSIAN_AL.has(w)).length;
    const marks = /[ةىإ\u064B-\u064D]/.test(phrase);
    if (!(al >= 3 || (al >= 2 && marks))) return false;
    // Persian typed on an Arabic keyboard (1.6.0): «پ چ ژ گ», or Persian words, in the phrase itself
    if (/[پچژگ]/.test(phrase)) return false;
    const persian = words.map((w) => w.replace(/ي/g, "ی").replace(/ك/g, "ک")).filter((w) => PERSIAN_WORDS.has(w)).length;
    return persian < 2;
}

export default createPatternRule<Options>((options) => {
    const checks = [
        {
            pattern: /[يىكہەھےۍڪۃ]/g,
            check: (m: RegExpExecArray) => {
                const to = ARABIC_TO_PERSIAN[m[0]];
                if ("يىك".includes(m[0]) && arabicPhrase(m.input, m.index)) {
                    return {
                        message: `این عبارت عربی به نظر می‌رسد؛ اگر نقل‌قول عربی است «${m[0]}» عربی را نگه دارید، وگرنه «${to}» فارسی`,
                        replacement: to,
                        fix: false,
                        source: "قراردادهای رایج حروف‌نگاری فارسی (در دستور خط نیامده)"
                    };
                }
                return {
                    message: `«${m[0]}» ${FOREIGN[m[0]]} است؛ باید «${to}» فارسی نوشته شود`,
                    replacement: to
                };
            }
        },
        {
            pattern: /[ﭐ-﷿ﹰ-ﻼ]/g,
            check: (m: RegExpExecArray) => {
                const base = basePresentationForm(m[0]);
                if (base === m[0]) return null;
                return {
                    message: `«${m[0]}» شکل نمایشیِ حرف است و در جست‌وجو پیدا نمی‌شود؛ باید «${base}» نوشته شود`,
                    replacement: base
                };
            }
        },
        {
            pattern: new RegExp(`(${LETTER}*)\\u0640+(?=(${LETTER}+))`, "g"),
            check: (m: RegExpExecArray) => {
                // 1.14.0: between two words it stands for a break («حس نکنمـحس بکنم»), not a stretch inside one
                const word = (w: string) => isKnown(w) || !!verbForm(w) || (w.startsWith("ن") && !!verbForm(w.slice(1)));
                // (a word stretched in several places is one word: «بخـشنـامـه» is no «بخشن امه»; 1.24.0, the second long-text test)
                const stretchedBefore = m.input[m.index - 1] === "\u0640";
                const stretchedAfter = m.input[m.index + m[0].length + m[2].length] === "\u0640";
                const apart = !stretchedBefore && !stretchedAfter && m[1].length >= 2 && m[2].length >= 2 && !isKnown(m[1] + m[2]) && word(m[1]) && word(m[2]);
                if (!m[1]) return null;
                return apart
                    ? { message: `کشیده (ـ) میان دو کلمه آمده است؛ دو کلمه جدا نوشته می‌شوند: «${m[1]} ${m[2]}»`, replacement: " ", alternatives: [" — "], start: m[1].length }
                    : { message: "کشیده (ـ) در میان کلمه آمده است؛ باید حذف شود", replacement: "", start: m[1].length };
            }
        },
        {
            // the same diacritic twice: «لطفاًً»
            pattern: /([\u064B-\u0652])\1+/g,
            check: (m: RegExpExecArray) => ({ message: "یک نشانه دو بار آمده است؛ یکی کافی است", replacement: m[1] })
        },
        {
            // soft hyphen (U+00AD) between letters, from Word: «حرف­ها»
            pattern: new RegExp(`(?<=${LETTER})\\u00AD+(?=${LETTER})`, "g"),
            check: () => ({ message: "اینجا «خط تیرۀ نرم» آمده است؛ باید نیم‌فاصله باشد", replacement: ZWNJ })
        },
        {
            pattern: new RegExp(`(?<=${LETTER})[\\u200E\\u200F]+(?=${LETTER})`, "g"),
            check: (m: RegExpExecArray) => ({
                message: `اینجا ${visible(m[0])} آمده است که در بسیاری از نرم‌افزارها حروف دو طرفش را به هم می‌چسباند؛ باید نیم‌فاصله باشد`,
                replacement: ZWNJ
            })
        }
    ];
    checks.push({
        pattern: /[\u06CC\u064A]\u0654/g,
        check: () => ({ message: "«ی» و همزه جدا تایپ شده است؛ باید «ئ» نوشته شود", replacement: "ئ" })
    });
    if (options.digits !== false) {
        checks.push({
            pattern: /[٠-٩]/g,
            check: (m: RegExpExecArray) => {
                const persian = String.fromCharCode(m[0].charCodeAt(0) - 0x0660 + 0x06f0);
                return { message: `«${m[0]}» رقم عربی است؛ باید رقم فارسی «${persian}» نوشته شود`, replacement: persian };
            }
        });
    }
    return { source: SOURCE, checks };
});
