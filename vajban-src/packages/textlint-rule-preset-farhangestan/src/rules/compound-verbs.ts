/*
 * مصدرهای مرکّب و فعل‌های گروهی
 *
 * دستور خط، ترکیب‌ها، ج-۲ (ص ۶۷–۶۸):
 *   در مصدرهای مرکّب و مصدرهای گروهی، همکرد (به‏صورت مصدری یا صرف‏شده) با
 *   یک فاصلۀ کامل از جزء غیرهمکرد نوشته می‏شود: اختصاص دادن، اختصاص داده
 *   بودیم، به دست آوردن، سخن گفتن، سخن گفتم
 *   تبصرۀ ۱: صورت‏های مشتق … (اسم‌مصدرها، صفت‏های فاعلی و مفعولی) با
 *   نیم‌فاصله: تصمیم‏گیرنده، فیلم‌برداری، یاری‏دهنده
 *
 * - «صحبت‌کرد»، «صحبت‌می‌کنیم»، «تمام‌شدن» (نیم‌فاصله) ← «صحبت کرد»…
 * - فقط صورت‌های صرف‌شده و مصدرِ همکردهای «کردن، شدن، نمودن، گردیدن، دادن،
 *   گرفتن، داشتن، زدن، گفتن، یافتن».
 *   صفت مفعولی («ساخته‌شده»، «تمام‌شده») عمداً گرفته نمی‌شود، چون طبق تبصرۀ ۱
 *   با نیم‌فاصله درست است.
 * - اگر شکل پیوسته واژۀ شناخته‌شده‌ای باشد («عملکرد»، «رویکرد») دست نمی‌خورد.
 * - 1.6.17، تبصرۀ ۱: اسم و صفتِ ساخته از فعل مرکّب (ستاک حال + «ی» یا «نده») جدا نوشته شده ← با نیم‌فاصله:
 *   «تصمیم گیری» ← «تصمیم‌گیری»، «فیلم برداری» ← «فیلم‌برداری»، «یاری دهنده» ← «یاری‌دهنده»، «به کار گیری» ←
 *   «به‌کارگیری». فقط ستاک‌های «گیر، ساز، بردار، گذار، پذیر، رسان، یاب، نویس، خوان» (+ «ی») و «کن، ده، گیر، ساز»
 *   (+ «نده»)، و فقط وقتی جزء نخست با همان ستاک در فرهنگ املایی یا واژه‌نامۀ Hazm ترکیب شناخته‌شده‌ای دارد
 *   («تصمیم‌گیری»، «تصمیم‌گیرنده»). خود فعل («تصمیم می‌گیرد»، «تصمیم گرفت») و صفت مفعولی («ساخته شده») جدا می‌ماند.
 */
import { createPatternRule, PatternResult } from "../util/pattern-rule";
import { START, END, LETTER, ZWNJ, WORD_CHAR, NON_JOINING } from "../util/persian";
import { isKnown, isDictionaryWord, FARHANG } from "../util/words";
import hazmCompounds from "../dict/hazm-compounds.json";
import spaced from "../dict/spaced-compounds.json";
import { wordsBack } from "../util/tail";

const SOURCE = "دستور خط، ترکیب‌ها، ج-۲، ص ۶۷–۶۸";

// «دادن، گرفتن، داشتن، زدن، گفتن، یافتن» too, but not their bare present stems,
// which are also suffixes («-ده»، «-گیر»، «-دار»، «-زن»، «-گو»، «-یاب»)
const PAST_STEMS = ["کرد", "شد", "نمود", "گردید", "داد", "گرفت", "داشت", "زد", "گفت", "یافت"];
const PRESENT_STEMS = ["کن", "شو", "نما", "گرد", "ده", "گیر", "دار", "زن", "گوی", "یاب"];
const PERSON = ["", "م", "ی", "یم", "ید", "ند"];
const PRESENT_PERSON = ["م", "ی", "د", "یم", "ید", "ند"];

const FORMS = new Set<string>();
for (const s of PAST_STEMS) {
    FORMS.add(s + "ن"); // infinitive
    for (const p of PERSON) FORMS.add(s + p);
}
for (const s of PRESENT_STEMS) {
    for (const p of PRESENT_PERSON) {
        FORMS.add("می" + ZWNJ + s + p);
        FORMS.add("نمی" + ZWNJ + s + p);
    }
}
/** Nouns the book writes with a ZWNJ (ج-۲، تبصرۀ ۲، استثنا). */
const ZWNJ_NOUNS = new Set(["برون‌رفت", "بوم‌نگاشت", "بیرون‌شد", "ته‌نشست"]);

// subjunctive without «ب» («صحبت‌کنم»، «ساخته‌شود»). Only کن/شو: «-گرد» and «-نما»
// are also suffixes («جهان‌گرد»، «جهان‌نما»).
for (const s of ["کن", "شو"]) {
    for (const p of PRESENT_PERSON) FORMS.add(s + p);
}

/** The light verbs this rule separates (1.9.0: joined-words leaves «صحبت‌کرد» to it). */
export const LIGHT_VERB_FORMS: ReadonlySet<string> = FORMS;

const ALTERNATION = [...FORMS].sort((a, b) => b.length - a.length).join("|");


/*
 * 1.6.17: the nouns and adjectives made from a compound verb (تبصرۀ ۱: «به‌کارگیری، تصمیم‌گیرنده، فیلم‌برداری،
 * یاری‌دهنده»), written apart. Which first parts make a compound with which stem: the forms the farhang and Hazm's
 * word list write with a ZWNJ or joined (any form of the stem: «تصمیم‌گیری» makes «تصمیم گیرنده» known too).
 */
const S_DERIVED = "دستور خط، ترکیب‌ها، ج-۲، تبصرۀ ۱، ص ۶۸";
/** stem + «ی» (a verbal noun) */
const NOUN_STEMS = ["گیر", "ساز", "بردار", "گذار", "پذیر", "رسان", "یاب", "نویس", "خوان"];
/** stem + «نده» (an agent) */
const AGENT_STEMS = ["کن", "ده", "گیر", "ساز"];
const DERIVED_END = new RegExp(`^(?:(${NOUN_STEMS.join("|")})ی|(${AGENT_STEMS.join("|")})(?:نده|ندگان|ندگی))$`);
/** first parts that are not a noun or an adjective of their own: a preverb, a preposition, a pronoun */
const NOT_FIRST = new Set(["در", "بر", "باز", "فرا", "فرو", "ور", "وا", "پس", "پیش", "به", "از", "با", "بی", "نا", "هم", "می", "خود", "خویش", "دست", "سر", "پا", "رو", "دل"]);
/** A compound infinitive says the same («یاری‌گرفتن»: «یاری گیری»). */
const INFINITIVE_STEM: Record<string, string> = {
    گرفتن: "گیر", ساختن: "ساز", برداشتن: "بردار", گذاشتن: "گذار", گذاردن: "گذار", پذیرفتن: "پذیر", رساندن: "رسان",
    رسانیدن: "رسان", یافتن: "یاب", نوشتن: "نویس", خواندن: "خوان", کردن: "کن", دادن: "ده"
};
/** stem → the first parts known with it, and the form each known word is written in (letters → form) */
const FIRSTS = new Map<string, Set<string>>();
const FORMS_BY_LETTERS = new Map<string, string>();
function noteForm(form: string) {
    const letters = form.replace(/\u200c/g, "");
    if (!form.includes(ZWNJ)) return;
    const cut = form.lastIndexOf(ZWNJ);
    const first = form.slice(0, cut);
    const last = form.slice(cut + 1);
    const d = DERIVED_END.exec(last);
    const stem = d ? d[1] ?? d[2] : INFINITIVE_STEM[last];
    if (!stem || NOT_FIRST.has(first) || first.length < 2) return;
    if (!FIRSTS.has(stem)) FIRSTS.set(stem, new Set());
    FIRSTS.get(stem)!.add(first);
    if (d && !FORMS_BY_LETTERS.has(letters)) FORMS_BY_LETTERS.set(letters, form);
}
for (const v of Object.values((hazmCompounds as { pairs: Record<string, string> }).pairs)) noteForm(v);
for (const [preferred, others] of Object.values(FARHANG)) for (const f of [preferred ?? "", ...others]) if (f) noteForm(f);
for (const e of (spaced as { entries: Array<{ to: string }> }).entries) noteForm(e.to.replace(/هٔ/g, "ه"));
/**
 * The spaced forms spaced-compounds already marks red (the farhang's pairs that cannot be two words): left to it, one
 * card per word. Not its «X گیری»، «X یابی», which it leaves alone (they look like the verb «گیری» to it).
 */
const SPACED_RED = new Set<string>();
for (const e of (spaced as { entries: Array<{ spaced: string; amb?: boolean }> }).entries) if (!e.amb) SPACED_RED.add(e.spaced);
for (const r of (spaced as unknown as { more: Array<[string, string | number, number, number]> }).more) if ((r[3] & 1) === 0) SPACED_RED.add(r[0]);
/** The farhang's own form of a word, if it has one (it may be joined: «پیشگیری»). */
function farhangForm(letters: string): string | null {
    const row = FARHANG[letters];
    return row ? row[0] : null;
}
/**
 * The 2nd-person verb («you take»): after «تو» the stem + «ی» may be a verb («تو فیلم برداری»), and before «؟». (On
 * blogs and Wikipedia after «اگر، باید، که، تا» it was the noun every time: «اگر فرهنگ سازی صحیح نباشد».)
 */
const VERB_BEFORE = new Set(["تو"]);

function derived(m: RegExpExecArray): PatternResult | null {
    const [, first, space, last, rest] = m;
    const whole = first + space + last + rest;
    const d = DERIVED_END.exec(last);
    if (!d) return null;
    const stem = d[1] ?? d[2];
    if (!FIRSTS.get(stem)?.has(first)) return null;
    // «سازنده»، «گیرنده» are words of their own («فرهنگِ سازندۀ آن»، «انتقاد سازنده»): only the agent the lists
    // write as one word («تصمیم‌گیرنده»)
    if (d[2] && /^(ساز|گیر)$/.test(stem) && !farhangForm(first + last.replace(/ندگان$|ندگی$/, "نده")) && !FORMS_BY_LETTERS.has(first + last.replace(/ندگان$|ندگی$/, "نده"))) return null;
    if (SPACED_RED.has(`${first} ${last}`) && !/^(گیری|یابی)$/.test(last)) return null;
    // stem + «ی» after «تو، اگر، باید…» or before «؟»: maybe the verb («تو فیلم برداری؟»)
    const prev = wordsBack(m.input, m.index, 1)[0];
    const after = m.input.slice(m.index + whole.length);
    if (d[1] && (VERB_BEFORE.has(prev) || /^\s*[؟?]/.test(after))) return null;
    const letters = first + last;
    const known = farhangForm(letters) ?? FORMS_BY_LETTERS.get(letters);
    let to = known ?? first + (NON_JOINING.includes(first[first.length - 1]) ? "" : ZWNJ) + last;
    to = to.replace(new RegExp(`(?<=[${NON_JOINING}])\u200c`, "g"), "");
    if (to.replace(/\u200c/g, "") !== letters) return null;
    return {
        message: `صورت‌های مشتق از فعل مرکّب با نیم‌فاصله یا پیوسته نوشته می‌شوند: «${to}${rest}»`,
        replacement: to,
        end: first.length + m[2].length + last.length,
        source: S_DERIVED
    };
}

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            pattern: new RegExp(`${START}(${LETTER}{2,})${ZWNJ}(${ALTERNATION})${END}`, "g"),
            check: (m) => {
                const [, noun, verb] = m;
                if (isKnown(noun + verb)) return null; // «عملکرد»، «رویکرد»
                if (verb.endsWith("ی") && isKnown(noun + verb.slice(0, -1))) return null; // «روی‌کردی» = «رویکرد» + «ی»
                if (ZWNJ_NOUNS.has(m[0])) return null;
                if (isDictionaryWord(m[0])) return null; // «خوش‌نمود»، «برون‌شد»: dictionary words, not verbs
                // «می‌شد» is one verb (also with Arabic «ي/ى»); «دربرمی‌گرفت»: a preverb before «می»
                if (/(^|^(بر|در|باز|فرا|فرو|ور|وا|دربر))ن?م[یيى]$|^هم[یيى]$/.test(noun)) return null;
                // «رانمی‌کنند»: a word run into «نمی‌کنند» («را نمی‌کنند»), not «رانمی» + «کنند» (1.14.0)
                const mi = noun.match(/^(.{2,}?)(ن?می)$/);
                if (mi && !isKnown(noun)) {
                    if (!isKnown(mi[1])) return null;
                    return { message: `«${mi[1]}» با فاصلۀ کامل از فعل «${mi[2]}${ZWNJ}${verb}» نوشته می‌شود`, replacement: `${mi[1]} ${mi[2]}${ZWNJ}${verb}` };
                }
                return {
                    message: `همکرد «${verb}» با فاصلۀ کامل از «${noun}» نوشته می‌شود`,
                    replacement: `${noun} ${verb}`
                };
            }
        },
        {
            // 1.6.17: «تصمیم گیری» ← «تصمیم‌گیری»، «یاری دهنده» ← «یاری‌دهنده» (the last word up to a ZWNJ: «‌ها» stays)
            // (the second word in a lookahead: «این یاری گیری» tries «این یاری», then «یاری گیری»)
            pattern: new RegExp(`${START}(${LETTER}${WORD_CHAR}*)(?=([ \\u00A0]+)(${LETTER}+)((?:${ZWNJ}${WORD_CHAR}*)?)${END})`, "g"),
            check: derived
        },
        {
            // «به کار گیری»، «بکار گیری»، «به‌کار گیری»، «به کارگیری» ← «به‌کارگیری» (the book's own form)
            pattern: new RegExp(`${START}(?:به[ \\u00A0${ZWNJ}]?|ب)کار(?:[ \\u00A0${ZWNJ}]?)گیر(ی|نده|ندگان)(?=${ZWNJ}|${END})`, "g"),
            check: (m) => {
                const to = `به${ZWNJ}کارگیر${m[1]}`;
                if (m[0] === to) return null;
                const prev = wordsBack(m.input, m.index, 1)[0];
                if (m[1] === "ی" && (VERB_BEFORE.has(prev) || /^\s*[؟?]/.test(m.input.slice(m.index + m[0].length)))) return null;
                return { message: `صورت‌های مشتق از فعل مرکّب با نیم‌فاصله یا پیوسته نوشته می‌شوند: «${to}»`, replacement: to, source: S_DERIVED };
            }
        }
    ]
}));
