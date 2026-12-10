/*
 * «سوء»، «ضدّ»، «غیر» پیش از کلمه
 *
 * دستور خط، «فاصله‌گذاری پیشوندها و پیشوندواره‌ها»، بند ۱ (ص ۳۶–۳۷):
 *   ترکیب‌های ساخته‌شده با پیشوندواره‌های مختوم به کسره که امکان اتّصال به
 *   جزء پس‌از خود را ندارند بی‌فاصله نوشته می‌شوند: سوءِ، ضدِّ، غیرِ —
 *   سوءِاستفاده، ضدِّزنگ، غیرِاصولی
 *
 * - «سوء استفاده» ← «سوءاستفاده»، «غیر قانونی» ← «غیرقانونی»، «ضد زنگ» ← «ضدزنگ»
 * - «غیر» و «ضد» حرف اضافه یا اسم هم هستند: «غیر از این»، «بر ضد او»، «ضد
 *   آن» دست نمی‌خورند.
 */
import { createPatternRule } from "../util/pattern-rule";
import { START, END, WORD } from "../util/persian";

const SOURCE = "دستور خط، «پیشوندها»، بند ۱، ص ۳۷";

/** After these, «غیر/ضد» is not a prefix. */
const NOT_A_PREFIX_BEFORE = new Set([
    "از", "این", "آن", "او", "من", "تو", "ما", "شما", "ایشان", "آنها", "آن‌ها", "اینها", "این‌ها",
    "وی", "خود", "خودش", "همه", "هر", "یک", "و", "که", "را", "با", "در", "به"
]);
const NOT_A_PREFIX_AFTER = new Set(["بر", "به", "در", "از"]);
/**
 * Words that start a phrase of their own: «ضد زیر دریایی» is «ضدزیردریایی» or nothing, never «ضدزیر» +
 * «دریایی»; «ضد زیر گریه» is «زد زیر گریه» typed wrong (1.6.1).
 */
const NOT_A_PREFIX_BEFORE_PHRASE = new Set(["زیر", "روی", "رو", "بالا", "بالای", "پشت", "جلو", "جلوی", "کنار", "توی", "تو", "بین", "میان", "پیش", "پس", "سر", "دم", "مثل", "برای"]);
/** «غیر احمد»: «غیر» (except) before a name is a preposition (1.6.1). */
const gheirPrefixFits = (next: string) => !GIVEN_NAMES.has(next);
/** The commonest given names (some are also words in the lists: «علی»، «احمد»، «امید»). */
const GIVEN_NAMES = new Set(
    ("علی احمد محمد محمود حسن حسین رضا مهدی امیر امید جواد مجید سعید حمید وحید مسعود ناصر کریم رحیم عباس اکبر اصغر جعفر " +
        "یوسف یعقوب ابراهیم اسماعیل موسی عیسی داوود سلیمان مصطفی مرتضی مجتبی هادی صادق کاظم باقر تقی نقی سجاد " +
        "مریم زهرا فاطمه سارا زینب لیلا مینا نرگس شیرین پریسا نازنین الهام سمیرا سمانه مهسا نسرین ندا نیلوفر").split(" ")
);

/** «سوء» is also a noun («سوء» in a list); join only these common compounds. */
const SU_COMPOUNDS = new Set([
    "استفاده", "تفاهم", "ظن", "تغذیه", "نیت", "قصد", "رفتار", "مدیریت", "هاضمه", "پیشینه",
    "سابقه", "برداشت", "تدبیر", "اثر", "خلق", "عاقبت", "مصرف", "عملکرد", "تعبیر", "ادب"
]);

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            // (the word before starts a word: tried from its first letter only, not from each, 1.6.18)
            pattern: new RegExp(`(?:${START}(${WORD} +))?${START}(سوء|ضدّ|ضد|غیر)\\u0650? +(${WORD})${END}`, "g"),
            check: (m) => {
                const before = (m[1] ?? "").trim();
                const prefix = m[2];
                const next = m[3];
                if (prefix === "سوء" && !SU_COMPOUNDS.has(next)) return null;
                if (prefix !== "سوء") {
                    if (NOT_A_PREFIX_BEFORE.has(next) || NOT_A_PREFIX_BEFORE_PHRASE.has(next)) return null;
                    if (prefix === "غیر" && !gheirPrefixFits(next)) return null;
                    if (NOT_A_PREFIX_AFTER.has(before)) return null;
                }
                const start = (m[1] ?? "").length;
                return {
                    message: `«${prefix}» بی‌فاصله به کلمۀ بعد می‌چسبد: «${prefix}${next}»`,
                    replacement: prefix + next,
                    start
                };
            }
        },
        {
            // «سواستفاده»، «سو استفاده»، «سؤتفاهم»: «سوء» without its hamza (1.5.2), only before its compounds
            // («به این سو» is a direction)
            pattern: new RegExp(`${START}(سو|سؤ|سوئ)[ \u200c]?(${[...SU_COMPOUNDS].join("|")})${END}`, "g"),
            check: (m) => ({
                message: `«سوء» با همزه و بی‌فاصله: «سوء${m[2]}»`,
                replacement: "سوء" + m[2],
                source: "دستور خط، همزه، ص ۲۸؛ فرهنگ املایی"
            })
        }
    ]
}));
