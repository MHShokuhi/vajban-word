/*
 * «ب»، «ن»، «م» پیش از فعل‌هایی که با «ا» یا «آ» شروع می‌شوند
 *
 * دستور خط، «به»، تبصرۀ ۲ و ۳ (ص ۳۸–۳۹):
 *   هرگاه «بای زینت یا بای تأکید»، «نون نفی و نهی» یا «میم نهی» بر سر افعالی
 *   بیایند که با الفِ مفتوح یا مضموم آغاز می‌شوند … «الف» در نوشتن حذف
 *   می‌شود و به‌جای آن صامت میانجی «ی» می‌آید: بینجامد، بینداز، بینگیخت،
 *   میفکن، نیفتاد
 *   یادآوری: «الف» در مشتقّاتِ فعل «ایستادن» حذف نمی‌شود: بِایست، نَایستد
 *   تبصرۀ ۳: … افعالی که با «آ» آغاز می‌شوند … «ی» میانجی افزوده می‌شود:
 *   بیاموز، میازار، نیافرید
 *
 * - «بانداز»، «بیانداز» ← «بینداز»؛ «نافتاد» ← «نیفتاد»
 * - «بآموز»، «نآمد» ← «بیاموز»، «نیامد»
 * - «م» (میم نهی، «مآزار» ← «میازار») فقط پیشنهاد (آبی): «مایی» بیشتر «ما» + «یی» است (۱.۶.۱۵).
 * - «نون نفی» جدا از فعل (۱.۱۴.۰): «ن خواند» ← «نخواند»، «ن یفتاد» ← «نیفتاد»، «ن می‌خواند» ← «نمی‌خواند».
 */
import { createPatternRule } from "../util/pattern-rule";
import { START, END, LETTER, LETTER_RANGE, ZWNJ } from "../util/persian";
import { isKnown } from "../util/words";
import { corpusBucket } from "../util/speller";
import { verbForm, isPresentStem } from "./mi-prefix";

const SOURCE = "دستور خط، «به»، تبصرۀ ۲ و ۳، ص ۳۸–۳۹";

/** «ن» alone is no word: the letter's name («حرف ن»، «نون») or a list of letters («م، ن، و») only. */
const LETTER_NAME_BEFORE = /(?:حرف|حروف|نون|نام|علامت|نشانۀ|نشانه|نشانه‌ی|سورۀ|سوره|سوره‌ی)\s*[«"]?\s*$|(?:^|[\s،,(«])[آ-ی]\s*[،,]\s*$/;

export default createPatternRule(() => ({
    source: SOURCE,
    checks: [
        {
            // «ن خواند» ← «نخواند»: «نون نفی» written apart from the verb (1.14.0)
            pattern: new RegExp(`${START}ن +(${LETTER}[${LETTER_RANGE}${ZWNJ}]*)${END}`, "g"),
            check: (m) => {
                const rest = m[1];
                if (LETTER_NAME_BEFORE.test(m.input.slice(Math.max(0, m.index - 20), m.index))) return null;
                // the end of the word before, broken off: «بیرو ن آورید» is «بیرون آورید»
                const prev = m.input.slice(Math.max(0, m.index - 30), m.index).match(/([\p{L}\u200c]+) +$/u)?.[1];
                if (prev && isKnown(prev + "ن")) return null;
                const mi = rest.match(new RegExp(`^می${ZWNJ}?(.+)$`));
                const ok = mi ? !!verbForm(mi[1]) : !!verbForm(rest) || (rest.startsWith("ی") && !isKnown(rest) && (isKnown("ن" + rest) || !!verbForm("ا" + rest.slice(1)) || !!verbForm("آ" + rest.slice(1).replace(/^ا/, ""))));
                if (!ok || isKnown(rest) && !verbForm(mi ? mi[1] : rest)) return null;
                // (before «ا/آ» the alef goes and «ی» comes in: «ن آورید» ← «نیاورید»، «ن افتاد» ← «نیفتاد»)
                const fixed = mi ? "نمی" + ZWNJ + mi[1] : rest[0] === "آ" ? "نیا" + rest.slice(1) : rest[0] === "ا" ? "نی" + rest.slice(1) : "ن" + rest;
                return { message: `«ن» (نون نفی) به فعل می‌چسبد: «${fixed}»`, replacement: fixed };
            }
        },
        {
            pattern: new RegExp(`${START}(ب|ن|م)(ی)?([اآ])(${LETTER}+)${END}`, "g"),
            check: (m) => {
                const [word, prefix, , alef, rest] = m;
                if (isKnown(word)) return null;
                // «بازاری» = «بازار» + «ی», «نادانی» = «نادان» + «ی»: not verbs
                if (word.endsWith("ی") && isKnown(word.slice(0, -1))) return null;
                // «باورم» = «باور» + «م» (my belief), «باورش»، «بادامو»: a known word with a pronoun or the
                // spoken «را», not «ب» + «آورم» (1.6.1)
                const clitic = word.match(/^(.{3,}?)(م|ت|ش|مان|تان|شان|مون|تون|شون|ها|و|رو)$/);
                if (clitic && isKnown(clitic[1]) && ((corpusBucket(clitic[1]) ?? 0) >= 8 || clitic[1].length >= 4)) return null;
                if (verbForm(word) || isPresentStem(word)) return null; // «ماند» is a verb, not م + «اند»
                if (rest.startsWith("یست")) return null; // ایستادن keeps its alef: بایست
                // «نیافت» = ن + «یافت», «بیابد» = ب + «یابد»: already correct
                const afterPrefix = word.slice(1);
                if (afterPrefix.startsWith("ی") && (verbForm(afterPrefix) || isPresentStem(afterPrefix))) return null;
                const candidates = alef === "آ" ? ["آ" + rest] : ["ا" + rest, "آ" + rest];
                for (const stemForm of candidates) {
                    const form = verbForm(stemForm) ?? (isPresentStem(stemForm) ? stemForm : null); // imperative: bare stem
                    if (!form) continue;
                    const fixed = form.startsWith("آ") ? prefix + "یا" + form.slice(1) : prefix + "ی" + form.slice(1);
                    if (fixed === word) return null;
                    // «میم نهی» is literary and rare («میازار»); «مایی» is mostly «ما» + «یی» («تو مثل خواهر مایی»): a blue
                    // suggestion, never red (1.6.15, the owner)
                    if (prefix === "م") {
                        return {
                            message: `اگر «م» نشانۀ نهی است، پیش از فعلی که با «${form[0]}» شروع می‌شود با «ی» میانجی می‌آید: «${fixed}»`,
                            replacement: fixed,
                            fix: false,
                            kind: "suggestion"
                        };
                    }
                    // «بآهنگ»: the imperative of a bare stem, or «به» joined to a word of the same letters («به آهنگ»),
                    // as old books print it: a choice, never red (1.14.0)
                    if (prefix === "ب" && form === stemForm && !verbForm(stemForm) && isKnown(stemForm)) {
                        return {
                            message: `اگر فعل امر است: «${fixed}»؛ اگر «به» + «${stemForm}» است: «به ${stemForm}»`,
                            replacement: "به " + stemForm,
                            alternatives: [fixed],
                            fix: false
                        };
                    }
                    return {
                        message: `پیش از فعلی که با «${form[0]}» شروع می‌شود، «${prefix}» با «ی» میانجی می‌آید: «${fixed}»`,
                        replacement: fixed
                    };
                }
                return null;
            }
        }
    ]
}));
