/**
 * `vajban mcp` (or `vajban-mcp`): a Model Context Protocol server over stdio, so an AI app (Claude, Cursor, VS Code…)
 * can check and fix Persian text with the same engine as vajban.com. Everything runs on the user's machine.
 *
 * A small JSON-RPC 2.0 server written by hand (newline-delimited messages on stdin/stdout): initialize, ping,
 * tools/list, tools/call. Logs go to stderr only, never stdout.
 */
import type { CheckOptions, FixOptions, Issue, OcrKind } from "../types/index";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const vajban: typeof import("./index") = require("./index.cjs");

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const OPTION_PROPS = {
    register: {
        type: "string",
        enum: ["auto", "formal", "spoken"],
        description: "auto (default): formal or spoken per sentence, as the site does; formal / spoken: the whole text"
    },
    plural: {
        type: "string",
        enum: ["required-only", "recommended", "apart"],
        description: "«ها»ی جمع: required-only, recommended (default: «کتابها» gets a blue suggestion), apart"
    },
    editing: { type: "boolean", description: "ویرایش زبانی (language editing) on (default) or off" }
};

const TOOLS = [
    {
        name: "check_persian_text",
        title: "Check Persian text (واج‌بان)",
        description:
            "Check Persian (Farsi) text by «دستور خطّ فارسی» of the Persian Academy, as vajban.com does. Returns every issue " +
            "with its severity (error = certain, warning = maybe, suggestion), the flagged text, a Persian explanation, the " +
            "book reference and the suggested replacements. Use it on Persian text you wrote, translated or were given.",
        inputSchema: {
            type: "object",
            properties: { text: { type: "string", description: "The Persian text" }, ...OPTION_PROPS },
            required: ["text"]
        },
        annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
        name: "fix_persian_text",
        title: "Fix Persian text (واج‌بان)",
        description:
            "Fix Persian (Farsi) text as vajban.com's «درست‌کن» does: only the certain fixes (never a guess), and returns the " +
            "fixed text and what changed. Warnings and suggestions are left for you or the user to decide; call " +
            "check_persian_text to see them. Use it before giving Persian text to the user.",
        inputSchema: {
            type: "object",
            properties: {
                text: { type: "string", description: "The Persian text" },
                level: {
                    type: "string",
                    enum: ["certain", "auto"],
                    description: "certain (default): every certain fix; auto: only the silent typing fixes"
                },
                digits: { type: "boolean", description: "also write numbers in Persian digits (default false)" },
                ...OPTION_PROPS
            },
            required: ["text"]
        },
        annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
        name: "find_ocr_errors",
        title: "Find OCR errors in Persian text (واج‌بان)",
        description:
            "For Persian text from OCR (a scanned book or page): lists only the words the text likely gets wrong, each with " +
            "the words around it and what it may be. Kinds: broken (a word cut by a space: «شرو ع» → «شروع»), joined (words " +
            "run together: «ازارتباط» → «از ارتباط»), letters (letters OCR confuses: «جادوثی» → «جادویی», «خسودم» → «خودم»), " +
            "old («ب» joined as old books print it: «بدیوار»; likely as written), unknown (nothing found: judge from the " +
            "context). The suggestions are guesses: judge each in its context and correct only those. Do not run " +
            "fix_persian_text on OCR text: its rules trust the words and make OCR text worse; use fix_ocr_text. Nothing is changed.",
        inputSchema: {
            type: "object",
            properties: {
                text: { type: "string", description: "The OCR text" },
                kinds: {
                    type: "array",
                    items: { type: "string", enum: ["broken", "joined", "letters", "old", "unknown"] },
                    description: "only these kinds (default: all)"
                }
            },
            required: ["text"]
        },
        annotations: { readOnlyHint: true, openWorldHint: false }
    },
    {
        name: "fix_ocr_text",
        title: "Fix OCR'd Persian text (واج‌بان)",
        description:
            "For Persian text from OCR (a scanned book or page): fixes the sure OCR errors, then the spelling in the mode you " +
            "choose, and returns the fixed text, what changed and the suspects left for you to judge. Pick the mode by what " +
            "the text is for:\n" +
            "- print: an old book to be kept exactly as it was printed (a digital edition, an archive, a quotation). Nothing " +
            "a reader sees changes: only «می/ها/است/بی/تر» spacing where the word keeps its look («می کند» → «می‌کند»; " +
            "«میکند», «بموجب» stay), spaces next to punctuation («است .» → «است.») and Arabic «ي/ك/ى» → «ی/ک». Never a " +
            "letter, hamza, ezafe, join or split; no OCR split either unless kinds or loose are given. On 55 fa.wikisource " +
            "books this kept the text as near the print as the raw scan; the default took it 16% further away.\n" +
            "- certain (default): a modern reader's edition. The sure OCR splits («ازارتباط» → «از ارتباط»), then every " +
            "certain fix of vajban.com's «درست‌کن» without language editing: «میکند» → «می‌کند», «اطاق» → «اتاق», " +
            "«آنرا» → «آن را», old joined «ب»/«را» set apart («بدیوار» → «به دیوار»). Changes the print's spelling.\n" +
            "- auto: the sure OCR splits and only the silent typing fixes (punctuation spaces, «می», «ها», ZWNJs, «ي/ك»).\n" +
            "- ocr-only: the sure OCR splits only; the spelling untouched, Arabic «ي/ك» included.\n" +
            "No mode fixes letters OCR misread («خسودم»): those are in `skipped`; judge each in context (or call " +
            "find_ocr_errors) and correct them yourself. Do not run fix_persian_text on OCR text.",
        inputSchema: {
            type: "object",
            properties: {
                text: { type: "string", description: "The OCR text" },
                mode: {
                    type: "string",
                    enum: ["print", "certain", "auto", "ocr-only"],
                    description: "print: keep the print's look; certain (default): modern spelling; auto: silent fixes only; ocr-only: no spelling fixes"
                },
                kinds: {
                    type: "array",
                    items: { type: "string", enum: ["broken", "joined", "letters", "old", "unknown"] },
                    description: "the OCR kinds to fix (default joined and broken; none in print mode)"
                },
                loose: { type: "boolean", description: "put in every first guess of the kinds, not only a word's one sure guess (more fixed, less sure)" }
            },
            required: ["text"]
        },
        annotations: { readOnlyHint: true, openWorldHint: false }
    }
];

const OCR_LABEL: Record<OcrKind, string> = { broken: "شکسته", joined: "چسبیده", letters: "حرف", old: "املای قدیم", unknown: "ناشناخته" };
/** The words around a suspect, on one line (about four words a side). */
function contextOf(text: string, start: number, end: number): string {
    const before = text.slice(Math.max(0, start - 40), start).replace(/\s+/g, " ");
    const after = text.slice(end, end + 40).replace(/\s+/g, " ");
    const b = before.length === 40 && start > 40 ? before.slice(before.indexOf(" ") + 1) : before;
    const a = after.length === 40 ? after.slice(0, after.lastIndexOf(" ")) : after;
    return (b + text.slice(start, end) + a).trim();
}

type Args = Record<string, unknown>;

function options(a: Args): CheckOptions {
    const o: CheckOptions = {};
    if (a.register === "auto" || a.register === "formal" || a.register === "spoken") o.register = a.register;
    if (a.plural === "required-only" || a.plural === "recommended" || a.plural === "apart") o.plural = a.plural;
    if (typeof a.editing === "boolean") o.editing = a.editing;
    return o;
}

const SEVERITY: Record<string, string> = { error: "قرمز (قطعی)", warning: "زرد (شاید)", suggestion: "آبی (پیشنهاد)" };

function issueLine(i: Issue, n: number): string {
    const to = i.replacements.length ? ` ← ${i.replacements.map((r) => `«${r}»`).join(" یا ")}` : "";
    return `${n}. [${SEVERITY[i.severity] ?? i.severity}] «${i.text}»${to}: ${i.message}${i.source ? ` (${i.source})` : ""}`;
}

const brief = (i: Issue) => ({
    start: i.start,
    end: i.end,
    text: i.text,
    severity: i.severity,
    message: i.message,
    source: i.source,
    replacements: i.replacements
});

async function callTool(name: string, a: Args) {
    if (typeof a.text !== "string") throw { code: -32602, message: "«text» (a string) is required" };
    if (name === "check_persian_text") {
        const issues = await vajban.check(a.text, options(a));
        const count = (s: string) => issues.filter((i) => i.severity === s).length;
        const head = issues.length
            ? `${issues.length} مورد: ${count("error")} قرمز، ${count("warning")} زرد، ${count("suggestion")} آبی`
            : "ایرادی پیدا نشد.";
        return {
            content: [{ type: "text", text: [head, ...issues.map(issueLine)].join("\n") }],
            structuredContent: { issues: issues.map(brief) }
        };
    }
    if (name === "fix_persian_text") {
        const o: FixOptions = { ...options(a) };
        if (a.level === "auto" || a.level === "certain") o.level = a.level;
        if (typeof a.digits === "boolean") o.digits = a.digits;
        const r = await vajban.fix(a.text, o);
        const changes = r.applied.length ? `\n\n${r.applied.length} اصلاح:\n${r.applied.map(issueLine).join("\n")}` : "\n\nچیزی برای اصلاح قطعی نبود.";
        return {
            content: [{ type: "text", text: r.text + changes }],
            structuredContent: { text: r.text, applied: r.applied.map(brief) }
        };
    }
    if (name === "find_ocr_errors") {
        const want = Array.isArray(a.kinds) && a.kinds.length ? new Set(a.kinds.map(String)) : null;
        const found = (await vajban.ocr(a.text)).filter((s) => !want || want.has(s.kind));
        const rows = found.map((s) => ({ ...s, context: contextOf(a.text as string, s.start, s.end) }));
        const lines = rows.map(
            (s, n) => `${n + 1}. [${OCR_LABEL[s.kind]}] «${s.text}»${s.suggestions.length ? ` ← ${s.suggestions.map((x) => `«${x}»`).join(" یا ")}` : ""} — …${s.context}…`
        );
        const head = rows.length ? `${rows.length} کلمهٔ مشکوک:` : "کلمهٔ مشکوکی پیدا نشد.";
        return { content: [{ type: "text", text: [head, ...lines].join("\n") }], structuredContent: { suspects: rows } };
    }
    if (name === "fix_ocr_text") {
        const MODES: Record<string, boolean | "print" | "certain" | "auto"> = { print: "print", certain: "certain", auto: "auto", "ocr-only": false };
        if (a.mode !== undefined && !(String(a.mode) in MODES)) throw { code: -32602, message: "«mode»: print, certain, auto or ocr-only" };
        const kinds = Array.isArray(a.kinds) && a.kinds.length ? (a.kinds.map(String) as OcrKind[]) : undefined;
        const r = await vajban.ocrFix(a.text, { spelling: MODES[String(a.mode ?? "certain")], kinds, loose: a.loose === true });
        const n = r.applied.length + r.spelling.length;
        const left = r.skipped.length
            ? `\n\n${r.skipped.length} کلمهٔ مشکوکِ مانده (در متن ورودی؛ در متن خودت بسنج):\n` +
              r.skipped.map((s, k) => `${k + 1}. [${OCR_LABEL[s.kind]}] «${s.text}»${s.suggestions.length ? ` ← ${s.suggestions.map((x) => `«${x}»`).join(" یا ")}` : ""} — …${contextOf(a.text as string, s.start, s.end)}…`).join("\n")
            : "";
        return {
            content: [{ type: "text", text: `${r.text}\n\n${n ? `${r.applied.length} اصلاح OCR، ${r.spelling.length} اصلاح املا.` : "چیزی عوض نشد."}${left}` }],
            structuredContent: { text: r.text, applied: r.applied, spelling: r.spelling.map(brief), skipped: r.skipped }
        };
    }
    throw { code: -32602, message: `unknown tool: ${name}` };
}

function send(msg: unknown) {
    process.stdout.write(JSON.stringify(msg) + "\n");
}

async function handle(m: { id?: number | string | null; method?: string; params?: Args }) {
    const isRequest = m.id !== undefined && m.id !== null;
    try {
        let result: unknown;
        switch (m.method) {
            case "initialize": {
                const asked = typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "";
                result = {
                    protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
                    capabilities: { tools: {} },
                    serverInfo: { name: "vajban", title: "واج‌بان", version: vajban.version },
                    instructions:
                        "Persian orthography by «دستور خطّ فارسی» (vajban.com). Call fix_persian_text on Persian text before " +
                        "showing it to the user; call check_persian_text to list every issue with its reason. For OCR text " +
                        "(a scanned book), never fix_persian_text: call fix_ocr_text, mode print to keep an old book as printed or " +
                        "certain (default) for modern spelling, then judge the suspects it leaves; or find_ocr_errors to only list them."
                };
                vajban.ready().catch(() => {}); // load the lexicon while the client finishes its handshake
                break;
            }
            case "ping":
                result = {};
                break;
            case "tools/list":
                result = { tools: TOOLS };
                break;
            case "tools/call": {
                const p = m.params ?? {};
                try {
                    result = await callTool(String(p.name), (p.arguments as Args) ?? {});
                } catch (e) {
                    if (e && typeof e === "object" && "code" in e) throw e;
                    result = { content: [{ type: "text", text: `خطا: ${(e as Error)?.message ?? e}` }], isError: true };
                }
                break;
            }
            default:
                if (!isRequest) return; // notifications (initialized, cancelled…) need no answer
                throw { code: -32601, message: `method not found: ${m.method}` };
        }
        if (isRequest) send({ jsonrpc: "2.0", id: m.id, result });
    } catch (e) {
        const err = e as { code?: number; message?: string };
        if (isRequest) send({ jsonrpc: "2.0", id: m.id, error: { code: err.code ?? -32603, message: err.message ?? String(e) } });
    }
}

export function serve(): void {
    let buf = "";
    const pending = new Set<Promise<void>>();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk: string) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            let msg;
            try {
                msg = JSON.parse(line);
            } catch {
                send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
                continue;
            }
            for (const m of Array.isArray(msg) ? msg : [msg]) {
                const job = handle(m).finally(() => pending.delete(job));
                pending.add(job);
            }
        }
    });
    // the client closed stdin: answer every request already received, then stop
    process.stdin.on("end", () => {
        void Promise.allSettled([...pending]).then(() => process.exit(0));
    });
}

if (require.main === module) serve();
