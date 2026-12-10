import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import joinedWords from "../src/rules/joined-words";

/*
 * 1.15.0: a word that exists nowhere (not in the Wikipedia lexicon, the word lists, Lilak, the blogs' words or the names),
 * one frequent word a typing slip away: red, made by «درست‌کن» («خاسیت این پلتورم صعیف چیست» had no card).
 */
const tester = new TextLintTester();
const fixed = (text: string, output: string, count = 1) => ({ text, output, errors: Array.from({ length: count }, () => ({})) });
const asked = (text: string, count = 1) => ({ text, errors: Array.from({ length: count }, () => ({})) });

tester.run("spelling: a word that exists nowhere (1.15.0)", spelling, {
    valid: [
        // known words with endings, each part common
        "کودکمان را دوست داریم.",
        "به همکارتان بگویید.",
        "سوالم این است.",
        // a word of Lilak
        "این قاشقدان است.",
        // «و» run into a word, two words run together: other checks
        "هموطنان مسلمانمان آمدند.",
        // a name in a list
    ],
    invalid: [
        // red, with the correction as a button: «درست‌کن» does not make it (not measured right every time yet)
        asked("خاسیت این چیست؟"),
        // the owner's sentence: two reds and a guess
        asked("خاسیت این پلتورم صعیف چیست", 3),
        asked("او مرد صعیفی است."),
        asked("این داشکده بزرگ است."),
        asked("در داشکده‌ها درس می‌دهند."),
        asked("روی ذمین نشست."),
        // one letter changed for another: a guess, yellow
        asked("این پلتورم خوب است.")
    ]
});

// «نیاید» is «نیا» + «ید» (come), not «نی» (reed) + «اید» (1.15.0, the owner's screenshot)
tester.run("joined-words: «نیاید»، «بیایید» are verbs (1.15.0)", joinedWords, {
    valid: ["او نباید بیاید و نیاید.", "شما نیایید.", "بیایید برویم.", "نیایم بهتر است."],
    invalid: [fixed("شما دیوانهاید.", "شما دیوانه‌اید.")]
});
