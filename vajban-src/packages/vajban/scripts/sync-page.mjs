// Take the copy of app.ts's functions in src/page.ts again (between BEGIN COPY and END COPY), after a change to the site.
//   node scripts/sync-page.mjs          rewrite src/page.ts
//   node scripts/sync-page.mjs --check  exit 1 if the copy differs from app.ts (test/drift.test.mjs runs this)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PAGE_FUNCTIONS, PAGE_LINES, APPLY_ALL_LOOP, functionText } from "./page-functions.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const ORDER = [
    "type Card", "mergeSame", "collapseAlts", "autoKey", "lint", "takeConfidence", "let occText", "const occStarts", "key", "occurrence", "visible",
    "type Hunk", "type Batch", "const touches", "pickAuto", "addHunk", "autoFix", "const pieceCache", "const verdictCache", "pieceAround", "pieceLint", "noPingPong"
];
const BEGIN = /^\/\/ ==== BEGIN COPY .*\n/m;
const END = /^\/\/ ==== END COPY ====$/m;

/** The block as app.ts has it now. */
export function expectedCopy(app = readFileSync(here("../../web/src/app.ts"), "utf8")) {
    const lines = app.split("\n");
    for (const l of PAGE_LINES) if (!lines.includes(l)) throw new Error(`app.ts no longer has: ${l}`);
    // «درست‌کن» is not copied (fixText tracks what it makes) but must still be the loop fixText follows
    if (!app.includes(APPLY_ALL_LOOP)) throw new Error("app.ts: the loop of «درست‌کن» changed; update fixText in src/page.ts and APPLY_ALL_LOOP");
    const block = ORDER.map((o) => (PAGE_FUNCTIONS.includes(o) ? functionText(app, o) : PAGE_LINES.find((l) => l.startsWith(o))));
    return block.join("\n\n") + "\n";
}
/** The block src/page.ts has now. */
export function currentCopy(page = readFileSync(here("../src/page.ts"), "utf8")) {
    const b = page.match(BEGIN);
    const e = page.match(END);
    if (!b || !e) throw new Error("src/page.ts: the COPY markers are missing");
    return page.slice(b.index + b[0].length, e.index);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const want = expectedCopy();
    if (process.argv.includes("--check")) {
        if (currentCopy() !== want) {
            console.error("src/page.ts: the copy of app.ts is out of date: run node scripts/sync-page.mjs");
            process.exit(1);
        }
        console.log("src/page.ts: the copy matches app.ts");
    } else {
        const page = readFileSync(here("../src/page.ts"), "utf8");
        const b = page.match(BEGIN);
        const e = page.match(END);
        writeFileSync(here("../src/page.ts"), page.slice(0, b.index + b[0].length) + want + page.slice(e.index));
        console.log("src/page.ts: copy taken from app.ts");
    }
}
