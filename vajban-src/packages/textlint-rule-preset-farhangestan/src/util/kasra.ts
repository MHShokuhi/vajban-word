/**
 * The ezafe written «ه» («هکسره»: «کتابه من» for «کتابِ من»), 1.30.0: the network of the Kasra font
 * (https://github.com/ramzxy/kasra, with its author's permission), asked for a score only. The font runs it inside
 * its glyph table; this is our own code for the same arithmetic (the same whole numbers, but for a few words whose neighbours the font asks about and we do not), on the numbers
 * packed by scripts/spelling/add-kasra.cjs. Which words are asked about, and from which score on there is
 * a card, is the spelling rule's (heKasra), with our dictionaries: alone the font changes real words too («کارخانه»
 * with an Arabic «ك», «تهیه»).
 *
 * It looks at the word without its «ه», two words on each side and the letters around the «ه».
 */
import bundled from "../dict/kasra.json";

type Net = { b: number[]; V: number[]; c: number; step: number; top: number; code: string[]; E: string[]; W: string[] };
export type KasraData = { words: string[]; nets: Net[]; pair: number; pairs: string };

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const LETTERS = "ءآأؤئابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی";
const IS_LETTER = new Set(LETTERS);
const CHAR = new Map([...(LETTERS + " .،؛:؟!()«»\"-/…0")].map((c, i) => [c, i + 1]));
for (const d of "123456789۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩") CHAR.set(d, CHAR.get("0")!);
/** Letters looked at before and after the «ه»; the longest word whose neighbour beyond it is still read. */
const AROUND = 5;
const REACH = 9;

/** The site leaves the file out of its bundle and fetches it after the lexicon; until then no word is asked about. */
let data: KasraData | null = (bundled as Partial<KasraData>).nets ? (bundled as KasraData) : null;
let model: { words: Array<Map<string, number>>; pairs: Set<string> } | null = null;

export function loadKasra(d: KasraData): void {
    data = d;
    model = null;
    last = null;
}

/** The word lists, read when the first word is asked about. */
function lists(d: KasraData): NonNullable<typeof model> {
    return (model ??= { words: d.words.map((w) => new Map(w.split(" ").map((x, i) => [x, i]))), pairs: new Set(d.pairs.split("|")) });
}

/** The letters the network reads: no ZWNJ, kashida or marks, Persian «ی، ک»; with where each stood in the text. */
function plain(text: string): { t: string; at: number[] } {
    let t = "";
    const at: number[] = [];
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (/[\u200c\u0640\u064B-\u0655\u0670]/.test(c)) continue;
        t += c === "ي" || c === "ى" ? "ی" : c === "ك" ? "ک" : c === "ۀ" ? "ه" : c;
        at.push(i);
    }
    return { t, at };
}

function wordBefore(t: string, end: number): string {
    let a = end;
    while (a > 0 && IS_LETTER.has(t[a - 1])) a--;
    return t.slice(a, end);
}
function wordFrom(t: string, start: number): string {
    let b = start;
    while (b < t.length && IS_LETTER.has(t[b])) b++;
    return t.slice(start, b);
}

function score(d: KasraData, t: string, i: number, asked: number[]): number {
    const { words, pairs } = lists(d);
    const isAsked = (k: number) => asked.includes(k);
    /** the word before the one that starts at `a`, unless a word asked about */
    const before = (a: number, w: string) => (w && w.length <= REACH && a >= 2 && t[a - 1] === " " && !isAsked(a - 2) ? wordBefore(t, a - 1) : "");
    const x = wordBefore(t, i);
    const p1 = before(i - x.length, x);
    const p2 = p1 ? before(i - x.length - 1 - p1.length, p1) : "";
    const n1 = wordFrom(t, i + 2);
    const end = i + 2 + n1.length;
    const n2 = n1.length <= REACH && !isAsked(end - 1) && t[end] === " " ? wordFrom(t, end + 1) : "";
    const lo = Math.max(-1, ...asked.filter((k) => k < i));
    const hi = Math.min(t.length, ...asked.filter((k) => k > i));
    const chars: number[] = [];
    for (let k = 1; k <= AROUND; k++) chars.push(i - k > lo ? (CHAR.get(t[i - k]) ?? 0) : 0);
    for (let k = 1; k <= AROUND; k++) chars.push(i + 1 + k < t.length && i + 1 + k <= hi ? (CHAR.get(t[i + 1 + k]) ?? 0) : 0);
    // the first and the third are the word and the one after it; an empty place among the others is «∅»
    const at = [x, p1, n1, n2, p2].map((w, s) => words[s].get(w || (s === 0 || s === 2 ? "" : "∅")) ?? -1);
    let total = pairs.has(x + " " + n1) ? d.pair : 0;
    d.nets.forEach((q, n) => {
        const size = q.b.length;
        const h = q.b.slice();
        const add = (rows: string, row: number) => {
            for (let k = 0; k < size; k++) h[k] += rows.charCodeAt(row * size + k) - 48;
        };
        at.forEach((w, s) => add(q.E[s], w < 0 ? 0 : DIGITS.indexOf(q.code[s][2 * w]) * 64 + DIGITS.indexOf(q.code[s][2 * w + 1])));
        chars.forEach((c, s) => c && add(q.W[s], c));
        let part = q.c;
        for (let k = 0; k < size; k++) part += q.V[k] * Math.max(0, Math.min(q.top, Math.floor((2 * h[k] + q.step) / (2 * q.step))));
        total += n === 0 ? Math.floor(part / 2) : part;
    });
    return total;
}

let last: { text: string; found: Map<number, number> } | null = null;
/**
 * The score of each «ه» of `text` that ends a word before another word, by its place, for the words that `ask` takes (given
 * the word without its «ه»). Above 0 the font shows a kasra.
 */
export function kasraScores(text: string, ask: (stem: string) => boolean): Map<number, number> {
    if (last?.text === text) return last.found;
    const found = new Map<number, number>();
    if (data && /ه /.test(text)) {
        const { t, at } = plain(text);
        const asked: number[] = [];
        for (let i = t.indexOf("ه "); i >= 0; i = t.indexOf("ه ", i + 1))
            if (i > 0 && IS_LETTER.has(t[i - 1]) && IS_LETTER.has(t[i + 2]) && ask(wordBefore(t, i))) asked.push(i);
        for (const i of asked) found.set(at[i], score(data, t, i, asked));
    }
    last = { text, found };
    return found;
}
