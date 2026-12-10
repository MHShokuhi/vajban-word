// The functions of packages/web/src/app.ts that the package runs as they are (src/page.ts holds copies of them, word for
// word). app.ts is the page itself (it reads the DOM when it loads), so it cannot be imported; these are pure, or read only
// the page's state, which src/page.ts provides. test/drift.test.mjs fails if a copy and app.ts ever differ.
export const PAGE_FUNCTIONS = [
    "mergeSame", "collapseAlts", "autoKey", "lint", "takeConfidence", "key", "occurrence", "visible",
    "pickAuto", "addHunk", "autoFix", "pieceAround", "pieceLint", "noPingPong"
];
/** One-line declarations copied as they are. */
export const PAGE_LINES = [
    "type Card = Msg & { alts?: Msg[] };",
    'let occText = "";',
    "const occStarts = new Map<string, number[]>();",
    "type Hunk = { s: number; e: number; orig: string };",
    "type Batch = { text: string; count: number; hunks: Hunk[]; keys: string[] };",
    "const touches = (r: [number, number], g: [number, number]) => r[0] <= g[1] && r[1] >= g[0];",
    "const pieceCache = new Map<string, Msg[]>();",
    "const verdictCache = new Map<string, boolean>();"
];
/** «درست‌کن» (the click handler of #apply-all): its loop, as it is. */
export const APPLY_ALL_LOOP = `    for (let round = 0; round < 3; round++) {
        const msgs = await visible(text, await lint(text));
        const next = applyCertain(text, msgs);
        if (next === text) break;
        text = next;
    }`;

/** The text of top-level function `name` in `src`: from «function name(» (with «async ») to the «}» that closes it. */
export function functionText(src, name) {
    const lines = src.split("\n");
    const start = lines.findIndex((l) => new RegExp(`^(?:async )?function ${name}\\(`).test(l));
    if (start < 0) throw new Error(`function ${name} not found`);
    const end = lines.findIndex((l, i) => i > start && l === "}");
    return lines.slice(start, end + 1).join("\n");
}
