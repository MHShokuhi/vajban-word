/**
 * Lilak's word list into the spelling lexicon (1.15.0): the field `lilak` of src/dict/spelling-lexicon.json, the words
 * of Lilak (https://github.com/b00f/lilak, Apache 2.0; files in scripts/spelling/lilak), without their ZWNJs. They are
 * words: never reported as a typo; and a correction must be one of them or of the book's word lists.
 * Run: node scripts/spelling/add-lilak.cjs
 */
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "lilak");
const lexPath = path.join(__dirname, "../../src/dict/spelling-lexicon.json");
const lex = JSON.parse(fs.readFileSync(lexPath, "utf8"));
const inLex = new Set(Object.values(lex.buckets).flatMap((s) => (s ? s.split(" ") : [])));
const words = new Set();
for (const line of fs.readFileSync(path.join(dir, "lexicon"), "utf8").split("\n")) {
    if (!line || line.startsWith("#")) continue;
    words.add(line.split(",")[0]);
}
for (const line of fs.readFileSync(path.join(dir, "dic_users"), "utf8").split("\n")) if (line.trim()) words.add(line.trim());
const out = new Set();
for (const w of words) {
    const sk = w.replace(/‌/g, "").replace(/ي/g, "ی").replace(/ك/g, "ک");
    if (/^[آ-ی‌پچژکگی]+$/.test(sk) && sk.length >= 2) out.add(sk);
}
lex.lilak = [...out].sort().join(" ");
if (!/Lilak/.test(lex.source)) lex.source += "; lilak: the words of Lilak (github.com/b00f/lilak, Apache 2.0) (trusted as corrections)";
fs.writeFileSync(lexPath, JSON.stringify(lex));
console.log("lilak words:", words.size, "added:", out.size);
