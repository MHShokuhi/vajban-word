/*
 * املای شکل شکسته (since 1.5.0), in spoken sentences only (the page finds them by itself).
 *
 * - «میگه، میرم، میدم، نمیدونم» ← «می‌گه، می‌رم، می‌دم، نمی‌دونم»: «می» با نیم‌فاصله به فعل
 *   می‌چسبد، در شکل شکسته هم (دستور خط، «می و همی»، ص ۳۹). Not the «-ون» verbs the over-broken
 *   rule writes in full («بخونمش» ← «بخوانمش»).
 * - «توصورتم» ← «تو صورتم»: «تو» (در) جدا از واژهٔ بعد. A judgement (it may be a word), yellow.
 *   1.6.15 (the owner: «اگر این ۴۰ تومنو داده بودند»): a token that is also a word + the spoken «را» («تومن» + «و») gets
 *   «تومن رو» as well, first after a number or before a verb. Still yellow, never made silently.
 */
import { createPatternRule, START, END, LETTER, isKnown, spoken, knownish, corpusBucket, verbForm, afterLoneMi, toJoined } from "textlint-rule-preset-farhangestan/util";

const Z = "‌";

export default createPatternRule(() => ({
    source: "دستور خط، «می و همی»، ص ۳۹",
    checks: [
        {
            pattern: new RegExp(`${START}(ن?می)(${LETTER}{2,})${END}`, "g"),
            check: (m) => {
                // «می میرم»: «میرم» is the verb after a lone «می» (→ «می‌میرم»), not «می‌رم» (1.6.6)
                if (afterLoneMi(m.input, m.index) && verbForm(m[0])) return null;
                const s = spoken(m[0]);
                // «میتونید»: the pattern for «-ون» gives «میتوانید» without the half-space; still «می» + a verb (1.6.2)
                if (!s || !(/^ن?می‌/.test(s.formal) || (/^ن?می/.test(s.formal) && verbForm(s.formal.replace(/^ن?می/, ""))))) return null;
                // «میدونم» → «می‌دونم» too (1.6.0): the over-broken rule's «می‌دانم» is a recommendation (blue) after it
                // «میاد، میارم» → «می‌آد، می‌آرم»: the «آ» of «آمدن، آوردن» comes back after the half-space (1.6.0)
                const fixed = m[1] + Z + (m[2].startsWith("ا") ? "آ" + m[2].slice(1) : m[2]);
                return { message: `در شکل شکسته هم «${m[1]}» با نیم‌فاصله به فعل می‌چسبد: «${fixed}»`, replacement: fixed };
            }
        },
        {
            // «توصورتم» → «تو صورتم»
            pattern: new RegExp(`${START}تو(${LETTER}{3,})${END}`, "g"),
            check: (m) => {
                if (isKnown(m[0]) || (corpusBucket(m[0]) ?? -1) >= 4 || !(knownish(m[1]) || spoken(m[1]))) return null;
                const fixed = "تو " + m[1];
                // «تومنو» is also «تومن» + «و» (the spoken «را»): «تومن رو»; «تومنی»، «تومنیا» are words as written (1.6.15)
                const j = toJoined(m[0], fixed, m.input, m.index);
                if (j?.none) return null;
                if (j) {
                    return {
                        message: `اگر «تو» (به معنای «در») است، از واژۀ بعد جدا نوشته می‌شود: «${fixed}»؛ و اگر «${j.word}» + «و» (را) است: «${j.word} رو»`,
                        replacement: j.first,
                        alternatives: [j.second],
                        fix: false,
                        source: "دستور خط، «حروف اضافه»؛ اصول شکسته‌نویسی"
                    };
                }
                return {
                    message: `اگر «تو» (به معنای «در») است، از واژۀ بعد جدا نوشته می‌شود: «${fixed}»`,
                    replacement: fixed,
                    fix: false,
                    source: "دستور خط، «حروف اضافه»؛ اصول شکسته‌نویسی"
                };
            }
        }
    ]
}));
