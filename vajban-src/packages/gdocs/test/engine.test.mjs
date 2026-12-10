// The built engine (../web/dist/gdocs) as the sidebar loads it: two plain scripts in one global scope, then check().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const dist = new URL("../../web/dist/gdocs/", import.meta.url);
const ctx = vm.createContext({ console, setTimeout, clearTimeout, queueMicrotask, TextEncoder, TextDecoder, URL });
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInContext(readFileSync(new URL("lexicon.js", dist), "utf8"), ctx);
vm.runInContext(readFileSync(new URL("engine.js", dist), "utf8"), ctx);
const engine = ctx.VajbanEngine;

test("the engine loads and reports its version", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../web/package.json", import.meta.url), "utf8"));
    assert.equal(engine.version, pkg.version);
});

test("a missing half-space is a red card with the fix", async () => {
    const issues = await engine.check("من میخواهم بروم.");
    const i = issues.find((x) => x.text.includes("میخواهم"));
    assert.ok(i, JSON.stringify(issues));
    assert.equal(i.severity, "error");
    assert.ok(i.replacements.includes("می‌خواهم"));
});

test("the lexicon is loaded: a misspelt word is caught", async () => {
    const issues = await engine.check("این یک متن آزمایشی است که اشتباح دارد.");
    assert.ok(issues.some((x) => x.text.includes("اشتباح")), JSON.stringify(issues));
});

test("checks run one at a time and each gets its own text", async () => {
    const [a, b] = await Promise.all([engine.check("میخواهم"), engine.check("درست است.")]);
    assert.ok(a.length > 0);
    assert.equal(b.length, 0);
});
