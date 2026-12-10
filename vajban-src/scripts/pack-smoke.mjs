// The packages as npm users get them: each is built and packed with `npm pack`, the tarball is installed into an empty
// project, and it is used from there.
// - presets (1.6.18): the three textlint presets, installed with textlint; each is required and lints one sentence. Before
//   1.6.18 shekaste and virayesh imported farhangestan's sources by a relative path and failed here with MODULE_NOT_FOUND.
// - vajban (1.6.19): the package `vajban`, installed alone (it has no dependencies); required (CJS), imported (ESM), its
//   command run through node_modules/.bin, and its types checked by tsc against a small consumer (node16 and bundler).
//
//   node scripts/pack-smoke.mjs            both (the presets need the npm registry for textlint itself)
//   node scripts/pack-smoke.mjs vajban     only vajban (no network)
//   node scripts/pack-smoke.mjs presets    only the presets
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const which = process.argv[2] ?? "all";
const run = (cmd, args, cwd, input) => execFileSync(cmd, args, { cwd, input, encoding: "utf8", stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"] });
// (a prepack script may print before npm's JSON)
const npmJson = (out) => JSON.parse(out.slice(out.search(/^\[/m)));
const pack = (dir, dest) => join(dest, npmJson(run("npm", ["pack", "--json", "--pack-destination", dest], dir))[0].filename);
const project = (tmp, name) => {
    const proj = join(tmp, name);
    mkdirSync(proj, { recursive: true });
    writeFileSync(join(proj, "package.json"), JSON.stringify({ name: `${name}-smoke`, private: true }));
    return proj;
};

function presets(tmp) {
    const names = ["farhangestan", "shekaste", "virayesh"].map((p) => `textlint-rule-preset-${p}`);
    const tarballs = names.map((p) => {
        const dir = join(root, "packages", p);
        run("npm", ["run", "build"], dir);
        return pack(dir, tmp);
    });
    const proj = project(tmp, "presets");
    run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", ...tarballs, "textlint@16", "@textlint/kernel@16", "@textlint/textlint-plugin-text@16"], proj);
    const check = `
        const { TextlintKernel } = require("@textlint/kernel");
        const text = require("@textlint/textlint-plugin-text");
        const sentence = "او ميرود و کتاب ها را مي خواند. با این وجود او گفت که خیلی خسته ام.";
        (async () => {
            for (const name of ${JSON.stringify(names)}) {
                const preset = require(name);
                const rules = Object.entries((preset.default ?? preset).rules).map(([ruleId, rule]) => ({ ruleId, rule: rule.default ?? rule, options: true }));
                const r = await new TextlintKernel().lintText(sentence, { ext: ".txt", plugins: [{ pluginId: "text", plugin: text.default ?? text }], rules });
                console.log(name + ": " + rules.length + " rules, " + r.messages.length + " messages");
                if (!r.messages.length && name.endsWith("farhangestan")) throw new Error(name + " found nothing in " + sentence);
            }
        })().catch((e) => { console.error(e); process.exit(1); });`;
    process.stdout.write(run("node", ["-e", check], proj));
}

function vajban(tmp) {
    // `npm pack` runs the package's prepack (its build)
    const tarball = pack(join(root, "packages", "vajban"), tmp);
    const proj = project(tmp, "vajban");
    run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error", "--offline", tarball], proj);
    const sentence = "او ميرود و کتاب ها را مي خواند.";
    const fixed = "او می‌رود و کتاب‌ها را می‌خواند.";
    // CommonJS
    const cjs = run("node", ["-e", `
        const { check, fix, ocr, version } = require("vajban");
        (async () => {
            const issues = await check(${JSON.stringify(sentence)});
            if (issues.length !== 3 || issues[0].severity !== "error") throw new Error("check: " + JSON.stringify(issues));
            const { text } = await fix(${JSON.stringify(sentence)});
            if (text !== ${JSON.stringify(fixed)}) throw new Error("fix: " + text);
            const ocrd = await ocr("من شرو ع کردم");
            if (ocrd.length !== 1 || ocrd[0].kind !== "broken") throw new Error("ocr: " + JSON.stringify(ocrd));
            console.log("require: vajban " + version + ", " + issues.length + " issues, fixed");
        })().catch((e) => { console.error(e); process.exit(1); });`], proj);
    process.stdout.write(cjs);
    // ESM
    writeFileSync(join(proj, "esm.mjs"), `
        import { check, fix, ocr, version } from "vajban";
        import * as all from "vajban";
        const issues = await check(${JSON.stringify(sentence)});
        if (issues.length !== 3) throw new Error("check: " + JSON.stringify(issues));
        if ((await fix(${JSON.stringify(sentence)})).text !== ${JSON.stringify(fixed)}) throw new Error("fix");
        if (Object.keys(all).sort().join() !== "check,editingRules,fix,ocr,ocrFix,ready,version") throw new Error("exports: " + Object.keys(all));
        if ((await ocr("من شرو ع کردم"))[0]?.suggestions[0] !== "شروع") throw new Error("ocr");
        console.log("import: vajban " + version + ", " + issues.length + " issues, fixed");`);
    process.stdout.write(run("node", ["esm.mjs"], proj));
    // the command, through the bin link
    const bin = join(proj, "node_modules", ".bin", "vajban");
    const version = run(bin, ["--version"], proj).trim();
    let status = 0;
    try {
        run(bin, [], proj, sentence);
    } catch (e) {
        status = e.status;
    }
    if (status !== 1) throw new Error(`vajban on a text with errors: exit ${status}, not 1`);
    if (run(bin, ["--fix"], proj, sentence) !== fixed) throw new Error("vajban --fix");
    console.log(`bin: vajban ${version}, exit 1 on errors, --fix ok`);
    // the types, as a TypeScript user resolves them: node16 (.cts → require types, .mts → import types) and bundler
    const consumer = (imp) => `${imp}
const options: CheckOptions = { plural: "apart", colloquial: false, editing: { phrases: false }, register: "auto" };
async function main(): Promise<void> {
    const issues: Issue[] = await check("متن", options);
    const first: Severity | undefined = issues[0]?.severity;
    const r: FixResult = await fix("متن", { level: "certain", digits: true });
    const n: number = r.applied.length + issues.length;
    const v: string = version;
    const rules: readonly EditingRule[] = editingRules;
    await ready();
    // @ts-expect-error: not a plural mode
    await check("متن", { plural: "never" });
    // @ts-expect-error: level is fix()'s
    await check("متن", { level: "auto" });
    const suspects: OcrSuspect[] = await ocr("متن");
    const kind: OcrKind | undefined = suspects[0]?.kind;
    const fixedOcr: OcrFixResult = await ocrFix("متن", { kinds: ["joined"], loose: false, spelling: false });
    const spelt: Issue[] = fixedOcr.spelling;
    void fixedOcr, spelt;
    void first, n, v, rules, kind;
}
void main;
`;
    const names = "check, fix, ready, version, editingRules, type Issue, type CheckOptions, type FixResult, type Severity, type EditingRule, ocr, ocrFix, type OcrSuspect, type OcrKind, type OcrFixResult";
    writeFileSync(join(proj, "consumer.cts"), consumer(`import { ${names} } from "vajban";`));
    writeFileSync(join(proj, "consumer.mts"), consumer(`import { ${names} } from "vajban";`));
    writeFileSync(join(proj, "consumer.ts"), consumer(`import { ${names} } from "vajban";`));
    const tsc = join(root, "node_modules", ".bin", "tsc");
    const strict = ["--strict", "--noEmit", "--skipLibCheck", "false", "--types", "node", "--typeRoots", join(root, "node_modules", "@types")];
    run(tsc, [...strict, "--module", "node16", "--moduleResolution", "node16", "consumer.cts", "consumer.mts"], proj);
    run(tsc, [...strict, "--module", "esnext", "--moduleResolution", "bundler", "consumer.ts"], proj);
    console.log("types: tsc --module node16 (require and import) and --moduleResolution bundler: ok");
    const files = npmJson(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], join(root, "packages", "vajban")))[0];
    console.log(`vajban tarball: ${files.entryCount} files, ${(files.size / 1e6).toFixed(2)} MB packed, ${(files.unpackedSize / 1e6).toFixed(2)} MB unpacked`);
}

const tmp = mkdtempSync(join(tmpdir(), "vajban-pack-"));
try {
    if (which === "all" || which === "presets") presets(tmp);
    if (which === "all" || which === "vajban") vajban(tmp);
    console.log("pack smoke test: ok");
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
