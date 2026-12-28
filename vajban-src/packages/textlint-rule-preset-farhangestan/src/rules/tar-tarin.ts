/*
 * -تر و -ترین
 *
 * دستور خط، «تر و ترین» (ص ۴۰):
 *   - تر و - ترین همواره با نیم‌فاصله/ بی‌فاصله از کلمۀ پیش‌از خود نوشته
 *   می‌شوند، مگر در: بهتر، کهتر، مهتر، بیشتر، کمتر، کلانتر (رئیس کلانتری)
 *
 * چه چیزهایی گرفته می‌شود:
 * - «بزرگ ترین» (فاصلۀ کامل) ← «بزرگ‌ترین». «ترین» به‌تنهایی کلمه نیست، پس امن است.
 * - «بزرگ تر از» ← «بزرگ‌تر از». «تر» به‌تنهایی صفت هم هست (لباس تر)،
 *   برای همین فقط وقتی «از» بعدش آمده اصلاح می‌شود.
 * - استثناها با نیم‌فاصله/فاصله («بیش‌تر»، «کم تر») ← پیوسته.
 *
 * - «بزرگتر»، «سریعترین» (پیوسته) ← «بزرگ‌تر»، «سریع‌ترین»، فقط وقتی پایۀ
 *   کلمه در فهرست صفت‌های Hazm است و «Xتر» خودش واژۀ دیگری نیست (دفتر،
 *   دکتر، بستر، مستتر دست نمی‌خورند).
 *
 * «کلانتر» عمداً کنار گذاشته شده، چون «کلان‌تر» (بزرگ‌تر) هم درست است.
 */
import { createPatternRule } from "../util/pattern-rule";
import { START, END, LETTER, WORD, ZWNJ, joinWithHalfSpace, isNonJoining } from "../util/persian";
import { isDictionaryWord } from "../util/words";
import hazmAdjectives from "../dict/hazm-adjectives.json";
import posTags from "../dict/ezafe-pos.json";
import { spoken } from "../util/colloquial";

/** A spoken adjective («گرون» for «گران»، since 1.5.0): «گرون تر» ← «گرون‌تر». */
const spokenAdjective = (w: string) => {
    const s = spoken(w);
    return !!s && ADJECTIVES.has(s.formal);
};


const SOURCE = "دستور خط، «تر و ترین»، ص ۴۰";

const EXCEPTION_STEMS = ["به", "که", "مه", "بیش", "کم"];

/** Function words never take -تر/-ترین; seeing one means «تر» is meant literally («تر و ترین»). */
const NOT_A_STEM = new Set(["و", "یا", "از", "با", "در", "را", "تا", "هم", "نه", "که", "چه", "این", "آن"]);

/** Common adjectives Hazm's list lacks (1.14.0: «ارزان تر» was not marked). */
const ADJECTIVES = new Set([...hazmAdjectives.adjectives, "ارزان", "قدیمی", "جوان", "باارزش"]);
/** Words Hazm tags as adjectives anywhere («زیبا»): used only for a spaced «تر». */
const ANY_ADJECTIVE = new Set<string>(
    Object.entries(posTags.tags as Record<string, string>).filter(([t]) => t.split(",").includes("AJ")).flatMap(([, w]) => w.split(" "))
);
// «فیلتر» is a noun, not «فیل» + «تر»
const BLOCKED = new Set([...hazmAdjectives.blocked, ...EXCEPTION_STEMS, "کلان", "فیل"]);

/** Nouns that look like an adjective + «تر» (1.14.0): «لوستر» is no «لوس‌تر». */
const NOUNS_IN_TAR = new Set(["لوستر", "مستر", "پستر",
    // 1.29.0: loanwords and names of the Wikipedia list («چپتر»، «مونستر»، «هولتر»), counted from every word this check marked there
    "چپتر", "مونستر", "پینتر", "آماستر", "فارستر", "لکتر", "دالتر", "دیمتر", "رستر", "روستر", "سیمتر", "سالتر", "مولتر", "هولتر",
    "پلیستر", "شاختر", "کرکتر", "ششتر", "لاشتر", "کلتر", "پولتر", "بنتر"]);

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            // joined: «بزرگتر»، «بزرگترین»، «بزرگتری»، «بزرگترها»
            pattern: new RegExp(`${START}(${LETTER}+?)(ترین|تر)(ها|های|هایی|ی)?(?=${ZWNJ}|${END})`, "g"),
            check: (m) => {
                const stem = m[1];
                if (!(ADJECTIVES.has(stem) || spokenAdjective(stem)) || BLOCKED.has(stem)) return null;
                // after a non-joining letter the joined form is already right («جدیدتر»);
                // a dictionary word is another word altogether («فیلتر»)
                if (isNonJoining(stem[stem.length - 1]) || isDictionaryWord(stem + m[2]) || NOUNS_IN_TAR.has(stem + m[2])) return null;
                const fixed = stem + ZWNJ + m[2] + (m[3] ?? "");
                return { message: `«${m[2]}» با نیم‌فاصله به صفت می‌چسبد: «${fixed}»`, replacement: fixed };
            }
        },
        {
            pattern: new RegExp(`${START}(${EXCEPTION_STEMS.join("|")})[ ${ZWNJ}](ترین|تر)${END}`, "g"),
            check: (m) => ({
                message: `«${m[1]}${m[2]}» از استثناهای قاعده است و پیوسته نوشته می‌شود`,
                replacement: m[1] + m[2]
            })
        },
        {
            // «بزرگ تر»: «تر» after a known adjective is the comparative, not «wet»
            // «لباس تر را پهن کرد»: before «را» (and the spoken «رو», 1.5.2) it is the adjective «wet»
            pattern: new RegExp(`${START}(${LETTER}+) +(تری|تر)${END}(?! +(?:از|را|رو)${END})`, "g"),
            check: (m) => {
                if (!(ADJECTIVES.has(m[1]) || ANY_ADJECTIVE.has(m[1]) || spokenAdjective(m[1])) || BLOCKED.has(m[1]) || NOT_A_STEM.has(m[1])) return null;
                const fixed = joinWithHalfSpace(m[1], m[2]);
                return { message: `«${m[2]}» با نیم‌فاصله/بی‌فاصله به صفت می‌چسبد: «${fixed}»`, replacement: fixed };
            }
        },
        {
            pattern: new RegExp(`${START}(${WORD}) +(ترین)${END}`, "g"),
            check: (m) => {
                if (EXCEPTION_STEMS.includes(m[1]) || NOT_A_STEM.has(m[1])) return null;
                return {
                    message: "«ترین» با نیم‌فاصله به کلمۀ پیش از خود می‌چسبد",
                    replacement: joinWithHalfSpace(m[1].replace(/\u200c+$/, ""), m[2])
                };
            }
        },
        {
            pattern: new RegExp(`${START}(${WORD}) +(تر)(?= +از${END})`, "g"),
            check: (m) => {
                if (EXCEPTION_STEMS.includes(m[1]) || NOT_A_STEM.has(m[1])) return null;
                return {
                    message: "«تر» با نیم‌فاصله به کلمۀ پیش از خود می‌چسبد",
                    replacement: joinWithHalfSpace(m[1], m[2])
                };
            }
        }
    ]
}));
