import assert from "assert";
import TextLintTester from "textlint-tester";
import miPrefix from "../src/rules/mi-prefix";
import punctuation from "../src/rules/punctuation";
import { recurs } from "../src/rules/spelling";
import { spoken } from "../src/util/colloquial";
import { spellingCheck, inLexicon, MAX_WORD } from "../src/util/speller";
import { tail, tail1, tokenBefore, wordsBack } from "../src/util/tail";
import { inv } from "./helpers";

/*
 * 1.6.18: the findings of the read-only review that live in the rules. (The page's: packages/web/test/v1618-*.)
 */

// I2: «می» (wine) before «است/هست/نیست» or a word in «ست» that is no verb: it was joined silently («می‌است»), and then a
// red card asked «است» back, on every keystroke
new TextLintTester().run("mi-prefix: «می است» (1.6.18)", miPrefix, {
    valid: ["در جام او می است و بس.", "این می است که می‌نوشم", "از می مست شد.", "می هست و نیست.", "این می نیست، شراب است.", "می هستم"],
    invalid: [
        inv("او می خواست برود", "او می‌خواست برود"),
        inv("می دانست که می رود", "می‌دانست که می‌رود", 2),
        inv("او می بايست برود", "او می‌بايست برود"),
        inv("او می توانست", "او می‌توانست")
    ]
});

// M5: «—)»: the dialogue dash was given a space before «)», which the bracket check took back, on every keystroke
new TextLintTester().run("punctuation: a dash before a closing mark (1.6.18)", punctuation, {
    valid: ["—) سلام بر شما"],
    // (the spaces: also «one space is enough»; «— )»: the bracket check, and its lone «)»)
    invalid: [inv("—سلام بر شما", "— سلام بر شما"), inv("—  سلام", "— سلام", 2), inv("— ) سلام", "—) سلام", 2)]
});

/** A random string over `alphabet` (deterministic). */
function randomTexts(alphabet: string[], n: number, seed = 1618): string[] {
    let s = seed;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    return Array.from({ length: n }, () => Array.from({ length: Math.floor(rnd() * 30) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join(""));
}

describe("1.6.18: the same answers without looking at the whole text", () => {
    const ALPHABET = ["ک", "ت", "ا", "ب", "ه", "ی", "م", "ن", "‌", " ", " ", " ", "\n", "\t", "،", ".", "ً", "a", "۱", "7", "«", "(", ")", ":", "؟", "𝒜", "ها", "می", "نمی"];
    const texts = randomTexts(ALPHABET, 4000);
    // each end-anchored pattern as the rules use it, the whole text before against tail()
    const CASES: Array<[RegExp, (t: string, e: number) => string]> = [
        [/([\p{L}‌]+)[ ‌]*$/u, (t, e) => tail(t, e, /[ ‌]/, /[\p{L}‌]/u)],
        [/([\p{L}‌]+)[ ‌]+[\p{L}‌]+[ ‌]*$/u, (t, e) => tail(t, e, /[ ‌]/, /[\p{L}‌]/u, /[ ‌]/, /[\p{L}‌]/u)],
        [/(?:^|[^\p{L}‌])ن?می +$/u, (t, e) => tail1(t, e, / /, /[\p{L}‌]/u)],
        [/[0-9۰-۹]\s*$/, (t, e) => tail(t, e, /\s/)],
        [/(?:^|[^\p{L}‌])([\p{L}‌]+) $/u, (t, e) => tail1(t, e, / /, /[\p{L}‌]/u)],
        [/(?:^|[^\p{L}‌])([\p{L}‌]+)[  ]+$/u, (t, e) => tail1(t, e, /[  ]/, /[\p{L}‌]/u)],
        [/(\p{L}+)[ ‌]*$/u, (t, e) => tail(t, e, /[ ‌]/, /\p{L}/u)],
        [/([\p{L}‌]+)\s+$/u, (t, e) => tail1(t, e, /\s/, /[\p{L}‌]/u)],
        [/(\S+)\s+$/, (t, e) => tail1(t, e, /\s/, /\S/)],
        [/[^\s.]*$/, (t, e) => tail(t, e, /[^\s.]/)],
        [/(^|\n)\s*\S{1,3}$/, (t, e) => tail(t, e, /\S/, /\s/)],
        [/[.!؟?]\s+[0-9۰-۹]{1,2} ?$/, (t, e) => tail(t, e, / /, /[0-9۰-۹]/, /\s/)],
        [/[.!؟?؛:]\s*$/, (t, e) => tail(t, e, /\s/)]
    ];
    it("tail() and tail1(): what each pattern finds on the whole text before", () => {
        for (const [re, cut] of CASES) {
            for (const t of texts) {
                for (let e = 0; e <= t.length; e++) {
                    const a = t.slice(0, e).match(re);
                    const b = cut(t, e).match(re);
                    assert.deepStrictEqual(b && [...b], a && [...a], `${re} on ${JSON.stringify(t.slice(0, e))}`);
                }
            }
        }
    });
    it("tokenBefore() and wordsBack(): as split(/\\s/).pop() and trimEnd().split(/\\s+/)", () => {
        for (const t of texts) {
            for (let e = 0; e <= t.length; e++) {
                const p = t.slice(0, e);
                assert.strictEqual(tokenBefore(t, e), p.split(/\s/).pop());
                const w = p.trimEnd().split(/\s+/);
                assert.deepStrictEqual(wordsBack(t, e, 2), [w[w.length - 2] ?? "", w[w.length - 1] ?? ""]);
            }
        }
    });
    it("recurs(): the words counted once per document, as the RegExp per word did", () => {
        const old = (doc: string, w: string) => {
            if (!doc) return false;
            const count = (x: string, end: string) => doc.match(new RegExp(`(?<![\\p{L}\\p{M}‌])${x}(?!${end})`, "gu"))?.length ?? 0;
            if (count(w, "[\\p{L}\\p{M}]") >= 2) return true;
            const stem = w.match(/^(.{3,}?)‌?(?:هایی|های|ها)$/)?.[1];
            return !!stem && count(stem, "[\\p{L}\\p{M}‌]") >= 1;
        };
        const docs = randomTexts(["کتاب", "ها", "های", "‌", " ", "،", "ً", "ب", "ت", "ا", "a"], 1500, 7);
        for (const doc of docs) {
            for (const w of ["کتاب", "کتابها", "کتاب‌ها", "کتابهای", "تاب", "کتاب‌", "بها", "اکتاب"]) assert.strictEqual(recurs(doc, w), old(doc, w), `${JSON.stringify(doc)} ${w}`);
        }
    });
});

describe("1.6.18: long words", () => {
    it("no word of the corpus is longer than the bound (the longest real words are some 25 letters)", () => {
        assert.ok(MAX_WORD >= 40);
        for (const w of ["بین‌المللی‌شدن‌هایشان", "غیرقابل‌پیش‌بینی‌ترین", "دانشگاه"]) assert.ok(w.length < MAX_WORD, w);
    });
    it("«و» × 3,200 does not overflow the stack; a 40,000-letter word does not make a RegExp too large", () => {
        assert.strictEqual(spoken("و".repeat(3200)), null);
        assert.strictEqual(spellingCheck("ء".repeat(40000)), null);
        assert.strictEqual(recurs("ء".repeat(40000), "ء".repeat(40000)), false);
    });
    it("a word of the lexicon is asked nothing else", () => {
        assert.ok(inLexicon("دانشگاه") && inLexicon("کتاب‌ها"));
        assert.ok(!inLexicon("دانشگاح"));
    });
});
