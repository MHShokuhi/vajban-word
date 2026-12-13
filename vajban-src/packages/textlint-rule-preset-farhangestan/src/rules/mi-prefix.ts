/*
 * می- و نمی-
 *
 * دستور خط، املای بعضی از واژه‌ها و پیشوندها و پسوندها، «می و همی» (ص ۳۹):
 *   می- و همی- (پیشوندهای فعل استمراری) نسبت به جزء اصلی فعل همواره با
 *   نیم‌فاصله نوشته می‌شوند: می‌افکند، می‌رود، همی‌گوید
 *
 * - «می رود» (فاصلۀ کامل) ← «می‌رود»
 * - «میرود»، «نمیدانم»، «برمیگردد» (پیوسته) ← «می‌رود»، «نمی‌دانم»، «برمی‌گردد».
 *   فقط وقتی باقی کلمه یک صورت صرفی از فهرست فعل‌های Hazm است و خود کلمه
 *   واژۀ دیگری نیست (میدان، میز، میوه، میانجی دست نمی‌خورند).
 * - «بر می‌گردد»، «فرو می‌ریزد» (پیشوند فعل جدا) ← «برمی‌گردد»، «فرومی‌ریزد».
 *   دستور خط، ترکیب‌ها، ب-۷ (ص ۶۳–۶۴): افعال پیشوندی با نیم‌فاصله/بی‌فاصله
 *   نوشته می‌شوند: درمی‌گرفت، فرامی‌گیرد، ورمی‌آید. «در» و «باز» کنار
 *   گذاشته شده‌اند، چون «در می‌زند» و «باز می‌کند» پیشوند نیستند.
 *
 * «همی» عمداً کنار گذاشته شده: تبصرۀ همین بند می‌گوید «همی» در نقش تأکید
 * با فاصلۀ کامل نوشته می‌شود (همی نیست اندر دوزخ…) و تشخیص این دو خودکار نیست.
 */
import { isKnown } from "../util/words";
import { createPatternRule, documentText } from "../util/pattern-rule";
import { START, END, LETTER, LETTER_RANGE, WORD_CHAR, ZWNJ } from "../util/persian";
import hazmVerbs from "../dict/hazm-verbs.json";
import { spoken } from "../util/colloquial";

const SOURCE = "دستور خط، «می و همی»، ص ۳۹";

// «می»/«نمی» + space(s) + a word that ends like a verb form
// (present: -م -ی -د -یم -ید -ند ; past stems end in -د/-ت).
// «می توان» (a bare present stem) is the one form that ends otherwise
const PATTERN = new RegExp(`${START}(ن?می) +(?=(?:${WORD_CHAR}*[مدیت]|توان)(?!${WORD_CHAR}))`, "g");
// «می شده»، «می کرده»: «می» + a past participle (past stem + «ه»)
const PARTICIPLE = new RegExp(`${START}(ن?می) +(?=(${LETTER}+)ه(?!${WORD_CHAR}))`, "g");

const PRESENT_ENDINGS = ["یم", "ید", "ند", "م", "ی", "د"];
const PAST_ENDINGS = ["یم", "ید", "ند", "م", "ی", ""];
/** Stems Hazm's list lacks (1.14.0: «میغلتد» was not marked): «غلتیدن» (the book's «غلت», not «غلط»: «غلطی» is a noun). */
export const PRESENT = new Set([...hazmVerbs.present, "غلت"]);
// (1.23.0: the regular past in «ید» of verbs Hazm lists with the irregular one only: «گردیدند»، «جهید»، «رهیدند»، «رویید»)
export const PAST = new Set([...hazmVerbs.past, "غلتید", ...["گرد", "جه", "ره", "روی"].filter((s) => hazmVerbs.present.includes(s) || s === "روی").map((s) => s + "ید")]);
/** A past participle, also negative or with «می»: «زده»، «نزده»، «نکرده»، «می‌رفته». */
export function isParticiple(word: string): boolean {
    if (!word.endsWith("ه")) return false;
    const stem = word.slice(0, -1).replace(/^(?:ن?می\u200c?|ن|ب)(?=..)/, "");
    return PAST.has(word.slice(0, -1)) || PAST.has(stem) || (stem.startsWith("ا") && PAST.has("آ" + stem.slice(1)));
}
const NOT_VERBS = new Set(hazmVerbs.notVerbs);

/**
 * If `rest` is a conjugated verb form (stem + ending), return it with the
 * stem's canonical spelling («اید» → «آید»), otherwise null.
 */
/** Present stems used bare after «می» in impersonal constructions: «می‌توان»، «نمی‌توان». */
const BARE_PRESENT = new Set(["توان"]);

/**
 * «می‌می‌» never (1.6.6). Right after a lone «می/نمی» and a space, a word that is a verb by itself and starts
 * with «می» («می میرم»، «نمی میرد»، «می میراند»: the stems «میر» of «مردن»، «میران» of «میراندن»، «میز») is that
 * verb, not a second «می» + a stem («می‌می‌رم»): the space before it is the fix, «می‌میرم».
 */
export function afterLoneMi(text: string, index: number): boolean {
    const tail = text.slice(Math.max(0, index - 16), index).match(/ن?می[ \u00A0]+$/);
    if (!tail) return false;
    const before = text[index - tail[0].length - 1];
    return before === undefined || !new RegExp(WORD_CHAR).test(before);
}
/**
 * The other «می‌می‌» (1.6.6): a lone «می» before another «می» that is not such a verb («می می‌باشد»، «می می رم»،
 * «می می توان» after «۱۵» (May), «می می جون»): a «می» typed twice, a name or a month. The lone «می» is left as it
 * is: never joined to the next one.
 */
function miFollows(text: string, end: number): boolean {
    const next = text.slice(end).match(new RegExp(`^${WORD_CHAR}+`))?.[0] ?? "";
    // «می‌رم» (with its half-space) is «می» + a verb; «میرم» may be the verb «میر» + «م»
    return /^ن?می\u200c/.test(next) || (/^ن?می/.test(next) && !verbForm(next.replace(/\u200c/g, "")));
}

/**
 * «می» (wine) before the copula or a word that only ends like a verb (1.6.18): «در جام او می است»، «این می است که
 * می‌نوشم»، «از می مست». «است، هست، نیست» never take «می» (nor «هستم، نیستند»), and a word in «ست» that is no verb form
 * («مست»، «دوست»، «درست»، «بیست»، «چیست») is no verb at all: «می‌است» was made silently, and then a red card asked
 * «است» back («با فاصلۀ کامل»), on every keystroke.
 */
function notAVerbAfterMi(text: string, end: number): boolean {
    // (with the Arabic «ي/ك» read as Persian: «می بايست» is «می‌بایست»)
    const next = (text.slice(end).match(new RegExp(`^${WORD_CHAR}+`))?.[0] ?? "").replace(/ي/g, "ی").replace(/ك/g, "ک");
    return /^(?:ا|ه|نی)ست(?:م|ی|یم|ید|ند)?$/.test(next) || (next.endsWith("ست") && !verbForm(next));
}

export function isPresentStem(s: string): boolean {
    return PRESENT.has(s);
}

export function verbForm(rest: string): string | null {
    const candidates = rest.startsWith("ا") ? [rest, "آ" + rest.slice(1)] : [rest];
    for (const form of candidates) {
        if (BARE_PRESENT.has(form)) return form;
        for (const e of PRESENT_ENDINGS) {
            if (form.endsWith(e) && PRESENT.has(form.slice(0, form.length - e.length))) return form;
        }
        for (const e of PAST_ENDINGS) {
            if (form.endsWith(e) && PAST.has(form.slice(0, form.length - e.length))) return form;
        }
    }
    return null;
}

// optional preverb (برمی‌گردد، درمی‌گرفت…), then می/نمی, then the verb, all joined
// (not after a separated preverb: «فرو میریزد» is handled as a whole below)
// (1.23.0: the preverb a whole word: «دور میروی» is no «ور» + «میروی», and got no card)
const JOINED = new RegExp(`(?<!(?<!${LETTER})(?:بر|فرا|فرو|ور|وا) +)${START}(بر|در|باز|فرا|فرو|ور|وا)?(ن?می)(${LETTER}+)${END}`, "g");

/**
 * Prefix verbs written apart without «می» (ب-۷، ص ۶۳): only pairs that cannot be
 * a preposition and a noun. A bare past stem is often also a noun: «در ساخت این
 * بنا»، «در گذشت زمان»؛ and «در گذشته» is «in the past». Those stay out.
 */
const PREFIX_VERBS: Record<string, string[]> = {
    در: ["آمد", "آمدند", "آمده", "آمده‌اند", "آید", "آیند", "نیامد", "نیامدند", "آورد", "آوردند", "آورده", "آورده‌اند", "نیاورد",
        "گرفت", "گرفتند", "نگرفت", "افتاد", "افتادند", "ربود", "ربودند"],
    بر: ["آمد", "آمدند", "آمده", "آورد", "آوردند", "آورده", "خاست", "خاستند", "خیزد", "انگیخت", "انگیزد", "افراشت", "افروخت",
        "شمرد", "شمردند", "گزید", "گزیدند", "نهاد"],
    فرا: ["گرفت", "گرفتند", "رسید", "رسیدند", "خواند", "خواندند"],
    فرو: ["ریخت", "ریختند", "رفت", "رفتند", "پاشید", "نشست", "نشستند", "افتاد"]
};
/** Could be the prefix verb or a preposition/adverb and a verb: report only. */
const MAYBE_PREFIX: Record<string, string[]> = { در: ["گذشت", "گذشتند"] };
const S_PREFIX = "دستور خط، ترکیب‌ها، ب-۷، ص ۶۳–۶۴";
/** «در» + «می»: verbs that take «در» as a prefix (not «در می‌زند», knocks on the door). */
const DAR_STEMS = /^(?:آی|آور|گیر|افت|رو|ربا|ماند|مان)/;
/** «باز» as a verb prefix («بازمی‌گردد»، «بازمی‌دارد»), not the adjective of «باز می‌کند» (opens). */
const BAZ_STEMS = /^(?:ن?می)?(?:گرد|گشت|دار|داشت|گو|گفت|یاب|یافت|ستان|ستاند|مان|ماند|شناس|شناخت)/;

/** How many sure joined «می» verbs the whole text has («میکردم»، «نمیرفت»): the writer's habit (1.23.0). */
let miDoc: string | null = null;
let miCount = 0;
function joinedMiInText(): number {
    const doc = documentText();
    if (doc !== miDoc) {
        miDoc = doc;
        miCount = 0;
        for (const x of doc.matchAll(new RegExp(`${START}ن?می(${LETTER}{2,})${END}`, "g"))) {
            if (!NOT_VERBS.has(x[0]) && !isKnown(x[0]) && !(x[0].endsWith("ی") && isKnown(x[0].slice(0, -1))) && verbForm(x[1])) miCount++;
            if (miCount >= 3) break;
        }
    }
    return miCount;
}

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            // «در می‌آورد» → «درمی‌آورد»؛ «باز می‌گردد»: «باز» is also «again», so a suggestion
            pattern: new RegExp(`${START}(در|باز) +(ن?می)[ ${ZWNJ}]?(${LETTER}+)${END}`, "g"),
            check: (m) => {
                const form = verbForm(m[3]);
                if (!form) return null;
                if (m[1] === "باز" && !BAZ_STEMS.test(form)) return null;
                // «در» is also «door»: «در می‌زند» (knocks). Only prefix verbs: «درمی‌آید، درمی‌آورد، درمی‌گیرد…»
                if (m[1] === "در" && !DAR_STEMS.test(form)) return null;
                const fixed = m[1] + m[2] + ZWNJ + form;
                if (m[1] === "باز") {
                    return { message: `اگر «باز» پیشوند فعل است (نه «دوباره»)، به فعل می‌چسبد: «${fixed}»`, replacement: fixed, fix: false, source: S_PREFIX };
                }
                return { message: `پیشوند فعل «${m[1]}» به «${m[2]}» می‌چسبد: «${fixed}»`, replacement: fixed, source: S_PREFIX };
            }
        },
        {
            // «در آمد» → «درآمد»، «بر خاست» → «برخاست»
            pattern: new RegExp(`${START}(در|بر|فرا|فرو|باز) +(${LETTER}[${LETTER_RANGE}${ZWNJ}]*)${END}`, "g"),
            check: (m) => {
                const [, pre, verb] = m;
                const fixed = pre + verb;
                if (PREFIX_VERBS[pre]?.includes(verb)) {
                    return { message: `فعل پیشوندی پیوسته نوشته می‌شود: «${fixed}»`, replacement: fixed, source: S_PREFIX };
                }
                if (MAYBE_PREFIX[pre]?.includes(verb) || (pre === "باز" && verbForm(verb) && BAZ_STEMS.test(verb) && !verb.startsWith("می"))) {
                    return { message: `اگر فعل پیشوندی است، پیوسته نوشته می‌شود: «${fixed}»`, replacement: fixed, fix: false, source: S_PREFIX };
                }
                return null;
            }
        },
        {
            // preverb written separately: «بر می‌گردد» → «برمی‌گردد»
            pattern: new RegExp(`${START}(بر|فرا|فرو|ور|وا) +(ن?می[ ${ZWNJ}]?)(${LETTER}+)${END}`, "g"),
            check: (m) => {
                const form = verbForm(m[3]);
                if (!form) return null;
                const fixed = m[1] + m[2].replace(/[ \u200C]/g, "") + ZWNJ + form;
                return {
                    message: `پیشوند فعل «${m[1]}» به «${m[2].trim()}» می‌چسبد: «${fixed}»`,
                    replacement: fixed,
                    source: "دستور خط، ترکیب‌ها، ب-۷، ص ۶۳–۶۴"
                };
            }
        },
        {
            pattern: JOINED,
            check: (m) => {
                // «میدانی» (of the square), «میگوی» («میگو», shrimp, + «ی»): another word too. Where the text itself joins
                // «می» to its verbs («میکردم»، «میرفت» three times at least) it is that text's verb, a guess (1.23.0, the
                // long-text test: «میدانی این بدبختی میآورد» in a story that writes every «می» joined)
                if (NOT_VERBS.has(m[0]) || (m[0].endsWith("ی") && isKnown(m[0].slice(0, -1)) && !m[1])) {
                    const f = verbForm(m[3]);
                    if (!f || !/[مدیت]$/.test(f) || joinedMiInText() < 3) return null;
                    // after a preposition or a noun's ezafe it is the other word: «با میدانی سیم‌پیچ»، «مسابقات میدانی»
                    if (/(?:^|[^\u0621-\u06cc])(?:با|از|در|به|بر|تا|برای|های|ات|ی) $/.test(m.input.slice(Math.max(0, m.index - 8), m.index))) return null;
                    const to = (m[1] ?? "") + m[2] + ZWNJ + f;
                    return { message: `اگر «${m[0]}» فعل است، «${m[2]}» با نیم‌فاصله به آن می‌چسبد: «${to}»`, replacement: to, fix: false };
                }
                // «می میرم»: the verb «میرم» after a lone «می», not «می» + «رم» (1.6.6)
                if (!m[1] && afterLoneMi(m.input, m.index) && verbForm(m[0])) return null;
                const form = verbForm(m[3]);
                if (!form) return null;
                const fixed = (m[1] ?? "") + m[2] + ZWNJ + form;
                return { message: `«${m[2]}» با نیم‌فاصله به فعل می‌چسبد: «${fixed}»`, replacement: fixed };
            }
        },
        {
            // spoken forms with a space (1.6.0): «می کنه»، «نمی شه»، «می تونن» → «می‌کنه»، «نمی‌شه»، «می‌تونن»
            pattern: new RegExp(`${START}(ن?می) +(?=(${LETTER}{1,}(?:ه|ن|ین))(?!${WORD_CHAR}))`, "g"),
            check: (m) => {
                if (miFollows(m.input, m.index + m[0].length)) return null;
                const s = spoken(m[1] + ZWNJ + m[2]);
                if (!s || !/^ن?می‌/.test(s.formal)) return null;
                return { message: `«${m[1]}» با نیم‌فاصله به فعل می‌چسبد`, replacement: m[1] + ZWNJ };
            }
        },
        {
            pattern: PARTICIPLE,
            check: (m) => (PAST.has(m[2]) && !miFollows(m.input, m.index + m[0].length) ? { message: `«${m[1]}» با نیم‌فاصله به فعل می‌چسبد`, replacement: m[1] + ZWNJ } : null)
        },
        {
            pattern: PATTERN,
            check: (m) =>
                miFollows(m.input, m.index + m[0].length) || notAVerbAfterMi(m.input, m.index + m[0].length)
                    ? null
                    : {
                          message: `«${m[1]}» با نیم‌فاصله به فعل می‌چسبد`,
                          replacement: m[1] + ZWNJ
                      }
        }
    ]
}));
