/**
 * The text just before a match, without looking at all of it (1.6.18). A RegExp anchored with «$» on
 * `text.slice(0, end)` is tried from every letter of the slice, and `text.slice(0, end).split(/\s+/).pop()` splits the
 * whole of it: once per report, that is quadratic in a paragraph's length (a 30,000-letter paragraph took seconds).
 * These give the same answers from the few letters that matter.
 */

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
/** The length of the code point that ends at `k` (2 for a surrogate pair). */
const width = (text: string, k: number) => (k >= 2 && isLow(text.charCodeAt(k - 1)) && isHigh(text.charCodeAt(k - 2)) ? 2 : 1);

/**
 * The end of `text` before `end`, as far back as a pattern anchored there can reach: `phases` are the classes of the
 * pattern's parts from its end back (each skipped as far as it goes; a class may be wider than its part), and one letter
 * more is kept for a boundary such as «(?:^|[^\p{L}])». The pattern (anchored with «$», no lookbehind, «^» only as the
 * other side of such a boundary) finds on this slice what it finds on `text.slice(0, end)`.
 */
export function tail(text: string, end: number, ...phases: RegExp[]): string {
    let k = end;
    for (const c of phases) {
        while (k > 0) {
            const n = width(text, k);
            if (!c.test(text.slice(k - n, k))) break;
            k -= n;
        }
    }
    if (k > 0) k -= width(text, k);
    return text.slice(k, end);
}

/**
 * As tail(), for a pattern that needs at least one letter of its first phase at the end («ن?می +$»، «\s+$»): "" when
 * there is none (no match either way), without walking back over the word before.
 */
export function tail1(text: string, end: number, ...phases: RegExp[]): string {
    return end > 0 && phases[0].test(text.slice(end - width(text, end), end)) ? tail(text, end, ...phases) : "";
}

const SPACE = /\s/;
/** `text.slice(0, end).split(/\s/).pop()`: the letters since the last whitespace. */
export function tokenBefore(text: string, end: number): string {
    let k = end;
    while (k > 0 && !SPACE.test(text[k - 1])) k--;
    return text.slice(k, end);
}
/**
 * The last `n` words of `text.slice(0, end).trimEnd().split(/\s+/)` (or `/\s/`), the last one last; "" for a word that is
 * not there.
 */
export function wordsBack(text: string, end: number, n: number): string[] {
    const out: string[] = [];
    let k = end;
    while (k > 0 && SPACE.test(text[k - 1])) k--;
    for (let i = 0; i < n; i++) {
        const e = k;
        while (k > 0 && !SPACE.test(text[k - 1])) k--;
        out.unshift(text.slice(k, e));
        if (k === 0) break;
        while (k > 0 && SPACE.test(text[k - 1])) k--;
    }
    while (out.length < n) out.unshift("");
    return out;
}
