/*
 * همزه و تنوین
 *
 * دستور خط، «همزۀ پایانی»، تبصرۀ ۲ (ص ۵۱):
 *   هرگاه همزۀ پایانی (بدون کرسی) به یای وحدت، نکره، نسبت یا مصدری متّصل
 *   شود روی کرسی دندانه (ﺋ) خواهد آمد: جزء ← جزئی، سوء ← سوئی، شیء ← شیئی
 * «تنوین»، تبصرۀ ۱ و ۲ (ص ۵۶):
 *   کلمه‏های مختوم به همزه … با تنوین نصب … همزۀ آن‌ها روی کرسی دندانه می‏آید
 *   و تنوین روی «الفِ» پس‌از آن: ابتدائاً، استثنائاً، جزئاً
 *   «تا»ی تأنیث عربی «ة» … پیش‌از تنوین نصب، بدل به «ت» می‏شود: حقیقتاً، نسبتاً
 * «تنوین نصب: در همه‏جا به صورت «اً/ ‍اً» نوشته می‏شود» (ص ۵۶)
 *
 * - «جزءی» ← «جزئی»
 * - «جزءاً» ← «جزئاً»
 * - «حقیقةً» ← «حقیقتاً»
 * - «اصلًا» (تنوین روی حرف پیش از الف) ← «اصلاً»
 *
 * تنوین با واژۀ فارسی یا فرنگی (غلط ننویسیم، ابوالحسن نجفی؛ دستور خط دربارۀ آن چیزی
 * نگفته): تنوین قیدساز عربی است و با واژۀ غیرعربی نمی‌آید. فهرست بسته، هر کدام با صفحۀ
 * مدخلش و یک اصلاح پیش‌فرض؛ شکل‌های دیگر در پیام می‌آید:
 * «گاهاً» ← «گاهی» (گاه، احیاناً؛ ص ۳۱۹)، «دوماً» ← «دوم» (ص ۱۹۷)، «ناچاراً» ← «ناچار»
 * (ص ۳۸۱)، «تلفناً، تلگرافاً» ← «تلفنی، تلگرافی» (ص ۱۱۲)، «زباناً» ← «زبانی» (ص ۲۱۹)،
 * «جاناً (و مالاً)» ← «جانی (و مالی)» (ص ۱۳۰)، «خواهشاً» ← «لطفاً» (به قیاس «گاهاً»، ص ۳۱۹).
 * «سوماً» عمداً نیامده: هم‌شکل نام‌های خاص است؛ «دوما» بی‌تنوین هم (دومای روسیه).
 *
 * و «ة» (ص ۵۴): «ة» در آخر کلمۀ مستقل در فارسی «ت» (برائت، رحمت) یا «ه»
 * (علاقه، معاینه) نوشته می‌شود. کدام یک، به تلفظ بستگی دارد؛ پس فقط گزارش
 * می‌شود. ترکیب‌های عربی («دایرة‌المعارف») دست نمی‌خورند.
 */
import { createPatternRule, documentText, strStart } from "../util/pattern-rule";
import { LETTER, WORD_CHAR, START, END } from "../util/persian";
import arabic from "../dict/arabic.json";

const S_HAMZA = "دستور خط، «همزۀ پایانی»، تبصرۀ ۲، ص ۵۱";
const S_TANVIN = "دستور خط، «تنوین»، ص ۵۶";
/**
 * Tanvin left out («ایضا» ← «ایضاً»; ص ۵۶: «تنوین نصب در همه‌جا به صورت «اً» نوشته می‌شود»).
 * A closed list beside the book's own (lexicon, arabic.json): the adverbs Persian Wikipedia
 * writes with «اً» at least ten times, whose bare form is no word of its own (not in the farhang
 * or Hazm's nouns and adjectives) and is rare (under half as often as the tanvin form). Left
 * out by that: «جدا»، «اسما» (اسما بنت عمیس)، «عرفا»، «آشکارا»، «محتملا»؛ and by hand «کلا»
 * (village names «… کلا»), «راسا»/«دایما» (their tanvin form has a hamza: «رأساً»، «دائماً»).
 */
const MISSING_TANVIN = ["اصطلاحا", "منحصرا", "جمعا", "علنا", "مشترکا", "نوعا", "ترجیحا", "متناوبا", "ضرورتا", "اختصاصا", "مضافا", "ندرتا", "عادتا", "منطقا", "مختصرا", "سهوا", "غیابا", "متفقا", "بدوا", "مفصلا", "ایضا", "قلبا", "قهرا", "ماهیتا"];
const S_TA = "دستور خط، «ة»، ص ۵۴";
/**
 * Tanvin typed with the wrong mark (1.6.7): «شخصاَ»، «عینأ»، «واقعاٌ»، «اصلاْ»، «حتمآ» ← «شخصاً»، «عیناً»، «واقعاً»، «اصلاً»،
 * «حتماً». A fatha, a damma (or its tanvin), a sukun, a hamza or a madda on the alef of an adverb the tanvin lists hold (the book's, arabic.json,
 * and MISSING_TANVIN): the word is that adverb, typed with the key beside the tanvin. None of these forms is a word.
 */
const TANVIN_STEMS = [
    ...new Set([
        ...(arabic.entries as Array<{ to: string; source: string }>).filter((e) => /«تنوین»/.test(e.source) && /اً$/.test(e.to)).map((e) => e.to.slice(0, -2)),
        ...MISSING_TANVIN.map((w) => w.slice(0, -1))
    ])
].sort((a, b) => b.length - a.length);
/** Is `stem` + «اً» an adverb of the tanvin lists («حتم» → «حتماً»)? (1.6.8: a tanvin typed as «"» after «حتما») */
const TANVIN_SET = new Set(TANVIN_STEMS);
export function isTanvinStem(stem: string): boolean {
    return TANVIN_SET.has(stem);
}
const WRONG_TANVIN = "(?:ا[\u064E\u064C\u0652\u064F]|أ|آ)";
const N = (page: string) => `غلط ننویسیم، ابوالحسن نجفی، ص ${page}`;
/** alef with or without tanvin, in either order; or only with tanvin */
const AN = "(?:اً|ًا|ا)";
const AN_ONLY = "(?:اً|ًا)";
const NOT_ARABIC = (w: string) => `«${w}» عربی نیست و تنوین عربی نمی‌گیرد`;

/**
 * Is the «"» at `at` a tanvin («اصلا"»), not a quotation mark? The «"» of its line are read in order as openers and
 * closers: one right after an adverb of the tanvin lists («…ا"») where an opener is due cannot open a quotation (an
 * opener follows a space), so it is a tanvin; where a closer is due it closes the quotation («او گفت "اصلا" و رفت»).
 */
function tanvinQuote(text: string, at: number): boolean {
    if (text[at] !== '"') return false;
    const ls = text.lastIndexOf("\n", at - 1) + 1;
    let open = false;
    for (let i = ls; i <= at; i++) {
        if (text[i] !== '"') continue;
        const w = /([\u0600-\u06FF]+)ا\u064B?$/.exec(text.slice(Math.max(ls, i - 30), i));
        const candidate = !!w && TANVIN_SET.has(w[1]);
        if (i === at) return candidate && !open;
        if (candidate && !open) continue;
        open = !open;
    }
    return false;
}

export default createPatternRule(() => ({
    source: S_TANVIN,
    checks: [
        {
            pattern: new RegExp(`(?<=${LETTER})ء(?=ی)`, "g"),
            check: () => ({ message: "همزۀ پایانی پیش از «ی» روی کرسی می‌نشیند: «ئی»", replacement: "ئ", source: S_HAMZA })
        },
        {
            pattern: new RegExp(`(?<=${LETTER})ءاً`, "g"),
            check: () => ({ message: "پیش از تنوین نصب، همزه روی کرسی می‌نشیند: «ئاً»", replacement: "ئاً" })
        },
        {
            // «ابتداءً»، «استثناءً»: tanvin on the bare hamza → «ابتدائاً»; not an Arabic phrase run on: the book's own
            // table writes «ءً» in «بناءًعلی‌هذا» (1.19.0, the Fable audit)
            pattern: new RegExp(`(?<=${LETTER})ء\\u064Bا?(?!${LETTER})`, "g"),
            check: () => ({ message: "پیش از تنوین نصب، همزه روی کرسی می‌نشیند و تنوین روی الف: «ئاً»", replacement: "ئاً" })
        },
        {
            pattern: new RegExp(`(?<=${LETTER})ة\\u064B`, "g"),
            check: () => ({ message: "«ة» پیش از تنوین نصب «ت» می‌شود: «تاً»", replacement: "تاً" })
        },
        {
            // «ة» ending a standalone word (not «…ة‌ال…», not before tanvin)
            pattern: new RegExp(`(?<=${LETTER})ة(?!${WORD_CHAR})`, "g"),
            check: () => ({
                message: "در فارسی «ة» پایانی به‌صورت «ت» (اگر تلفظ شود) یا «ه» (اگر تلفظ نشود) نوشته می‌شود",
                replacement: "ت",
                alternatives: ["ه"],
                fix: false,
                source: S_TA
            })
        },
        {
            pattern: new RegExp(`${START}گاه${AN}${END}`, "g"),
            check: () => ({ message: `${NOT_ARABIC("گاه")}؛ بسته به معنا «گاهی»، «گاه» یا «احیاناً»`, replacement: "گاهی", alternatives: ["گاه", "احیاناً"], source: N("۳۱۹") })
        },
        {
            // not «دوما» without tanvin: the Russian Duma
            pattern: new RegExp(`${START}دوم${AN_ONLY}${END}`, "g"),
            check: () => ({ message: `${NOT_ARABIC("دوم")}؛ «دوم» خود قید است (یا «دوم آنکه»، «ثانیاً»)`, replacement: "دوم", alternatives: ["ثانیاً"], source: N("۱۹۷") })
        },
        {
            pattern: new RegExp(`${START}ناچار${AN}${END}`, "g"),
            check: () => ({ message: `${NOT_ARABIC("ناچار")}؛ «ناچار» خود قید است (یا «به‌ناچار»)`, replacement: "ناچار", alternatives: ["به‌ناچار"], source: N("۳۸۱") })
        },
        {
            pattern: new RegExp(`${START}(تلفن|تلگراف)${AN}${END}`, "g"),
            check: (m) => ({ message: `«${m[1]}» فرانسوی است و تنوین عربی نمی‌گیرد: «${m[1]}ی» یا «با ${m[1]}»`, replacement: `${m[1]}ی`, source: N("۱۱۲") })
        },
        {
            pattern: new RegExp(`${START}زبان${AN_ONLY}${END}`, "g"),
            check: () => ({ message: `${NOT_ARABIC("زبان")}: «زبانی»، «شفاهی» یا «به زبان»`, replacement: "زبانی", source: N("۲۱۹") })
        },
        {
            // «جانا» without tanvin is the vocative «ای جان»
            pattern: new RegExp(`${START}جان${AN_ONLY}(?: و مال${AN_ONLY})?${END}`, "g"),
            check: (m) => m[0].includes("مال")
                ? { message: `${NOT_ARABIC("جان")}: «جانی و مالی» (یا «از لحاظ جانی و مالی»)`, replacement: "جانی و مالی", source: N("۱۳۰") }
                : { message: `${NOT_ARABIC("جان")}: «جانی»`, replacement: "جانی", source: N("۱۳۰") }
        },
        {
            pattern: new RegExp(`${START}خواهش${AN}${END}`, "g"),
            check: () => ({ message: `${NOT_ARABIC("خواهش")}: «لطفاً» یا «خواهش می‌کنم …»`, replacement: "لطفاً", source: `${N("۳۱۹")}، به قیاس «گاهاً»` })
        },
        {
            // «شخصاَ»، «عینأ»، «واقعاٌ»، «اصلاْ» → «…اً» (1.6.7)
            pattern: new RegExp(`${START}(${TANVIN_STEMS.join("|")})${WRONG_TANVIN}${END}`, "g"),
            check: (m) => ({ message: `تنوین نصب «اً» نوشته می‌شود: «${m[1]}اً»`, replacement: m[1] + "اً", source: S_TANVIN })
        },
        {
            // «اصلا"»، «حتماً"»: the tanvin as «"», as OCR reads it in a scanned book (1.14.0); not a closing quotation mark
            pattern: new RegExp(`${START}(${TANVIN_STEMS.join("|")})ا\u064B?"`, "g"),
            check: (m) => {
                const at = strStart() + m.index + m[0].length - 1;
                if (!tanvinQuote(documentText(), at)) return null;
                // «کاملا"آبی»: the space after it lost too
                const glued = /[\u0600-\u06FF]/.test(documentText()[at + 1] ?? "");
                return { message: `تنوین نصب «اً» نوشته می‌شود: «${m[1]}اً»`, replacement: m[1] + "اً" + (glued ? " " : ""), source: S_TANVIN };
            }
        },
        {
            pattern: new RegExp(`${START}(${MISSING_TANVIN.join("|")})${END}`, "g"),
            check: (m) => ({ message: `تنوین نصب «اً» نوشته می‌شود: «${m[1].slice(0, -1)}اً»`, replacement: m[1].slice(0, -1) + "اً", source: S_TANVIN })
        },
        {
            pattern: new RegExp(`(?<=${LETTER})\\u064Bا`, "g"),
            check: () => ({ message: "تنوین نصب روی الف می‌آید: «اً»", replacement: "اً" })
        }
    ]
}));
