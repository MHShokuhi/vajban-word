/**
 * The network of the Kasra font (https://github.com/ramzxy/kasra, model/kasra.json), packed (1.30.0): src/dict/kasra.json, a file of its
 * own, so that the page fetches it after the lexicon and no check waits for it. Its author gave
 * the permission to the owner of Vajban. Only the numbers and the word lists are taken; src/util/kasra.ts is our own code.
 * The three networks share their word lists here (a code of 0: a word that network does not know), and each number is one
 * character. Build the preset first
 * (npm run build): which words are kept is asked of the rule.
 * Run: node scripts/spelling/add-kasra.cjs <kasra>/model/kasra.json
 */
const fs = require("fs");
const path = require("path");
const m = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
/** A whole number of −9…9 as one character («'» … «9»): none that JSON escapes. */
const num = (n) => {
    if (!Number.isInteger(n) || n < -9 || n > 9) throw new Error("out of range: " + n);
    return String.fromCharCode(48 + n);
};
/** A code under 4,096 as two characters from «0» on (64 each: up to «o»), without «\». */
const D = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const code = (n) => D[n >> 6] + D[n & 63];
const matrix = (rows) => rows.map((r) => r.map(num).join("")).join("");
// the words before the «ه» that the rule never asks about are left out (a third of the size); so are their pairs
const { mayBeKasra } = require("../../lib/rules/spelling");
const words = [0, 1, 2, 3, 4].map((s) => [...new Set(m.members.flatMap((q) => q.voc[s]))].filter((w) => w !== "" && (s > 0 || mayBeKasra(w))).sort());
const nets = m.members.map((q) => {
    if (q.lo !== 0) throw new Error("lo");
    return {
        b: q.b, V: q.V, c: q.c, step: q.step, top: q.lv,
        code: words.map((ws, s) => {
            const at = new Map(q.voc[s].map((w, i) => [w, q.code[s][i + 1]]));
            return ws.map((w) => code(at.get(w) ?? 0)).join("");
        }),
        E: q.E.map(matrix),
        W: q.W.map(matrix)
    };
});
const pairs = Object.entries(m.pairs).filter(([p]) => mayBeKasra(p.split(" ")[0]));
if (pairs.some(([, v]) => v !== pairs[0][1]) || m.first_divisor !== 2) throw new Error("a new shape of the model");
const out = { source: "the network of the Kasra font (github.com/ramzxy/kasra, e0baa4c), with its author's permission", words: words.map((w) => w.join(" ")), nets, pair: pairs[0][1], pairs: pairs.map(([p]) => p).sort().join("|") };
fs.writeFileSync(path.join(__dirname, "../../src/dict/kasra.json"), JSON.stringify(out) + "\n");
console.log("kasra.json:", JSON.stringify(out).length, "characters");
