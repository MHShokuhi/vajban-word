/**
 * The public API: options, one call at a time, and the engine and lexicon loaded on first use. The engine (dist/engine.cjs:
 * the site's rules and pipeline, src/page.ts) is required only when needed, so importing the package costs nothing.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CheckOptions, FixOptions, FixResult, Issue, EditingRule, OcrKind, OcrFixOptions, OcrFixResult, OcrSuspect } from "../types/index";
import type * as Engine from "./page";
import type { Settings } from "../../web/src/lint-setup";

declare const VAJBAN_VERSION: string;
export const version: string = VAJBAN_VERSION;

export const editingRules: readonly EditingRule[] = Object.freeze([
    "redundant-verbs", "arabic-plurals", "prepositions", "calques", "redundancy", "repeated-words",
    "long-sentences", "ra-placement", "comma-before-va", "word-choice", "phrases"
] as const);

const PLURAL = ["required-only", "recommended", "apart"];
const REGISTER = ["auto", "formal", "spoken"];
const LEVEL = ["auto", "certain"];
const CHECK_KEYS = ["plural", "colloquial", "editing", "register"];
const FIX_KEYS = [...CHECK_KEYS, "level", "digits"];

function fail(msg: string): never {
    throw new TypeError(`vajban: ${msg}`);
}
const oneOf = (name: string, v: unknown, values: string[]) => {
    if (v !== undefined && !values.includes(v as string)) fail(`${name} must be one of ${values.map((x) => JSON.stringify(x)).join(", ")}; got ${JSON.stringify(v)}`);
};
const bool = (name: string, v: unknown) => {
    if (v !== undefined && typeof v !== "boolean") fail(`${name} must be true or false; got ${JSON.stringify(v)}`);
};

/** The options as the site's settings (lint-setup.ts, Settings), after checking them. */
function toSettings(o: FixOptions | undefined, keys: string[]): Settings {
    if (o === undefined || o === null) o = {};
    if (typeof o !== "object") fail("options must be an object");
    for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`unknown option ${JSON.stringify(k)} (known: ${keys.join(", ")})`);
    oneOf("plural", o.plural, PLURAL);
    oneOf("register", o.register, REGISTER);
    oneOf("level", o.level, LEVEL);
    bool("colloquial", o.colloquial);
    bool("digits", o.digits);
    const e = o.editing;
    let styleOn: Settings["styleOn"];
    if (e === false) styleOn = () => false;
    else if (e !== undefined && e !== true) {
        if (typeof e !== "object" || e === null || Array.isArray(e)) fail("editing must be true, false or an object of rule → boolean");
        for (const [rule, on] of Object.entries(e)) {
            if (!editingRules.includes(rule as EditingRule)) fail(`unknown editing rule ${JSON.stringify(rule)} (known: ${editingRules.join(", ")})`);
            bool(`editing[${JSON.stringify(rule)}]`, on);
        }
        const off = new Set(Object.entries(e).filter(([, on]) => on === false).map(([rule]) => rule));
        // as the site's checkboxes: a rule not named stays on
        if (off.size) styleOn = (id) => !off.has(id);
    }
    // lint-setup.ts DEFAULT_SETTINGS: register "auto", pluralMode "recommended"; colloquialText as the page sets it
    const s: Settings = { register: o.register ?? "auto", pluralMode: o.plural ?? "recommended", colloquialText: o.colloquial === true };
    if (styleOn) s.styleOn = styleOn;
    return s;
}

let loading: Promise<typeof Engine> | null = null;
function load(): Promise<typeof Engine> {
    loading ??= (async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const engine: typeof Engine = require("./engine.cjs");
        // the site fetches the lexicon after the page loads; here it is read before the first check, so every check has it
        const lexicon = JSON.parse(await readFile(join(__dirname, "data", "spelling-lexicon.json"), "utf8"));
        engine.loadSpellingLexicon(lexicon);
        return engine;
    })().catch((e) => {
        loading = null;
        throw e;
    });
    return loading;
}

export async function ready(): Promise<void> {
    await load();
}

// the engine keeps the page's state between its awaits (as the page does): one call at a time
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
}

function textArg(text: unknown): string {
    if (typeof text !== "string") fail(`text must be a string; got ${text === null ? "null" : typeof text}`);
    return text;
}

export async function check(text: string, options?: CheckOptions): Promise<Issue[]> {
    textArg(text);
    const s = toSettings(options, CHECK_KEYS);
    const engine = await load();
    return serial(() => engine.checkText(text, s));
}

export async function fix(text: string, options?: FixOptions): Promise<FixResult> {
    textArg(text);
    const s = toSettings(options, FIX_KEYS);
    const engine = await load();
    return serial(() => engine.fixText(text, s, options?.level ?? "certain", options?.digits === true));
}

/** The OCR mode (1.11.0): the words of a scanned text the checker cannot read, each with what it may be. */
export async function ocr(text: string): Promise<OcrSuspect[]> {
    textArg(text);
    const engine = await load();
    return serial(async () => engine.ocrSuspects(text));
}

const OCR_KINDS: readonly OcrKind[] = ["broken", "joined", "letters", "old", "unknown"];

/** Letters that do not join the letter after them: a word may end in them with no space and look apart. */
const NON_JOINING = new Set("اآأإٱدذرزژوؤۀةء");
const bare = (s: string) => s.replace(/[\s\u200C]/g, "");
/** The separator after each letter: "" (none), "z" (ZWNJ) or " " (space). */
function separators(s: string): string[] {
    const out: string[] = [];
    for (const ch of s) {
        if (/\s/.test(ch)) out[out.length - 1] = " ";
        else if (ch === "\u200C") {
            if (out[out.length - 1] !== " ") out[out.length - 1] = "z";
        } else out.push("");
    }
    return out;
}
/**
 * A suggestion a careful fix may make (1.12.0): only spaces and ZWNJs moved, and no two letters that join in the text
 * set apart: what OCR does is lose a space where the letters do not join («ازارتباط»، «راکه»); two letters that join are
 * more likely the printed spelling («منکه»، «بقدرکافی») or a wrong guess («بهمین» → «به مین») than OCR's.
 */
function carefulOk(from: string, to: string): boolean {
    const letters = [...bare(from)];
    if (letters.join("") !== bare(to)) return false;
    const a = separators(from);
    const b = separators(to);
    return letters.every((ch, i) => i === letters.length - 1 || a[i] !== "" || b[i] === "" || NON_JOINING.has(ch));
}

/**
 * An old book's join set apart, of the two kinds the rules leave alone: «ب» written «به» («بدیوار» → «به دیوار») and
 * «را» («اورا» → «او را»); not «همینکه»، «آنوقت»، «یکطرف», which the rules write their own way («همین‌که»).
 */
function oldOk(from: string, to: string): boolean {
    if (/\u200c/.test(from)) return false;
    const be = /^به [^ ]+$/.test(to) && "ب" + to.slice(3) === from;
    const ra = /^[^ ]+ را$/.test(to) && to.replace(" ", "") === from;
    return be || ra;
}

/** `spelling: "print"`: the rules whose spacing it makes where the look stays, the spacing of «می»، «ها»، «است»، «بی»، «تر». */
const PRINT_AFFIX = new Set(["mi-prefix", "copula-attachment", "plural-ha", "bi-prefix", "tar-tarin"]);
/** The Arabic letters it writes in their Persian form, letter for letter. */
const ARABIC_FORM: Record<string, string> = { "\u064A": "\u06CC", "\u0643": "\u06A9", "\u0649": "\u06CC" };
/** A character of a word (a letter, digit or mark on a letter, ZWNJ, ZWJ), as against punctuation and spaces. */
const WORDISH = /[\p{L}\p{N}\p{M}\u200C\u200D]/u;
/** The pieces that differ between `a` and `b`, as [start, end) in `a` and the text of `b` put there (a shortest edit). */
function hunks(a: string, b: string): [number, number, string][] {
    const n = a.length;
    const m = b.length;
    const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    // a space counts less than another character, so a mark keeps its place and the spaces around it move
    // (« ،ف» → «، ف»: the space taken out and put in, not the mark)
    const w = (c: string) => (c === " " ? 1 : 2);
    // an Arabic «ي/ك/ى» against its Persian form lines up too, and is given as a piece of its own («بعضي ها» → «بعضی‌ها»:
    // «ي» → «ی» and « » → «‌», not «ي » → «ی‌»)
    const eq = (x: string, y: string) => x === y || ARABIC_FORM[x] === y;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = Math.max(eq(a[i], b[j]) ? L[i + 1][j + 1] + w(a[i]) : 0, L[i + 1][j], L[i][j + 1]);
    const out: [number, number, string][] = [];
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
        if (i < n && j < m && eq(a[i], b[j]) && L[i][j] === L[i + 1][j + 1] + w(a[i])) {
            if (a[i] !== b[j]) out.push([i, i + 1, b[j]]);
            i++;
            j++;
            continue;
        }
        const i0 = i;
        const j0 = j;
        while ((i < n || j < m) && !(i < n && j < m && eq(a[i], b[j]) && L[i][j] === L[i + 1][j + 1] + w(a[i]))) {
            if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) j++;
            else i++;
        }
        out.push([i0, i, b.slice(j0, j)]);
    }
    return out;
}
/**
 * A piece of a fix that `spelling: "print"` makes (1.25.0), judged piece by piece since the engine gives a word's fixes
 * as one («رفت ،میکند» → «رفت، می‌کند»): a space put in or taken out next to a mark («است .» → «است.»), never between
 * two words or inside one; an Arabic «ي/ك/ى» written «ی/ک»; and, from the rules of «می»، «ها»، «است»، «بی»، «تر» only,
 * a space between two letters made a ZWNJ or a ZWNJ a space («می کند» → «می‌کند»، «رفته‌است» → «رفته است»). Nothing
 * else: no letter, hamza, ezafe or mark changed, nothing the print joins set apart («میکند» stays) or apart joined.
 */
function printPieceOk(text: string, start: number, end: number, to: string, rule: string): boolean {
    const from = text.slice(start, end);
    const before = text[start - 1] ?? "";
    const after = text[end] ?? "";
    if (from.length && from.length === to.length && [...from].every((c, k) => ARABIC_FORM[c] === to[k])) return true;
    if (/^ *$/.test(from) && /^ *$/.test(to) && from !== to) {
        // next to a mark: the nearest character on one side is punctuation (not a word's, not a space or line end)
        // (within the line: a paragraph's indent stays)
        const left = text.slice(0, start).replace(/[ \t\u00A0]+$/, "").slice(-1);
        const right = text.slice(end).replace(/^[ \t\u00A0]+/, "").slice(0, 1);
        if (left === "\n" || right === "\n" || left === "\r" || right === "\r") return false;
        return (left !== "" && !WORDISH.test(left)) || (right !== "" && !WORDISH.test(right));
    }
    if (PRINT_AFFIX.has(rule) && ((from === " " && to === "\u200C") || (from === "\u200C" && to === " "))) {
        const word = /[\p{L}\p{M}]/u;
        return word.test(before) && word.test(after);
    }
    return false;
}
/** A guess's message starts with one of these invisible marks. */
const GUESS = /^[\u2062\u2063\u2064]/;

/**
 * The OCR mode's fixes (1.12.0): the suggestions of the suspects of the given kinds (by default the sure ones, words
 * run together and words cut by a space, carefully) put in the text; the others left for a model or a reader. Then
 * (1.13.0) the fixes the site makes by itself (`fix(text, { level: "auto" })`: spaces around punctuation, «می»,
 * «ها», ZWNJs, Arabic «ي/ك», errors wrong in every context), and (1.14.0) the certain red fixes, as «درست‌کن» without
 * the language-editing rules; `spelling: "auto"` only the first, `false` neither.
 */
export async function ocrFix(text: string, options?: OcrFixOptions): Promise<OcrFixResult> {
    textArg(text);
    bool("loose", options?.loose);
    const spelling = options?.spelling;
    if (spelling !== undefined && typeof spelling !== "boolean" && spelling !== "auto" && spelling !== "certain" && spelling !== "print") fail(`spelling must be true, false, "auto", "certain" or "print"; got ${JSON.stringify(spelling)}`);
    if (spelling === "print") return printFix(text, options?.kinds, options?.loose === true);
    const loose = options?.loose === true;
    const asked = options?.kinds ?? ["joined", "broken"];
    if (!Array.isArray(asked) || asked.some((k) => !OCR_KINDS.includes(k))) throw new TypeError(`vajban: kinds: an array of ${OCR_KINDS.join(", ")}`);
    const kinds = new Set<OcrKind>(asked);
    const certain = spelling === undefined || spelling === true || spelling === "certain";
    const applied: OcrSuspect[] = [];
    const skipped: OcrSuspect[] = [];
    let out = text;
    const suspects = await ocr(text);
    // what the spelling step would do with a piece of text: its red fixes (the silent ones only, with "auto"), one
    // check for all the pieces
    const spellingOf = async (pieces: string[]): Promise<Issue[][]> => {
        const out: Issue[][] = pieces.map(() => []);
        if (spelling === false || !pieces.length) return out;
        const starts: number[] = [];
        let at = 0;
        for (const p of pieces) { starts.push(at); at += p.length + 2; }
        for (const i of await check(pieces.join("\n\n"), { editing: false })) {
            if (i.severity !== "error" || i.replacements.length !== 1 || (!certain && !i.auto)) continue;
            let k = starts.length - 1;
            while (k > 0 && starts[k] > i.start) k--;
            if (i.end <= starts[k] + pieces[k].length) out[k].push({ ...i, start: i.start - starts[k], end: i.end - starts[k] });
        }
        return out;
    };
    const want = suspects.filter((s) => s.suggestions.length);
    const said = await spellingOf(want.map((s) => s.suggestions[0]));
    const ownWord = await spellingOf(want.map((s) => (s.kind === "old" && certain ? s.text : "")));
    // a split the spelling step would join again («پس‌از» → «پس از» → «پس‌از»): left as it is, so the two never fight
    // (1.14.0); and an old join the rules write their own way («بزحمت» → «به‌زحمت»): theirs
    const rejoined = new Set<OcrSuspect>();
    want.forEach((s, k) => {
        const sug = s.suggestions[0];
        if (said[k].some((i) => sug.slice(0, i.start) + i.replacements[0] + sug.slice(i.end) === s.text)) rejoined.add(s);
        // (1.16.0: the glued-word card «بدیوار» → «به دیوار» is the same fix, not the rules' own way)
        if (ownWord[k].some((i) => s.text.slice(0, i.start) + i.replacements[0] + s.text.slice(i.end) !== sug)) rejoined.add(s);
    });
    // from the end, so the offsets before each change stay true
    for (const s of [...suspects].reverse()) {
        // careful (the default): one guess only, only the spacing, no joined letters set apart
        // (1.14.0) with the certain spelling fixes, also the old books' joins («بدیوار» → «به دیوار»، «اورا» → «او را»)
        const oldFix = s.kind === "old" && certain && s.suggestions.length === 1 && oldOk(s.text, s.suggestions[0]);
        if (!rejoined.has(s) && (oldFix || (kinds.has(s.kind) && s.suggestions.length && (loose || (s.suggestions.length === 1 && carefulOk(s.text, s.suggestions[0])))))) {
            out = out.slice(0, s.start) + s.suggestions[0] + out.slice(s.end);
            applied.unshift(s);
        } else skipped.unshift(s);
    }
    if (spelling === false) return { text: out, applied, skipped, spelling: [] };
    // (1.14.0) by default also the certain red fixes, as «درست‌کن», without the language-editing rules (a book's style is its own)
    const f = await fix(out, { level: spelling === "auto" ? "auto" : "certain", editing: false });
    return { text: f.text, applied, skipped, spelling: f.applied };
}

/**
 * `ocrFix(text, { spelling: "print" })` (1.25.0): an old book kept as it was printed. The default spelling writes an
 * old book the rules' way («بموجب» → «به موجب»، «میکند» → «می‌کند»، «هٔ» → «ۀ»): on 55 fa.wikisource books (raw scan
 * text against the proofread page, which follows the print) it took the text 16% further from the print (dot leaders
 * set aside). This one changes nothing a reader sees: only the pieces {@link printPieceOk} allows; no OCR split unless
 * `kinds` ask for one (`loose` alone: the default kinds, every first guess). A «و» run into the next word was split
 * wrongly about two times in five («ورای»، «ولوله»، «وعید»), so not even that.
 */
async function printFix(text: string, kinds: OcrKind[] | undefined, loose: boolean): Promise<OcrFixResult> {
    const asked = kinds ?? (loose ? ["joined", "broken"] : []);
    if (!Array.isArray(asked) || asked.some((k) => !OCR_KINDS.includes(k))) throw new TypeError(`vajban: kinds: an array of ${OCR_KINDS.join(", ")}`);
    const kindSet = new Set<OcrKind>(asked);
    const applied: OcrSuspect[] = [];
    const skipped: OcrSuspect[] = [];
    let out = text;
    for (const s of [...(await ocr(text))].reverse()) {
        const sug = s.suggestions[0];
        if (kindSet.has(s.kind) && s.suggestions.length > 0 && (loose || (s.suggestions.length === 1 && carefulOk(s.text, sug)))) {
            out = out.slice(0, s.start) + sug + out.slice(s.end);
            applied.unshift(s);
        } else skipped.unshift(s);
    }
    const spelling: Issue[] = [];
    // until nothing is left: a fix may bring the next one to light («می کند .می رود .» → «می‌کند. می‌رود.»), and the
    // engine reports one missing space of a run of marks at a time
    for (let round = 0; round < 1000; round++) {
        const pieces: Issue[] = [];
        for (const i of await check(out, { editing: false })) {
            if (i.severity !== "error" || i.replacements.length !== 1 || GUESS.test(i.message)) continue;
            for (const [s, e, to] of hunks(out.slice(i.start, i.end), i.replacements[0]))
                if (printPieceOk(out, i.start + s, i.start + e, to, i.rule)) pieces.push({ ...i, start: i.start + s, end: i.start + e, replacements: [to] });
        }
        const made: Issue[] = [];
        let before = Infinity;
        // from the end, each over text not yet touched, so every offset stays true for the text just before it
        for (const i of pieces.sort((x, y) => y.start - x.start || y.end - x.end)) {
            if (i.end > before || (i.start === before && made.length && made[made.length - 1].start === i.start)) continue;
            out = out.slice(0, i.start) + i.replacements[0] + out.slice(i.end);
            made.push(i);
            before = i.start;
        }
        if (!made.length) break;
        spelling.push(...made);
    }
    return { text: out, applied, skipped, spelling };
}
