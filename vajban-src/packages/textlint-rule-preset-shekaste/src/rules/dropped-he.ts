/*
 * «حوصلم» ← «حوصله‌ام» / «حوصله‌م» (1.21.0, a comparison with another checker): a word of silent «ه» with a pronoun, the
 * «ه» dropped. The «ه» stays, in the written form and in the spoken one (دستور خط، «ه»ی غیرملفوظ؛ اصول شکسته‌نویسی).
 * Only when what is left is no word («حوصل») and the word with «ه» is a dictionary word seen in Wikipedia; never a token
 * that is a word itself («خونم»، «کلم»، «بچم» stays: «بچ» is no word but «بچم» is common in blogs). Not made silently.
 * Every sentence, spoken or written.
 */
import { createPatternRule, START, END, LETTER, isKnown, corpusBucket, verbForm, writtenForm } from "textlint-rule-preset-farhangestan/util";

const Z = "\u200c";
const WRITTEN: Record<string, string> = { م: "ام", ت: "ات", ش: "اش", مون: "مان", تون: "تان", شون: "شان" };

export default createPatternRule(() => ({
    source: "دستور خط، «ه»ی غیرملفوظ؛ اصول شکسته‌نویسی، علی صلح‌جو",
    checks: [
        {
            pattern: new RegExp(`${START}(${LETTER}{2,}?)(مون|تون|شون|م|ت|ش)${END}`, "g"),
            check: (m) => {
                const base = m[1];
                const full = base + "ه";
                if (isKnown(m[0]) || (corpusBucket(m[0]) ?? -1) >= 4 || isKnown(base) || (corpusBucket(base) ?? -1) >= 4) return null;
                if (!isKnown(full) || (corpusBucket(full) ?? -1) < 5) return null;
                // an Arabic sentence: «بداهم بذلك» (a «ة» or «ذلك/هذا»; never «ال…»، «أ»، a tanwin or Arabic-keyboard «ي/ك» alone: «الان»، «تأثیر»، «اصلاً»، «خيلي»)
                if (/ة|(?:^|[^\p{L}])[بلکك]?(?:ذلك|هذا|ذلک)(?![\p{L}])/u.test(m.input.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30))) return null;
                // a spoken verb, not a noun: «می خوام» is «می‌خواهم» («خواه» is a stem), «بخوام»
                if (/(?:^|[^\p{L}\u200c])(?:ن?می[ \u200c]?|ب)$/u.test(m.input.slice(Math.max(0, m.index - 4), m.index)) || verbForm(m[0]) || verbForm(full + m[2]) || writtenForm(m[0])) return null;
                const written = full + Z + WRITTEN[m[2]];
                const said = full + Z + m[2];
                return {
                    message: `«${m[0]}» همان «${full}» با ضمیر است و «ه» نمی‌افتد: «${written}» (در گفتار «${said}»)`,
                    replacement: written,
                    alternatives: written === said ? [] : [said],
                    fix: false
                };
            }
        }
    ]
}));
