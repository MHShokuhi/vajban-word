/**
 * The command line: `vajban file.txt…` or text on stdin. The findings print one per finding, the position and severity
 * first (left to right) and the Persian after them, with direction marks so a terminal that lays out right-to-left text
 * keeps each part in its place.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { explainChange } from "../../web/src/labels";
import type { CheckOptions, FixOptions, Issue, EditingRule, OcrKind, OcrSuspect } from "../types/index";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const vajban: typeof import("./index") = require("./index.cjs");

const HELP = `Usage: vajban [options] [file ...]

Check Persian text by the rules of vajban.com (دستور خطّ فارسی، فرهنگستان).
With no file, or with "-", the text is read from stdin. Everything runs locally.

Options:
  --fix                 make the certain fixes, as the site's «درست‌کن», in place
                        (stdin: the fixed text goes to stdout)
  --stdout              with --fix: print the fixed text instead of writing the file
  --level <level>       with --fix: certain (default) | auto (only the silent typing fixes)
  --digits              with --fix: also write numbers in Persian digits
  --json                print the findings as JSON
  --plural <mode>       «ها»ی جمع: required-only | recommended (default) | apart
  --colloquial          the whole text is colloquial (محاوره‌ای)
  --register <r>        auto (default, per sentence) | formal | spoken
  --no-editing          turn language editing (ویرایش زبانی) off
  --editing-off <list>  turn single editing rules off, comma-separated
                        (${vajban.editingRules.join(", ")})
  --ocr                 the OCR mode: list only the words a scanned text gets wrong (cut by a space,
                        run together, letters OCR confuses, unknown), each with what it may be and
                        the words around it, to send to a strong model; nothing is changed
  --ocr --fix           the OCR mode, fixing, carefully: of the sure kinds (joined, broken), put in a
                        word's only guess if it just moves spaces and sets no joining letters apart,
                        in place (stdin, --stdout: the text goes to stdout); list what is left
  --loose               with --ocr --fix: put in the first guess of every word of the kinds
  --keep-spelling       with --ocr --fix: fix only OCR's errors, not the spelling (by default «درست‌کن»
                        follows, without the editing rules: spaces around punctuation, «می», «ها»,
                        ZWNJs and every certain red fix; with --level auto only the silent ones)
  --keep-print          with --ocr --fix: an old book kept as printed, nothing a reader sees changed:
                        only «می»، «ها»، «است»، «بی»، «تر» spacing that keeps the look («می کند» →
                        «می‌کند»; «میکند»، «بموجب»، «ترا» stay), spaces by punctuation, Arabic «ي/ك»;
                        no OCR split unless --kinds or --loose
  --kinds <list>        with --ocr: only these kinds, comma-separated (broken, joined, letters, old,
                        unknown; default: all; with --fix: the kinds to fix, default joined,broken)
  --color, --no-color   force colours on or off (default: on for a terminal; NO_COLOR is honoured)
  -v, --version         print the version
  mcp                   run as an MCP server on stdio (for Claude, Cursor, VS Code…)
  -h, --help            print this help

Exit status: 0 if no error (red) was found, 1 if one was (after --fix: if one is left; with --ocr: if a word was
listed, after --fix: if one is left), 2 on a usage or file error.

https://vajban.com`;

const LRM = "‎";
/** A piece of Persian between left-to-right marks: in a left-to-right line it stays where it is written. */
const iso = (s: string) => LRM + s + LRM;
/** Line breaks, tabs and the invisible characters shown, so a finding stays on its line and can be seen. */
const shown = (s: string) => s.replace(/\n/g, "⏎").replace(/\t/g, "⇥");

function main(argv: string[]): Promise<number> | number {
    let args;
    try {
        args = parseArgs({
            args: argv,
            allowPositionals: true,
            options: {
                fix: { type: "boolean" },
                stdout: { type: "boolean" },
                level: { type: "string" },
                digits: { type: "boolean" },
                json: { type: "boolean" },
                plural: { type: "string" },
                colloquial: { type: "boolean" },
                register: { type: "string" },
                "no-editing": { type: "boolean" },
                ocr: { type: "boolean" },
                kinds: { type: "string" },
                loose: { type: "boolean" },
                "keep-spelling": { type: "boolean" },
                "keep-print": { type: "boolean" },
                "editing-off": { type: "string" },
                color: { type: "boolean" },
                "no-color": { type: "boolean" },
                version: { type: "boolean", short: "v" },
                help: { type: "boolean", short: "h" }
            }
        });
    } catch (e) {
        return usage((e as Error).message);
    }
    const o = args.values;
    if (o.help) {
        process.stdout.write(HELP + "\n");
        return 0;
    }
    if (o.version) {
        process.stdout.write(vajban.version + "\n");
        return 0;
    }
    if (!o.fix && (o.stdout || o.level !== undefined || o.digits)) return usage("--stdout, --level and --digits go with --fix");
    if (!o.ocr && o.kinds !== undefined) return usage("--kinds goes with --ocr");
    if (o.loose && !(o.ocr && o.fix)) return usage("--loose goes with --ocr --fix");
    if (o["keep-spelling"] && !(o.ocr && o.fix)) return usage("--keep-spelling goes with --ocr --fix");
    if (o["keep-spelling"] && o.level !== undefined) return usage("--keep-spelling and --level: one or the other");
    if (o["keep-print"] && !(o.ocr && o.fix)) return usage("--keep-print goes with --ocr --fix");
    if (o["keep-print"] && (o.level !== undefined || o["keep-spelling"])) return usage("--keep-print, --keep-spelling and --level: one of them");
    if (o.ocr && o.level !== undefined && o.level !== "auto" && o.level !== "certain") return usage("--level: certain or auto");
    if (o.ocr && (o.digits || o.plural !== undefined || o.colloquial || o.register !== undefined || o["no-editing"] || o["editing-off"])) return usage("--ocr takes no settings (only --fix, --stdout, --level, --kinds, --loose, --keep-spelling, --keep-print, --json)");
    let kinds: Set<OcrKind> | null = null;
    if (o.kinds !== undefined) {
        const all: OcrKind[] = ["broken", "joined", "letters", "old", "unknown"];
        const asked = o.kinds.split(",").map((k) => k.trim()).filter(Boolean);
        const bad = asked.find((k) => !all.includes(k as OcrKind));
        if (bad !== undefined || !asked.length) return usage(`--kinds: one or more of ${all.join(", ")}`);
        kinds = new Set(asked as OcrKind[]);
    }
    const options: FixOptions = {};
    if (o.plural !== undefined) options.plural = o.plural as FixOptions["plural"];
    if (o.register !== undefined) options.register = o.register as FixOptions["register"];
    if (o.colloquial) options.colloquial = true;
    if (o["no-editing"]) options.editing = false;
    else if (o["editing-off"]) options.editing = Object.fromEntries(o["editing-off"].split(",").map((r) => [r.trim() as EditingRule, false]).filter(([r]) => r));
    if (o.level !== undefined) options.level = o.level as FixOptions["level"];
    if (o.digits) options.digits = true;
    const env = process.env;
    const color = o["no-color"] ? false : o.color ? true : !("NO_COLOR" in env && env.NO_COLOR !== "") && (env.FORCE_COLOR ? env.FORCE_COLOR !== "0" : !!process.stdout.isTTY && env.TERM !== "dumb");
    const files = args.positionals.length ? args.positionals : ["-"];
    if (files.filter((f) => f === "-").length > 1) return usage('stdin ("-") can be read only once');
    if (o.ocr) return runOcr(files, kinds, !!o.json, color, !!o.fix, !!o.stdout, !!o.loose, o["keep-print"] ? "print" : o["keep-spelling"] ? false : o.level === "auto" ? "auto" : "certain");
    return run(files, options, !!o.fix, !!o.stdout, !!o.json, color);
}

function usage(msg: string): number {
    process.stderr.write(`vajban: ${msg}\nTry "vajban --help".\n`);
    return 2;
}

type Located = Issue & { line: number; column: number };
type Result = { file: string; issues: Located[]; applied?: Issue[]; text?: string };

/** Each issue with the 1-based line and column of its start (in the text as checked: after --fix, the fixed text). */
function withLines(text: string, issues: Issue[]): Located[] {
    return issues.map((i) => {
        const before = text.slice(0, i.start);
        return { ...i, line: before.split("\n").length, column: i.start - before.lastIndexOf("\n") };
    });
}

async function run(files: string[], options: FixOptions, fixing: boolean, toStdout: boolean, json: boolean, color: boolean): Promise<number> {
    const checkOptions: CheckOptions = { ...options };
    delete (checkOptions as FixOptions).level;
    delete (checkOptions as FixOptions).digits;
    const results: Result[] = [];
    let failed = false;
    for (const file of files) {
        const name = file === "-" ? "<stdin>" : file;
        let raw: string;
        try {
            raw = readFileSync(file === "-" ? 0 : file, "utf8");
        } catch (e) {
            process.stderr.write(`vajban: ${name}: ${(e as NodeJS.ErrnoException).code === "ENOENT" ? "no such file" : (e as Error).message}\n`);
            failed = true;
            continue;
        }
        // the site sees «\n» only: Windows line ends are checked as «\n» and written back as they were
        const crlf = /\r\n/.test(raw) && !/(^|[^\r])\n/.test(raw);
        const bom = raw.startsWith("﻿") ? "﻿" : "";
        let text = raw.slice(bom.length).replace(/\r\n?/g, "\n");
        try {
            if (fixing) {
                const r = await vajban.fix(text, options);
                text = r.text;
                const out = bom + (crlf ? text.replace(/\n/g, "\r\n") : text);
                if (toStdout || file === "-") {
                    if (!json) process.stdout.write(out);
                } else if (out !== raw) writeFileSync(file, out);
                results.push({ file: name, applied: r.applied, issues: withLines(text, await vajban.check(text, checkOptions)), ...(json && (toStdout || file === "-") ? { text: out } : {}) });
            } else {
                results.push({ file: name, issues: withLines(text, await vajban.check(text, checkOptions)) });
            }
        } catch (e) {
            if (e instanceof TypeError && /^vajban:/.test(e.message)) return usage(e.message.replace(/^vajban: /, ""));
            throw e;
        }
        if (!json && !(fixing && (toStdout || file === "-"))) print(results[results.length - 1], color);
    }
    const errors = results.reduce((n, r) => n + r.issues.filter((i) => i.severity === "error").length, 0);
    if (json) {
        const rows = results.map((r) => ({ file: r.file, ...(r.text !== undefined ? { text: r.text } : {}), ...(r.applied ? { applied: r.applied } : {}), issues: r.issues }));
        process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    } else if (!(fixing && (toStdout || files.includes("-")))) {
        summary(results, color, fixing);
    }
    return failed ? 2 : errors ? 1 : 0;
}

type OcrRow = OcrSuspect & { line: number; column: number; context: string };
/** The words around a suspect, on one line: what a model needs to judge it (about four words a side). */
function contextOf(text: string, start: number, end: number): string {
    const before = text.slice(Math.max(0, start - 40), start).replace(/\s+/g, " ");
    const after = text.slice(end, end + 40).replace(/\s+/g, " ");
    const b = before.length === 40 && start > 40 ? before.slice(before.indexOf(" ") + 1) : before;
    const a = after.length === 40 ? after.slice(0, after.lastIndexOf(" ")) : after;
    return (b + text.slice(start, end) + a).trim();
}
const OCR_LABEL: Record<OcrKind, string> = { broken: "شکسته", joined: "چسبیده", letters: "حرف", old: "املای قدیم", unknown: "ناشناخته" };

async function runOcr(files: string[], kinds: Set<OcrKind> | null, json: boolean, color: boolean, fixing: boolean, toStdout: boolean, loose: boolean, spelling: false | "auto" | "certain" | "print"): Promise<number> {
    const rows: Array<{ file: string; text?: string; applied?: OcrSuspect[]; spelling?: Issue[]; suspects: OcrRow[] }> = [];
    let failed = false;
    for (const file of files) {
        const name = file === "-" ? "<stdin>" : file;
        let raw: string;
        try {
            raw = readFileSync(file === "-" ? 0 : file, "utf8");
        } catch (e) {
            process.stderr.write(`vajban: ${name}: ${(e as NodeJS.ErrnoException).code === "ENOENT" ? "no such file" : (e as Error).message}\n`);
            failed = true;
            continue;
        }
        const crlf = /\r\n/.test(raw) && !/(^|[^\r])\n/.test(raw);
        const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
        let text = raw.slice(bom.length).replace(/\r\n?/g, "\n");
        let applied: OcrSuspect[] | undefined;
        let spelt: Issue[] | undefined;
        const piped = fixing && (toStdout || file === "-");
        if (fixing) {
            const r = await vajban.ocrFix(text, { ...(kinds ? { kinds: [...kinds] } : {}), loose, spelling });
            text = r.text;
            applied = r.applied;
            spelt = r.spelling;
            const out = bom + (crlf ? text.replace(/\n/g, "\r\n") : text);
            if (piped) {
                if (!json) process.stdout.write(out);
            } else if (out !== raw) writeFileSync(file, out);
        }
        // after a fix: every kind still in the text, at its place in the fixed text
        const found = (await vajban.ocr(text)).filter((s) => fixing || !kinds || kinds.has(s.kind));
        const suspects = withLines(text, found as unknown as Issue[]).map((s) => ({ ...(s as unknown as OcrRow), context: contextOf(text, s.start, s.end) }));
        rows.push({ file: name, ...(json && piped ? { text: bom + (crlf ? text.replace(/\n/g, "\r\n") : text) } : {}), ...(applied ? { applied } : {}), ...(spelt ? { spelling: spelt } : {}), suspects });
        if (!json && !piped && (suspects.length || applied?.length || spelt?.length)) {
            const note = applied ? `(${applied.length} fixed${spelt?.length ? `, ${spelt.length} spelling` : ""})` : "";
            process.stdout.write(paint(color, name, "underline") + (note ? "  " + paint(color, note, "dim") : "") + "\n");
            const pos = suspects.map((s) => `${s.line}:${s.column}`);
            const wPos = Math.max(0, ...pos.map((p) => p.length));
            const pad = LRM + " ".repeat(wPos + 4);
            suspects.forEach((s, k) => {
                const tint = s.kind === "unknown" ? "red" : s.kind === "old" ? "dim" : "yellow";
                const what = s.suggestions.length ? `${iso(s.text)} → ${s.suggestions.map(iso).join(" | ")}` : iso(s.text);
                process.stdout.write(`  ${pos[k].padEnd(wPos)}  ${paint(color, s.kind.padEnd(8), tint)} ${what}\n`);
                process.stdout.write(`${pad}${paint(color, iso(`${OCR_LABEL[s.kind]}: …${shown(s.context)}…`), "dim")}\n`);
            });
            process.stdout.write("\n");
        }
    }
    const all = rows.flatMap((r) => r.suspects);
    if (json) process.stdout.write(JSON.stringify(rows, null, 2) + "\n");
    else if (!(fixing && (toStdout || files.includes("-")))) {
        const fixed = rows.reduce((n, r) => n + (r.applied?.length ?? 0), 0);
        const spelt = rows.reduce((n, r) => n + (r.spelling?.length ?? 0), 0);
        if (fixing) process.stdout.write(`${fixed} fixed${spelt ? `, ${spelt} spelling` : ""}; `);
        const by = (["broken", "joined", "letters", "old", "unknown"] as OcrKind[]).map((k) => [k, all.filter((s) => s.kind === k).length] as const).filter(([, n]) => n);
        const files = rows.length > 1 ? ` in ${rows.length} files` : "";
        process.stdout.write(all.length ? `${all.length} suspect word${all.length === 1 ? "" : "s"}${files}: ${by.map(([k, n]) => `${n} ${k}`).join(", ")}\n` : `no suspect words${files}\n`);
    }
    return failed ? 2 : all.length ? 1 : 0;
}

const SGR = { red: 31, yellow: 33, blue: 34, dim: 2, bold: 1, underline: 4 } as const;
const paint = (on: boolean, s: string, ...codes: Array<keyof typeof SGR>) => (on && codes.length ? `\x1b[${codes.map((c) => SGR[c]).join(";")}m${s}\x1b[0m` : s);
const COLOR: Record<Issue["severity"], keyof typeof SGR> = { error: "red", warning: "yellow", suggestion: "blue" };

function print(r: Result, color: boolean) {
    if (!r.issues.length && !r.applied?.length) return;
    process.stdout.write(paint(color, r.file, "underline") + (r.applied?.length ? "  " + paint(color, `(${r.applied.length} fixed)`, "dim") : "") + "\n");
    const pos = r.issues.map((i) => `${i.line}:${i.column}`);
    const wPos = Math.max(0, ...pos.map((p) => p.length));
    const wRule = Math.max(0, ...r.issues.map((i) => i.rule.length));
    const pad = LRM + " ".repeat(wPos + 4);
    r.issues.forEach((i, k) => {
        const sev = paint(color, i.severity.padEnd(10), COLOR[i.severity]);
        const change = i.replacements.length ? `${iso(shown(i.text))} → ${i.replacements.map((x) => iso(shown(x) || "(حذف)")).join(" | ")}` : iso(shown(i.text));
        process.stdout.write(`  ${pos[k].padEnd(wPos)}  ${sev} ${paint(color, i.rule.padEnd(wRule), "dim")}  ${change}\n`);
        // a change the eye cannot see (a half-space for a space): said in words, as the site does
        const unseen = i.replacements.length === 1 ? explainChange(i.text, i.replacements[0]) : null;
        if (unseen) process.stdout.write(`${pad}${iso(`${unseen[0]} ← ${unseen[1]}`)}\n`);
        process.stdout.write(`${pad}${iso(i.message)}\n`);
        if (i.source) process.stdout.write(`${pad}${paint(color, iso(i.source), "dim")}\n`);
    });
    if (r.issues.length) process.stdout.write("\n");
}

function summary(results: Result[], color: boolean, fixing: boolean) {
    const all = results.flatMap((r) => r.issues);
    const n = (sev: Issue["severity"]) => all.filter((i) => i.severity === sev).length;
    const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : /x$/.test(word) ? "es" : "s"}`;
    const fixed = results.reduce((k, r) => k + (r.applied?.length ?? 0), 0);
    const parts = [paint(color, plural(n("error"), "error"), n("error") ? "red" : "dim"), plural(n("warning"), "warning"), plural(n("suggestion"), "suggestion")];
    const head = fixing ? `${plural(fixed, "fix")} made; left: ` : "";
    const files = results.length > 1 ? ` in ${plural(results.length, "file")}` : "";
    if (!all.length) process.stdout.write(`${head}${fixing ? "nothing" : "no issues"}${files}\n`);
    else process.stdout.write(`${head}${parts.join(", ")}${files}\n`);
}

// output piped into a reader that stops early («vajban … | head»): stop quietly
process.stdout.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code !== "EPIPE") throw e;
    process.exit(process.exitCode ?? 0);
});

// `vajban mcp`: the Model Context Protocol server (src/mcp.ts) on stdio, for AI apps
if (process.argv[2] === "mcp") {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("./mcp.cjs").serve();
} else Promise.resolve()
    .then(() => main(process.argv.slice(2)))
    .then(
        (code) => {
            process.exitCode = code;
        },
        (e) => {
            process.stderr.write(`vajban: ${(e as Error)?.stack ?? e}\n`);
            process.exitCode = 2;
        }
    );
