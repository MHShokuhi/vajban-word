import TextLintTester from "textlint-tester";
import punctuation from "../src/rules/punctuation";
import joinedWords from "../src/rules/joined-words";
import { z } from "./helpers";

/*
 * 1.9.0: a missing space beside a guillemet; «که» glued to the word before; a ZWNJ between two separate words.
 */
const tester = new TextLintTester();
const fixed = (text: string, output: string, count = 1) => ({ text: z(text), output: z(output), errors: Array.from({ length: count }, () => ({})) });
/** A yellow card: reported, no fix without the option `suggestions`. */
const asked = (text: string) => ({ text: z(text), output: z(text), errors: [{}] });

tester.run("punctuation: a space beside a guillemet (1.9.0)", punctuation, {
    valid: [
        "کتاب «رسا»ی او، «خانه»اش، «کتاب»ها و «سایت»هایی که «قال الأستاذ»هاست.",
        "او «خیر» گفت و «سلام»، رفت.",
        "«او گفت «خیر» و رفت» و آمد.",
        // Latin and digits around
        "the «word»s and «2»x"
    ],
    invalid: [
        fixed("«خیر»گفت و رفت.", "«خیر» گفت و رفت."),
        fixed("همین‌که«خیر» گفت", "همین‌که «خیر» گفت"),
        fixed("او بودکه«خیر» گفت", "او بودکه «خیر» گفت"),
        fixed("ولی«خیر» گفت", "ولی «خیر» گفت"),
        fixed("ظهر«خیر» گفت", "ظهر «خیر» گفت"),
        fixed("به«خیر» و و«شر» رسید", "به «خیر» و و «شر» رسید", 2),
        fixed("کلمۀ «خیر»را گفت", "کلمۀ «خیر» را گفت"),
        fixed("«جهش»هایى را دید و «خیر»می‌گفت", "«جهش»هایى را دید و «خیر» می‌گفت"),
        // straight quotes: converted first, then no second card
        { text: 'او "خیر"گفت', output: "او «خیر» گفت", errors: [{}] }
    ]
});

tester.run("joined-words: «که» glued to the word before (1.9.0)", joinedWords, {
    valid: [
        z("اینکه آنکه این‹که آن‹که همین‹که همان‹که چنان‹که چون‹که بلکه درحالی‹که درصورتی‹که آن‹گاه‹که زیراکه آنجاکه ازآنجاکه وقتی‹که"),
        z("بااینکه بی‹آنکه مگراینکه از آنجایی‹که"),
        "کوچکه تیکه یکه نازکه کودکه مملوکه کاکه",
        "او رفت که بیاید."
    ],
    invalid: [
        fixed("می‌بینم‌که", "می‌بینم که"),
        fixed("بدهم‌که", "بدهم که"),
        fixed("نیست‌که", "نیست که"),
        fixed("داشت‌که", "داشت که"),
        fixed("می‌کردکه", "می‌کرد که"),
        fixed("بودکه", "بود که"),
        fixed("آبی‌که", "آبی که"),
        fixed("خورشی‌که", "خورشی که"),
        fixed("می‌زدی‌که", "می‌زدی که"),
        fixed("نداشتی‌که", "نداشتی که"),
        // not a verb or a noun: asked
        asked("من‹که غریبه نیستم"),
        asked("امروزکه رفتم")
    ]
});

tester.run("joined-words: a ZWNJ between two words (1.9.0)", joinedWords, {
    valid: [
        // the clitics, the adjectival «‌شده», a known compound, the book's «پیش‌از»
        z("رفته‹ام رفته‹ای رفته‹اند نوشته‹شده ساخته‹شده دانش‹آموز پیش‹بینی پیش‹از پس‹از کتاب‹ها"),
        // «است» is copula-attachment's; a light verb after one word compound-verbs'
        z("آمده‹است صحبت‹کرد"),
        // letters of a name, a suffix-like second word
        z("جی‹کی ان‹آی بافت‹دهی پارسی‹زاد گویش‹شناختی آلمانی‹سازی")
    ],
    invalid: [
        fixed("رفته‌بود", "رفته بود"),
        fixed("داشته‌باشی", "داشته باشی"),
        fixed("رفته‌باشد", "رفته باشد"),
        fixed("گفته‌بودند", "گفته بودند"),
        fixed("قرارگرفته‌بود", "قرارگرفته بود"),
        fixed("کتاب‌را دید", "کتاب را دید"),
        asked("من‌هم"),
        asked("وقت‌آن"),
        asked("می‌گویم‌آدم"),
        asked("برویم‌ولی"),
        asked("داری‌کمی"),
        asked("خیال‌کن"),
        asked("صرفه‌جویی‌کنیم"),
        { text: "شنیدن‌کی‌بود", output: "شنیدن‌کی‌بود", errors: [{}, {}] }
    ]
});
