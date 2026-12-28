/**
 * Misspellings out of the Wikipedia word list (1.17.0): forms seen 3 to 31 times in Wikipedia, one sure typing slip
 * from a word 128 times as frequent, in no dictionary, Lilak or the blog list, were judged one by one (11,292 forms;
 * scripts/spelling/judged-wikipedia.tsv: word, verdict, fix). A form judged «غلط» leaves the buckets and goes to the
 * field `judged` («word=fix|…»): the spelling rule gives it a red card with the judged correction.
 * judged-ghalatyab.tsv (1.26.0): the misspellings of the Ghalatyab font's list (github.com/mallahyari/ghalatyab, MIT)
 * that got no red or yellow card in 1.25.0, judged the same way (3,881 forms; «کنار»: a name, a real word, or no sure
 * correction). These leave the blog list (`accept`) and Lilak too: «نیتجه»، «مذخرف»، «گرشگری» were in the blog list.
 * judged-dorost.tsv (1.27.0): forms of the Dorost font (artlesshand.github.io/dorost-font, CC BY-SA 4.0) seen in real text
 * (Wikipedia and blogs) without a red or yellow card in 1.26.0, judged the same way.
 * judged-pasban.tsv (1.29.0): words of Pasban's list of loanwords (github.com/keyaruga33/pasban_db, ODbL 1.0) that got a wrong
 * card in 1.28.0, judged; and words of the same kinds found while fixing them. «درست»: the word goes to the field `right`
 * (accepted, and never taken apart: «بکس» is no «به کس»). Pasban's equivalents are not used, and a word not in this file is not judged.
 * Run: node scripts/spelling/apply-judged.cjs
 */
const fs = require("fs");
const path = require("path");
const lexPath = path.join(__dirname, "../../src/dict/spelling-lexicon.json");
const lex = JSON.parse(fs.readFileSync(lexPath, "utf8"));
const read = (file) => {
    const m = new Map();
    for (const line of fs.readFileSync(path.join(__dirname, file), "utf8").split("\n")) {
        const [w, verdict, fix] = line.split("\t");
        if (verdict === "غلط" && w && !/^[^\s\u200c]\u200c/.test(fix || "")) m.set(w, fix && fix !== "؟" && fix !== w ? fix.trim() : "");
    }
    return m;
};
// both lists leave the blog list and Lilak too
const fonts = new Map([...read("judged-ghalatyab.tsv"), ...read("judged-dorost.tsv"), ...read("judged-pasban.tsv")]);
const right = fs.readFileSync(path.join(__dirname, "judged-pasban.tsv"), "utf8").split("\n").map((l) => l.split("\t")).filter((r) => r[1] === "درست").map((r) => r[0]);
const wrong = new Map([...read("judged-wikipedia.tsv"), ...fonts]);
let removed = 0;
for (const b of Object.keys(lex.buckets)) {
    const ws = lex.buckets[b] ? lex.buckets[b].split(" ") : [];
    const keep = ws.filter((w) => !wrong.has(w));
    removed += ws.length - keep.length;
    lex.buckets[b] = keep.join(" ");
}
for (const k of ["accept", "lilak"]) {
    const ws = lex[k].split(" ");
    const keep = ws.filter((w) => !fonts.has(w));
    console.log("removed from", k + ":", ws.length - keep.length);
    lex[k] = keep.join(" ");
}
lex.judged = [...wrong].map(([w, f]) => `${w}=${f}`).sort().join("|");
lex.right = right.join(" ");
if (!/judged/.test(lex.source)) lex.source += "; judged: Wikipedia forms judged misspellings, with their corrections (1.17.0)";
if (!/Ghalatyab/.test(lex.source)) lex.source += "; and misspellings of the Ghalatyab font's list (MIT, © 2026 Mehdi Allahyari), judged (1.26.0)";
if (!/Dorost/.test(lex.source)) lex.source += "; and misspellings of the Dorost font's list (CC BY-SA 4.0, Farzan Balkani, from Persian Wikipedia corrections via Phazel), judged (1.27.0)";
if (!/Pasban/.test(lex.source)) lex.source += "; right, and some of judged: words of Pasban's list (ODbL 1.0, pasbans.ir), judged (1.29.0)";
fs.writeFileSync(lexPath, JSON.stringify(lex));
console.log("judged wrong:", wrong.size, "removed from the buckets:", removed);
