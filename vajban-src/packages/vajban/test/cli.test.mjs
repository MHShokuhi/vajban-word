// The command line as npm users get it (dist/cli.cjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../dist/cli.cjs", import.meta.url));
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const BAD = "او ميرود و کتاب ها را مي خواند.\nبا این وجود او گفت که خیلی خسته ام.\n";
const FIXED = "او می‌رود و کتاب‌ها را می‌خواند.\nباوجوداین او گفت که خیلی خسته‌ام.\n";
const GOOD = "این متن درست است.\n";
const dir = mkdtempSync(join(tmpdir(), "vajban-cli-"));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name, text) => {
    const p = join(dir, name);
    writeFileSync(p, text);
    return p;
};
/** Run the CLI; env without colour settings unless given. */
function vajban(args, { input, env = {} } = {}) {
    const clean = { ...process.env };
    delete clean.NO_COLOR;
    delete clean.FORCE_COLOR;
    const r = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8", env: { ...clean, ...env } });
    return { code: r.status, out: r.stdout, err: r.stderr };
}

test("--version, -v, --help", () => {
    assert.deepEqual(vajban(["--version"]), { code: 0, out: pkg.version + "\n", err: "" });
    assert.equal(vajban(["-v"]).out, pkg.version + "\n");
    const help = vajban(["--help"]);
    assert.equal(help.code, 0);
    assert.match(help.out, /^Usage: vajban \[options\] \[file \.\.\.\]/);
    for (const opt of ["--fix", "--stdout", "--json", "--level", "--plural", "--colloquial", "--no-editing", "--digits"]) assert.ok(help.out.includes(opt), opt);
});

test("a file with errors: the findings, and exit status 1", () => {
    const r = vajban([file("bad.txt", BAD)]);
    assert.equal(r.code, 1);
    assert.equal(r.err, "");
    assert.match(r.out, /bad\.txt\n/);
    assert.match(r.out, /^ {2}1:4 +error +normalize-characters +‎ميرود‎ → ‎میرود‎$/m);
    assert.match(r.out, /^ {2}2:1 +error +phrases +‎با این وجود‎ → ‎باوجوداین‎$/m);
    // the message and the source, each on its own line, set left to right
    assert.match(r.out, /^‎ +‎«ي» حرف عربی است؛ باید «ی» فارسی نوشته شود‎$/m);
    assert.match(r.out, /^‎ +‎دستور خط، «ها \(نشانۀ جمع\)»، ص ۴۰‎$/m);
    // a change that cannot be seen, said in words
    assert.match(r.out, /‎فاصلۀ معمولی ← نیم‌فاصله‎|نیم‌فاصله/);
    assert.match(r.out, /^5 errors, 0 warnings, 0 suggestions$/m);
    assert.ok(!r.out.includes("\x1b["), "no colour when not a terminal");
});

test("a clean text on stdin: exit status 0", () => {
    assert.deepEqual(vajban([], { input: GOOD }), { code: 0, out: "no issues\n", err: "" });
    assert.deepEqual(vajban(["-"], { input: GOOD }), { code: 0, out: "no issues\n", err: "" });
});

test("warnings and suggestions alone: exit status 0", () => {
    const r = vajban([], { input: "او یک خانه دار است و این موضوع مورد بررسی قرار گرفت." });
    assert.equal(r.code, 0);
    assert.match(r.out, /0 errors, 1 warning, 1 suggestion/);
});

test("several files", () => {
    const r = vajban([file("one.txt", BAD), file("two.txt", GOOD)]);
    assert.equal(r.code, 1);
    assert.match(r.out, /5 errors, 0 warnings, 0 suggestions in 2 files/);
    assert.ok(!r.out.includes("two.txt"), "a file without findings is not listed");
});

test("--json", () => {
    const r = vajban(["--json", file("j.txt", BAD)]);
    assert.equal(r.code, 1);
    const [row] = JSON.parse(r.out);
    assert.equal(row.file.endsWith("j.txt"), true);
    assert.equal(row.issues.length, 5);
    assert.deepEqual(
        { ...row.issues[3], message: undefined, source: undefined },
        { start: 32, end: 43, text: "با این وجود", severity: "error", message: undefined, rule: "phrases", source: undefined, replacements: ["باوجوداین"], auto: false, line: 2, column: 1 }
    );
    assert.deepEqual(JSON.parse(vajban(["--json"], { input: GOOD }).out), [{ file: "<stdin>", issues: [] }]);
});

test("--fix: in place; then what is left", () => {
    const p = file("fix.txt", BAD);
    const r = vajban(["--fix", p]);
    assert.equal(r.code, 0);
    assert.equal(readFileSync(p, "utf8"), FIXED);
    assert.match(r.out, /\(7 fixed\)/);
    assert.match(r.out, /7 fixes made; left: nothing/);
    // a card with two answers is never made: it is left, and so is the exit status
    const q = file("left.txt", "این کتاب رو خوندم و خیلی خوشم اومد.\n");
    const s = vajban(["--fix", "--register", "formal", q]);
    assert.equal(s.code, 0);
    assert.match(s.out, /0 fixes made; left: 0 errors, 0 warnings, 3 suggestions/);
});

test("--fix --stdout, and --fix on stdin: the fixed text, the file untouched", () => {
    const p = file("keep.txt", BAD);
    assert.deepEqual(vajban(["--fix", "--stdout", p]), { code: 0, out: FIXED, err: "" });
    assert.equal(readFileSync(p, "utf8"), BAD);
    assert.deepEqual(vajban(["--fix"], { input: BAD }), { code: 0, out: FIXED, err: "" });
    const j = JSON.parse(vajban(["--fix", "--json"], { input: BAD }).out);
    assert.equal(j[0].text, FIXED);
    assert.equal(j[0].applied.length, 7);
    assert.deepEqual(j[0].issues, []);
});

test("--fix --level auto, --digits", () => {
    assert.equal(vajban(["--fix", "--level", "auto"], { input: BAD }).out, "او می‌رود و کتاب‌ها را می‌خواند.\nبا این وجود او گفت که خیلی خسته ام.\n");
    assert.equal(vajban(["--fix", "--digits"], { input: "سال 1402 ساخته شد." }).out, "سال ۱۴۰۲ ساخته شد.");
});

test("--fix keeps Windows line ends and a BOM", () => {
    const p = file("crlf.txt", "﻿" + BAD.replace(/\n/g, "\r\n"));
    vajban(["--fix", p]);
    assert.equal(readFileSync(p, "utf8"), "﻿" + FIXED.replace(/\n/g, "\r\n"));
});

test("the settings", () => {
    const t = "کتابها را خواندم.";
    assert.match(vajban([], { input: t }).out, /suggestion +plural-ha/);
    assert.match(vajban(["--plural", "apart"], { input: t }).out, /error +plural-ha/);
    assert.equal(vajban(["--plural", "required-only"], { input: t }).out, "no issues\n");
    assert.equal(vajban(["--colloquial"], { input: "این کتاب رو خوندم و خیلی خوشم اومد." }).out, "no issues\n");
    const e = "با این وجود، آنچه که گفت مثمر ثمر بود.";
    assert.match(vajban([], { input: e }).out, /phrases/);
    assert.ok(!/phrases/.test(vajban(["--no-editing"], { input: e }).out));
    assert.ok(!/phrases/.test(vajban(["--editing-off", "phrases,long-sentences"], { input: e }).out));
});

test("colour: on with --color or FORCE_COLOR, off with NO_COLOR or --no-color", () => {
    assert.ok(vajban(["--color"], { input: BAD }).out.includes("\x1b[31m"));
    assert.ok(vajban([], { input: BAD, env: { FORCE_COLOR: "1" } }).out.includes("\x1b[31m"));
    assert.ok(!vajban([], { input: BAD, env: { FORCE_COLOR: "1", NO_COLOR: "1" } }).out.includes("\x1b["));
    assert.ok(!vajban(["--no-color"], { input: BAD, env: { FORCE_COLOR: "1" } }).out.includes("\x1b["));
});

test("--ocr: the suspect words with what they may be and the words around them; exit status 1 if any", () => {
    const ocrText = "من شرو ع کردم و بدیوار تکیه دادم.\n";
    const r = vajban(["--ocr", "--no-color"], { input: ocrText });
    assert.equal(r.code, 1);
    assert.ok(r.out.startsWith("<stdin>\n  1:4   broken   \u200eشرو ع\u200e → \u200eشروع\u200e\n"), r.out);
    assert.match(r.out, /1:17 {2}old/);
    assert.match(r.out, /2 suspect words: 1 broken, 1 old\n$/);
    const j = JSON.parse(vajban(["--ocr", "--json", "--kinds", "old"], { input: ocrText }).out);
    assert.deepEqual(j, [{ file: "<stdin>", suspects: [{ start: 16, end: 22, text: "بدیوار", kind: "old", suggestions: ["به دیوار"], line: 1, column: 17, context: "من شرو ع کردم و بدیوار تکیه دادم." }] }]);
    const clean = vajban(["--ocr"], { input: GOOD });
    assert.equal(clean.code, 0);
    assert.equal(clean.out, "no suspect words\n");
});

test("--ocr --fix: the sure kinds fixed (stdin: to stdout; a file: in place), what is left listed", () => {
    const ocrText = "من شرو ع کردم ازارتباط وجسود.\n";
    const piped = vajban(["--ocr", "--fix"], { input: ocrText });
    assert.equal(piped.out, "من شروع کردم از ارتباط وجسود.\n");
    assert.equal(piped.code, 1);
    const file = join(dir, "ocr.txt");
    writeFileSync(file, ocrText);
    const r = vajban(["--ocr", "--fix", "--no-color", file]);
    assert.equal(r.code, 1);
    assert.equal(readFileSync(file, "utf8"), "من شروع کردم از ارتباط وجسود.\n");
    assert.match(r.out, /\(2 fixed\)/);
    assert.match(r.out, /letters {2}\u200eوجسود\u200e → \u200eوجود\u200e/);
    assert.match(r.out, /2 fixed; 1 suspect word: 1 letters\n$/);
    assert.equal(vajban(["--ocr", "--fix", "--kinds", "letters"], { input: ocrText }).out, ocrText);
    assert.equal(vajban(["--ocr", "--fix", "--loose", "--kinds", "letters"], { input: ocrText }).out, "من شرو ع کردم ازارتباط وجود.\n");
    assert.equal(vajban(["--ocr", "--fix", "--keep-spelling"], { input: "منکه دیدم.\n" }).out, "منکه دیدم.\n");
    assert.equal(vajban(["--ocr", "--fix", "--level", "auto"], { input: "منکه دیدم.\n" }).out, "منکه دیدم.\n");
    assert.equal(vajban(["--ocr", "--fix"], { input: "منکه دیدم.\n" }).out, "من که دیدم.\n");
    assert.equal(vajban(["--ocr", "--fix", "--loose"], { input: "منکه دیدم.\n" }).out, "من که دیدم.\n");
    // the spelling after: the site's own fixes; --keep-spelling leaves it
    assert.equal(vajban(["--ocr", "--fix"], { input: "ازارتباط ، میخواستم بگویم.\n" }).out, "از ارتباط، می‌خواستم بگویم.\n");
    assert.equal(vajban(["--ocr", "--fix", "--keep-spelling"], { input: "ازارتباط ، میخواستم بگویم.\n" }).out, "از ارتباط ، میخواستم بگویم.\n");
    // --keep-print: the print's spelling and joins kept, only look-keeping spacing
    assert.equal(vajban(["--ocr", "--fix", "--keep-print"], { input: "ازارتباط ، میخواستم می خواستم وجواب.\n" }).out, "ازارتباط، میخواستم می‌خواستم وجواب.\n");
    const spelt = join(dir, "spelt.txt");
    writeFileSync(spelt, "ازارتباط ، میخواستم بگویم.\n");
    assert.match(vajban(["--ocr", "--fix", "--no-color", spelt]).out, /^1 fixed, 2 spelling; no suspect words\n$/m);
});

test("usage and file errors: exit status 2", () => {
    for (const args of [["--kinds", "old"], ["--ocr", "--kinds", "x"], ["--ocr", "--level", "auto"], ["--loose"], ["--ocr", "--loose"], ["--keep-spelling"], ["--ocr", "--keep-spelling"], ["--ocr", "--fix", "--keep-spelling", "--level", "auto"], ["--keep-print"], ["--ocr", "--keep-print"], ["--ocr", "--fix", "--keep-print", "--keep-spelling"], ["--ocr", "--fix", "--keep-print", "--level", "auto"], ["--ocr", "--fix", "--level", "all"], ["--ocr", "--plural", "apart"], ["--bogus"], ["--plural", "x"], ["--editing-off", "nope"], ["--register", "x"], ["--stdout"], ["--level", "auto"], ["--fix", "--level", "all"], ["-", "-"]]) {
        const r = vajban(args, { input: GOOD });
        assert.equal(r.code, 2, args.join(" "));
        assert.match(r.err, /^vajban: .*\nTry "vajban --help"\.\n$/, args.join(" "));
        assert.equal(r.out, "");
    }
    const r = vajban([join(dir, "missing.txt")]);
    assert.equal(r.code, 2);
    assert.match(r.err, /missing\.txt: no such file/);
});
