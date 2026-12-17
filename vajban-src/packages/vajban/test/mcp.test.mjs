// The MCP server (dist/mcp.cjs, and `vajban mcp`) over stdio: the handshake, the tool list, both tools, errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const dist = (f) => fileURLToPath(new URL(`../dist/${f}`, import.meta.url));

function session(args) {
    const p = spawn(process.execPath, args, { stdio: ["pipe", "pipe", "inherit"] });
    let buf = "";
    const waiting = new Map();
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c) => {
        buf += c;
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
            const m = JSON.parse(buf.slice(0, nl));
            buf = buf.slice(nl + 1);
            waiting.get(m.id)?.(m);
        }
    });
    let id = 0;
    const call = (method, params) =>
        new Promise((res) => {
            const i = ++id;
            waiting.set(i, res);
            p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: i, method, params }) + "\n");
        });
    const notify = (method) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
    return { call, notify, close: () => p.stdin.end() };
}

for (const args of [[dist("mcp.cjs")], [dist("cli.cjs"), "mcp"]]) {
    test(`MCP over stdio: ${args.map((a) => a.split("/").pop()).join(" ")}`, async () => {
        const s = session(args);
        const init = await s.call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
        assert.equal(init.result.protocolVersion, "2025-06-18");
        assert.equal(init.result.serverInfo.name, "vajban");
        s.notify("notifications/initialized");

        const list = await s.call("tools/list", {});
        assert.deepEqual(list.result.tools.map((t) => t.name), ["check_persian_text", "fix_persian_text", "find_ocr_errors", "fix_ocr_text"]);

        const page = "بعضي ها می كنند .\nاو ميکند و بموجب آن ازارتباط گفت";
        const pr = await s.call("tools/call", { name: "fix_ocr_text", arguments: { text: page, mode: "print" } });
        assert.equal(pr.result.structuredContent.text, "بعضی‌ها می‌کنند.\nاو میکند و بموجب آن ازارتباط گفت");
        const md = await s.call("tools/call", { name: "fix_ocr_text", arguments: { text: page } });
        assert.match(md.result.structuredContent.text, /از ارتباط/);
        assert.match(md.result.structuredContent.text, /می‌کند و به‌موجب/);
        const only = await s.call("tools/call", { name: "fix_ocr_text", arguments: { text: page, mode: "ocr-only" } });
        assert.match(only.result.structuredContent.text, /^بعضي ها می كنند \.\nاو ميکند و بموجب آن از ارتباط گفت$/);
        const badMode = await s.call("tools/call", { name: "fix_ocr_text", arguments: { text: page, mode: "x" } });
        assert.equal(badMode.error.code, -32602);

        const ocr = await s.call("tools/call", { name: "find_ocr_errors", arguments: { text: "من شرو ع کردم و بدیوار تکیه دادم.", kinds: ["broken"] } });
        assert.deepEqual(ocr.result.structuredContent.suspects, [
            { start: 3, end: 8, text: "شرو ع", kind: "broken", suggestions: ["شروع"], context: "من شرو ع کردم و بدیوار تکیه دادم." }
        ]);
        assert.match(ocr.result.content[0].text, /^1 کلمهٔ مشکوک:\n1\. \[شکسته\] «شرو ع» ← «شروع»/);

        const checked = await s.call("tools/call", { name: "check_persian_text", arguments: { text: "این كتاب بخصوص خوب است." } });
        const issues = checked.result.structuredContent.issues;
        assert.ok(issues.some((i) => i.text === "كتاب" && i.severity === "error" && i.replacements[0] === "کتاب"));
        assert.ok(issues.some((i) => i.text === "بخصوص" && i.replacements[0] === "به‌خصوص"));
        assert.match(checked.result.content[0].text, /قرمز/);

        const fixed = await s.call("tools/call", { name: "fix_persian_text", arguments: { text: "این كتاب بخصوص خوب است." } });
        assert.equal(fixed.result.structuredContent.text, "این کتاب به‌خصوص خوب است.");
        assert.ok(fixed.result.content[0].text.startsWith("این کتاب به‌خصوص خوب است."));

        const clean = await s.call("tools/call", { name: "check_persian_text", arguments: { text: "این کتاب خوب است." } });
        assert.equal(clean.result.structuredContent.issues.length, 0);

        const bad = await s.call("tools/call", { name: "check_persian_text", arguments: {} });
        assert.equal(bad.error.code, -32602);
        const unknown = await s.call("no/such", {});
        assert.equal(unknown.error.code, -32601);
        const ping = await s.call("ping", {});
        assert.deepEqual(ping.result, {});
        s.close();
    });
}

test("MCP: a client that sends its requests and closes stdin at once still gets every answer", async () => {
    const p = spawn(process.execPath, [dist("mcp.cjs")], { stdio: ["pipe", "pipe", "inherit"] });
    let out = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c) => (out += c));
    const done = new Promise((res) => p.on("close", res));
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }) + "\n");
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "fix_persian_text", arguments: { text: "اين كتاب بخصوص خوبه." } } }) + "\n");
    p.stdin.end();
    await done;
    const answers = out.trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(answers.map((a) => a.id).sort(), [1, 2]);
    assert.equal(answers.find((a) => a.id === 2).result.structuredContent.text, "این کتاب به‌خصوص خوبه.");
});
