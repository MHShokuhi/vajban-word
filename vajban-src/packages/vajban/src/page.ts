/**
 * The site's pipeline without the site. lint-setup.ts (imported as it is) holds the rules, their settings, severity,
 * precedence and conflicts; what the page does with them after a lint (the no-ping-pong guard, «one answer per span», the
 * cards, the silent typing fixes) is in app.ts, which is the page itself and reads the DOM as it loads. The functions of
 * app.ts the package needs are copied below word for word (BEGIN/END COPY); test/drift.test.mjs compares them with app.ts,
 * so a change to the site fails the package's tests until the copy is taken again (node scripts/sync-page.mjs).
 *
 * The page's state those functions read is provided here (an adapter, not a change of logic): the text box, the
 * «اصلاح خودکار» checkbox, the settings, and the writer's dictionary, «نادیده» and undone fixes (empty, as on a fresh
 * page). The state is module-wide, as on the page, so calls must run one at a time: index.ts queues them.
 */
import { TextlintKernel } from "@textlint/kernel";
import { loadSpellingLexicon } from "../../textlint-rule-preset-farhangestan/src/util/speller";
import {
    Msg, Settings, lintText, isAuto, wordAround, splitMessage, baseRule, conflictsOf, outranked, applyFix as applyEdit,
    isCertainMsg, isChoice, applyCertain, isBlue, isLatinDigits, digitFixes, oneAnswerPerSpan, Grouped, undoesJustApplied,
    JustApplied, Lint, STYLE_RULES
} from "../../web/src/lint-setup";

export { loadSpellingLexicon };
// the OCR mode (1.11.0): the words of a scanned text the checker cannot read; no settings, no page state
export { ocrSuspects } from "../../textlint-rule-preset-farhangestan/src/util/ocr";

const kernel = new TextlintKernel();

// ---- the page's state, as the copied functions read it ----
/** The text box (collapseAlts reads `input.value`: the text being checked). */
const input = { value: "" };
/** «اصلاح خودکار»: off in check() (every report shown, the silent ones marked `auto`), on in fix() (the site's default). */
const autoBox = { checked: false };
/** The writer's dictionary, «نادیده», the automatic fixes the writer undid: a fresh page has none. */
const personal = new Set<string>();
const ignored = new Set<string>();
const declined = new Set<string>();
/** The fix the writer just made by hand: none (the `as` keeps TypeScript from narrowing it to null). */
const justApplied = null as JustApplied | null;
let current: Settings = { register: "auto", pluralMode: "recommended" };
/** The page's settings, as the rules take them (app.ts: from the menus; here: from the options). */
function settings(): Settings {
    return current;
}
const STYLE_IDS = [...STYLE_RULES];
/** app.ts: the menus' state; here the same settings, and the register (the page's is always "auto"). */
const settingsKey = () => JSON.stringify([current.pluralMode, current.styleOn ? STYLE_IDS.map((id) => current.styleOn!(id)) : null, current.colloquialText === true, current.register ?? "auto"]);

// ==== BEGIN COPY of packages/web/src/app.ts (scripts/sync-page.mjs; do not edit by hand) ====
type Card = Msg & { alts?: Msg[] };

function mergeSame(msgs: Msg[], text: string): { primary: Msg[]; extra: Msg[][] } {
    const spanOf = (m: Msg) =>
        wordAround(text, Math.min(m.range[0], m.fix?.range[0] ?? m.range[0]), Math.max(m.range[1], m.fix?.range[1] ?? m.range[1]));
    const groups = new Map<string, Msg[]>();
    for (const m of msgs) {
        const k = spanOf(m).join(":");
        groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    // the book's own rules first, then the dictionary, then the statistical models
    const rank = (m: Msg) => (m.ruleId === "dictionary" ? 1 : /احتمال/.test(m.message) ? 2 : 0);
    const primary: Msg[] = [];
    const extra: Msg[][] = [];
    // A guess never joins a certain correction (1.14.1): «مجبـــور» had the kashida's certain removal and a guess for the
    // fragment «مجب» («موجب»), made one red card «موجبور». A guess whose edit a certain report also makes stays with it.
    const parts: Msg[][] = [];
    for (const group of groups.values()) {
        // (1.16.0) a choice card («ازازدواج،» → «از ازدواج» or …) is the writer's to make: it never joins a certain fix either
        const sure = group.filter((m) => isCertainMsg(m) && !isChoice(m));
        if (sure.length === 0) {
            parts.push(group);
            continue;
        }
        const editKey = (m: Msg) => `${m.fix!.range[0]}:${m.fix!.range[1]}:${m.fix!.text}`;
        const sureEdits = new Set(sure.map(editKey));
        const apart = group.filter((m) => m.fix && (!isCertainMsg(m) || isChoice(m)) && !sureEdits.has(editKey(m)));
        parts.push(group.filter((m) => !apart.includes(m)));
        if (apart.length) parts.push(apart);
    }
    for (const group of parts) {
        const fixes = group.filter((m) => m.fix);
        // the same edit proposed by several rules counts once
        const edits = [...new Map(fixes.map((m) => [`${m.fix!.range[0]}:${m.fix!.range[1]}:${m.fix!.text}`, m.fix!])).values()]
            .sort((a, b) => a.range[0] - b.range[0]);
        // edits to different letters of the word complement each other («رييس»: one per «ي»);
        // edits to the same letters that differ are a real disagreement and stay apart
        const disjoint = edits.every((f, j) => j === 0 || edits[j - 1].range[1] <= f.range[0]);
        if (fixes.length === 0 || !disjoint) {
            for (const m of group) {
                primary.push(m);
                extra.push([]);
            }
            continue;
        }
        const best = [...fixes].sort((a, b) => rank(a) - rank(b))[0];
        let card = best;
        if (edits.length > 1) {
            const lo = edits[0].range[0];
            const hi = edits[edits.length - 1].range[1];
            let out = "";
            let pos = lo;
            for (const f of edits) {
                out += text.slice(pos, f.range[0]) + f.text;
                pos = f.range[1];
            }
            // one card that makes every edit; its range stays the original's, so «نادیده» still finds it
            card = { ...best, fix: { range: [lo, hi], text: out + text.slice(pos, hi) } };
        }
        primary.push(card);
        extra.push(group.filter((m) => m !== best));
    }
    const order = primary.map((m, i) => i).sort((a, b) => primary[a].range[0] - primary[b].range[0]);
    return { primary: order.map((i) => primary[i]), extra: order.map((i) => extra[i]) };
}

function collapseAlts(msgs: Grouped[]): Card[] {
    // one rule's alternatives, or reports of several rules that disagree on one word (oneAnswerPerSpan's `group`)
    const keyOf = (m: Grouped) => (m.group ? `group|${m.group}` : `${m.ruleId}|${m.range}|${m.message.replace(/[\u2063\u2064]/g, "")}`);
    const groups = new Map<string, Msg[]>();
    for (const m of msgs) {
        if (!m.fix) continue;
        const k = keyOf(m);
        groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    const out: Card[] = [];
    const done = new Set<Msg>();
    for (const m of msgs) {
        if (done.has(m)) continue;
        const k = m.fix ? keyOf(m) : "";
        const g = k ? groups.get(k)! : [m];
        if (g.length < 2 || !g.some((x) => /^\u2064?\u2063/.test(x.message))) {
            out.push(m);
            done.add(m);
            continue;
        }
        // the certain one (no mark), if any, leads: it keeps the card red and «درست‌کن» makes it.
        // A group of several rules: in the order oneAnswerPerSpan gave (precedence), the same replacement once
        const grouped = !!(m as Grouped).group;
        const sorted = grouped
            ? g.filter((x, i) => g.findIndex((y) => applyEdit(input.value, y.fix!) === applyEdit(input.value, x.fix!)) === i)
            : [...g].sort((a, b) => a.message.length - b.message.length);
        for (const x of g) done.add(x);
        out.push({ ...sorted[0], alts: sorted });
    }
    return out;
}

function autoKey(m: Msg, text: string): string {
    const [s, e] = wordAround(text, m.fix!.range[0], m.fix!.range[1]);
    return `${m.ruleId}|${text.slice(s, e)}|${text.slice(s, m.fix!.range[0])}${m.fix!.text}${text.slice(m.fix!.range[1], e)}`;
}

function lint(text: string, autoOnly = false): Promise<Msg[]> {
    return lintText(kernel, text, settings(), false, autoOnly);
}

function takeConfidence(msg: string): { msg: string; p: number | null } {
    const m = msg.match(/ ?\(احتمال ([۰-۹0-9]+)٪\)/);
    if (!m) return { msg, p: null };
    const p = Number(m[1].replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)));
    return { msg: msg.replace(m[0], ""), p };
}

let occText = "";

const occStarts = new Map<string, number[]>();

function key(m: Msg, text: string): string {
    const [ws, we] = wordAround(text, m.range[0], m.range[1]);
    const word = text.slice(ws, we);
    return `${m.ruleId}|${text.slice(m.range[0], m.range[1])}|${word}|${m.range[0] - ws}|${occurrence(text, word, ws)}`;
}

function occurrence(text: string, word: string, pos: number): number {
    if (text !== occText) {
        occText = text;
        occStarts.clear();
    }
    let starts = occStarts.get(word);
    if (!starts) {
        starts = [];
        if (word) for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) starts.push(i);
        occStarts.set(word, starts);
    }
    if (!word) return pos;
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] < pos) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

async function visible(text: string, msgs: Msg[]): Promise<Msg[]> {
    // a word of the writer's dictionary: as «افزودن به واژه‌نامه» added it, the report's own letters (1.6.18: only the word
    // around them was looked up, which takes in a «،» or «؟» after it, so a word before one stayed marked)
    const mine = (m: Msg) => personal.has(text.slice(m.range[0], m.range[1])) || personal.has(text.slice(...wordAround(text, m.range[0], m.range[1])));
    const shown = msgs.filter((m) => !((m.ruleId === "spelling" || m.ruleId === "typing-shortcuts") && mine(m)) && !ignored.has(key(m, text)) && !(autoBox.checked && isAuto(m, text) && !declined.has(autoKey(m, text))));
    // never two cards that contradict on one word (1.5.2)
    return oneAnswerPerSpan(pieceLint(), text, await noPingPong(text, shown), (s, e) => pieceAround(text, s, e));
}

type Hunk = { s: number; e: number; orig: string };

type Batch = { text: string; count: number; hunks: Hunk[]; keys: string[] };

const touches = (r: [number, number], g: [number, number]) => r[0] <= g[1] && r[1] >= g[0];

function pickAuto(msgs: Msg[], text: string, guard: [number, number] | null): Msg[] {
    const cands = msgs
        .filter((m) => isAuto(m, text) && !(guard && touches(m.fix!.range, guard)) && !declined.has(autoKey(m, text)))
        .sort((a, b) => a.fix!.range[0] - b.fix!.range[0] || a.fix!.range[1] - b.fix!.range[1]);
    const out: Msg[] = [];
    let lastS = -1;
    let lastE = -1;
    for (const m of cands) {
        const [s, e] = m.fix!.range;
        if (s < lastE || s === lastS) continue; // overlaps the previous one: the next round
        out.push(m);
        lastS = s;
        lastE = e;
    }
    return out.reverse();
}

function addHunk(hunks: Hunk[], cur: string, a: number, b: number, t: string): Hunk[] {
    const near = hunks.filter((h) => h.s <= b && h.e >= a).sort((x, y) => x.s - y.s);
    let s = a;
    let e = b;
    for (const h of near) {
        s = Math.min(s, h.s);
        e = Math.max(e, h.e);
    }
    let orig = "";
    let pos = s;
    for (const h of near) {
        orig += cur.slice(pos, h.s) + h.orig;
        pos = h.e;
    }
    orig += cur.slice(pos, e);
    const d = t.length - (b - a);
    const rest = hunks.filter((h) => !near.includes(h)).map((h) => (h.s >= e ? { s: h.s + d, e: h.e + d, orig: h.orig } : h));
    return [...rest, { s, e: e + d, orig }].sort((x, y) => x.s - y.s);
}

async function autoFix(text: string, first: Msg[], guard: [number, number] | null): Promise<Batch> {
    let cur = text;
    let msgs = first;
    let g = guard;
    let hunks: Hunk[] = [];
    const keys: string[] = [];
    let count = 0;
    for (let round = 0; round < 5; round++) {
        if (round > 0) msgs = await lint(cur, true);
        const fixes = pickAuto(msgs, cur, g);
        if (!fixes.length) break;
        for (const m of fixes) {
            keys.push(autoKey(m, cur));
            const [a, b] = m.fix!.range;
            const t = m.fix!.text;
            hunks = addHunk(hunks, cur, a, b, t);
            cur = cur.slice(0, a) + t + cur.slice(b);
            if (g && b <= g[0]) g = [g[0] + t.length - (b - a), g[1] + t.length - (b - a)];
        }
        count += fixes.length;
    }
    return { text: cur, count, hunks, keys };
}

const pieceCache = new Map<string, Msg[]>();

const verdictCache = new Map<string, boolean>();

function pieceAround(text: string, s: number, e: number): [number, number] {
    const END_MARK = /\n/;
    let a = s;
    while (a > 0 && s - a < 700 && !END_MARK.test(text[a - 1])) a--;
    let b = e;
    while (b < text.length && b - e < 700 && !END_MARK.test(text[b])) b++;
    if (b < text.length) b++; // with its full stop
    return [a, b];
}

function pieceLint(sk = settingsKey()): Lint {
    return async (piece: string): Promise<Msg[]> => {
        const k = sk + "\0" + piece;
        let r = pieceCache.get(k);
        if (!r) {
            r = await lint(piece);
            if (pieceCache.size > 4000) pieceCache.clear();
            pieceCache.set(k, r);
        }
        return r;
    };
}

async function noPingPong(text: string, msgs: Msg[]): Promise<Msg[]> {
    const sk = settingsKey();
    const lintPiece = pieceLint(sk);
    const just = justApplied && justApplied.after === text ? justApplied : null;
    const out: Msg[] = [];
    for (const m of msgs) {
        if (just) {
            // takes back or flips the writer's last fix (not: another rule's mark on the corrected word; 1.6.2)
            if (undoesJustApplied(m, just)) continue;
        }
        if (!m.fix) {
            out.push(m);
            continue;
        }
        const [ps, pe] = pieceAround(text, Math.min(m.range[0], m.fix.range[0]), Math.max(m.range[1], m.fix.range[1]));
        const piece = text.slice(ps, pe);
        const local: Msg = { ...m, range: [m.range[0] - ps, m.range[1] - ps], fix: { range: [m.fix.range[0] - ps, m.fix.range[1] - ps], text: m.fix.text } };
        const vk = `${sk}\0${piece}\0${m.ruleId}\0${m.message}\0${local.fix!.range}\0${m.fix.text}`;
        let drop = verdictCache.get(vk);
        if (drop === undefined) {
            try {
                drop = outranked(local, await conflictsOf(lintPiece, piece, local, await lintPiece(piece)));
            } catch {
                drop = false;
            }
            if (verdictCache.size > 8000) verdictCache.clear();
            verdictCache.set(vk, drop);
        }
        if (!drop) out.push(m);
    }
    return out;
}
// ==== END COPY ====

// ---- the pipeline: what check() and «درست‌کن» do on the page ----

/** A card as the package reports it (the fields of the site's card). */
export type Issue = {
    start: number;
    end: number;
    text: string;
    severity: "error" | "warning" | "suggestion";
    message: string;
    rule: string;
    source: string;
    replacements: string[];
    auto: boolean;
    confidence?: number;
};

/**
 * Card `m` (with the reports folded into it, `extra`) as an issue: what buildCards shows. The span is the word(s) the card
 * is about («from» on the card), each replacement the same span corrected («to», one per button).
 */
function toIssue(m: Msg, extra: Msg[], text: string): Issue {
    const members = [m, ...extra];
    const sources = [...new Set(members.map((x) => splitMessage(x).source).filter(Boolean))];
    const { msg, p } = takeConfidence(splitMessage(m).text);
    const [ws, we] = wordAround(text, Math.min(m.range[0], m.fix?.range[0] ?? m.range[0]), Math.max(m.range[1], m.fix?.range[1] ?? m.range[1]));
    const fixedBy = (x: Msg) => text.slice(ws, x.fix!.range[0]) + x.fix!.text + text.slice(x.fix!.range[1], we);
    const alts = (m as Card).alts;
    // app.ts, cardSeverity: red if any report is certain, blue if all are recommendations, else yellow
    const severity = members.some(isCertainMsg) ? "error" : members.every(isBlue) ? "suggestion" : "warning";
    const issue: Issue = {
        start: ws,
        end: we,
        text: text.slice(ws, we),
        severity,
        message: msg,
        rule: baseRule(m.ruleId),
        source: sources.join(" | "),
        replacements: m.fix ? (alts ?? [m]).map(fixedBy) : [],
        // made silently by the site (with «اصلاح خودکار» on): the card's fix and every other fix on it
        auto: !!m.fix && isAuto(m, text) && extra.every((x) => !x.fix || isAuto(x, text))
    };
    if (p !== null) issue.confidence = p;
    return issue;
}

/** Check `text` as the page does with «اصلاح خودکار» off: every card, in text order. */
export async function checkText(text: string, s: Settings): Promise<Issue[]> {
    current = s;
    autoBox.checked = false;
    input.value = text;
    const guarded = await visible(text, await lint(text));
    const merged = mergeSame(collapseAlts(guarded), text);
    return merged.primary.map((m, i) => toIssue(m, merged.extra[i], text));
}

export type Level = "auto" | "certain";
/** One fix made: the issue, its span in the text just before it was made (the previous fixes made). */
type Applied = Issue;

/**
 * The typing fixes, as a paste gets them (app.ts check() → autoFix, no caret): rounds until none is left, at most five.
 * autoFix itself (above) returns the text and the hunks; this is the same loop, also keeping the reports it applied.
 */
async function autoFixTracked(text: string, applied: Applied[]): Promise<string> {
    let cur = text;
    let msgs = await lint(text);
    for (let round = 0; round < 5; round++) {
        if (round > 0) msgs = await lint(cur, true);
        const fixes = pickAuto(msgs, cur, null);
        if (!fixes.length) break;
        // right to left: each report's offsets hold in the text as it is when it is made
        for (const m of fixes) {
            applied.push(toIssue(m, [], cur));
            cur = applyEdit(cur, m.fix!);
        }
    }
    return cur;
}

/** applyCertain, also returning the reports it made (the same choice: certain, not a choice card, never overlapping). */
function applyCertainTracked(text: string, msgs: Msg[], applied: Applied[]): string {
    const certain = msgs.filter((m) => isCertainMsg(m) && !isChoice(m)).sort((a, b) => a.fix!.range[0] - b.fix!.range[0] || a.fix!.range[1] - b.fix!.range[1]);
    const pick: Msg[] = [];
    let end = -1;
    let lastStart = -1;
    for (const m of certain) {
        if (m.fix!.range[0] < end || m.fix!.range[0] === lastStart) continue;
        pick.push(m);
        end = m.fix!.range[1];
        lastStart = m.fix!.range[0];
    }
    let out = text;
    for (const m of pick.reverse()) {
        applied.push(toIssue(m, [], out));
        out = applyEdit(out, m.fix!);
    }
    if (out !== applyCertain(text, msgs)) throw new Error("vajban: applyCertainTracked differs from applyCertain");
    return out;
}

/**
 * Fix `text` as the site does: the silent typing fixes (as on a paste), then for "certain" «درست‌کن» (the click handler
 * of #apply-all: up to three rounds of the certain red fixes of what the page shows, never a card with two answers), then
 * for `digits` «همۀ عددها» → «بله» (every number the digit card marks, in Persian digits).
 */
export async function fixText(text: string, s: Settings, level: Level, digits: boolean): Promise<{ text: string; applied: Issue[] }> {
    current = s;
    autoBox.checked = true;
    const applied: Applied[] = [];
    input.value = text;
    // (1.24.0, the audit: a certain fix can leave a typing fix behind it, «!خدا» inside a pair of quotes that was fixed
    // first, and a second call then changed the text again; as on the site, where the typing fixes run after every
    // change, the two take turns until the text holds still)
    for (let turn = 0; turn < 4; turn++) {
        const before = text;
        text = await autoFixTracked(text, applied);
        if (level === "certain") {
            for (let round = 0; round < 3; round++) {
                input.value = text;
                const msgs = await visible(text, await lint(text));
                const next = applyCertainTracked(text, msgs, applied);
                if (next === text) break;
                text = next;
            }
        }
        if (text === before) break;
        input.value = text;
    }
    if (digits) {
        // app.ts convertAllDigits: the digit cards of a plain lint (ignored or hidden ones too), at once
        const msgs = await lint(text);
        const fixes = digitFixes(msgs);
        for (const f of [...fixes].reverse()) {
            const m = msgs.find((x) => isLatinDigits(x) && x.fix === f)!;
            applied.push(toIssue(m, [], text));
            text = applyEdit(text, f);
        }
    }
    return { text, applied };
}

/** For the tests only: the page's own autoFix, word for word, on a fresh page with these settings. */
export async function pageAutoFix(text: string, s: Settings): Promise<string> {
    current = s;
    autoBox.checked = true;
    input.value = text;
    return (await autoFix(text, await lint(text), null)).text;
}

/** For the tests only: the cards before they become issues (app.ts check(): `messages` and `extras`). */
export async function checkCards(text: string, s: Settings): Promise<{ messages: Msg[]; extras: Msg[][] }> {
    current = s;
    autoBox.checked = false;
    input.value = text;
    const merged = mergeSame(collapseAlts(await visible(text, await lint(text))), text);
    return { messages: merged.primary, extras: merged.extra };
}
