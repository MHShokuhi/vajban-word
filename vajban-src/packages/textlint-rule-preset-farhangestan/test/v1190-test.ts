import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";

/*
 * 1.19.0 (a reader: «می‌طونستم اجاظه ندم», «می‌طونستم» got no card): a word beginning «می/نمی» is no longer let off the
 * card of no list; the spoken verbs are known from the data (Hazm's stems, the colloquial bank, the bank's «ان/ون»):
 * - one sure homophone letter from a known verb, also a spoken one: red, a button;
 * - a «می» word nothing knows: yellow, in no list.
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const card = (text: string, n = 1) => ({ text, output: text, errors: Array.from({ length: n }, () => ({})) });
new TextLintTester().run("spelling: «می» words (1.19.0)", spelling, {
    valid: ["می‌خواد بره خونه.", "می‌خوابونم بچه رو.", "داره می‌پوشوندش.", "نمی‌تونستم بیام.", "می‌گیا، گوش نمی‌دی.", "ما می‌توانستیم برویم.", "داره می‌آد خونه.", "فردا نمی‌آم.", "می‌آریمش.", "این اتفاق میوفته.", "نمیوفته که."],
    invalid: [
        { text: "می‌طونستم اجازه ندم.", output: "می‌طونستم اجازه ندم.", errors: [{ message: `«می‌طونستم» غلط املایی است و یک حرف هم‌صدا جابه‌جا شده: «می‌تونستم»${SRC}` }] },
        { text: "ما می‌طوانستیم برویم.", output: "ما می‌طوانستیم برویم.", errors: [{ message: `«می‌طوانستیم» غلط املایی است و یک حرف هم‌صدا جابه‌جا شده: «می‌توانستیم»${SRC}` }] },
        card("او می‌بنم را گفت."),
        card("می‌کوییدند و رفتند."),
        { text: "آنها میگوبند که رفت.", output: "آنها میگوبند که رفت.", errors: [{ message: `«میگوبند» در فارسی واژه نیست؛ درستش «می‌گویند» است${SRC}` }] }
    ]
});
