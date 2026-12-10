// Parity: the package gives what the site gives. Each text of the corpus (test/corpus.mjs, 1,711 texts) goes through the
// site's own page (app.ts in jsdom, test/site-page.mjs) and through the built package (dist/), and must come out the same:
// - check(): the same cards (the page's `messages` and `extras`, the pipeline's output), and each issue the same as its card
//   (the span, the replacements and their number, the message, the source, the colour);
// - fix(): the text after a paste and «درست‌کن» (level "certain"), and after a paste alone (level "auto");
// - the settings: a part of the corpus again with each other setting of the site.
//
//   npm test                    every tenth text (test/parity.test.mjs, about a minute)
//   npm run test:parity         every text (test/parity-full.mjs, about seven minutes; the publish workflow runs it)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { openSite } from "./site-page.mjs";
import { corpus } from "./corpus.mjs";

const require = createRequire(import.meta.url);
const vajban = require("../dist/index.cjs");
const engine = require("../dist/engine.cjs");

const DEFAULTS = { register: "auto", pluralMode: "recommended", colloquialText: false };
const baseRule = (id) => id.replace(/:certain$/, "");
const colour = (cls) => (/issue-style/.test(cls) ? "suggestion" : /issue-judge/.test(cls) ? "warning" : "error");
const buttons = (html) => (html.match(/data-alt="/g) ?? []).length || (/data-apply="/.test(html) ? 1 : 0);

/** The differences between the page's cards and the package's issues for `text` ([] when they agree). */
async function compareCheck(site, text, options, settings) {
    const page = await site.cards(text);
    const raw = await engine.checkCards(text, settings);
    const issues = await vajban.check(text, options);
    const diffs = [];
    if (JSON.stringify(raw.messages) !== JSON.stringify(page.messages) || JSON.stringify(raw.extras) !== JSON.stringify(page.extras)) diffs.push("cards");
    if (issues.length !== page.reports.length) return [...diffs, `${issues.length} issues, ${page.reports.length} cards`];
    issues.forEach((is, i) => {
        const r = page.reports[i];
        const want = {
            text: r.original,
            first: r.suggestion,
            n: buttons(page.cards[i].html),
            message: r.message,
            source: r.source,
            severity: colour(page.cards[i].cls),
            rule: baseRule(r.rule.split(", ")[0])
        };
        const got = { text: is.text, first: is.replacements[0] ?? "", n: is.replacements.length, message: is.message, source: is.source, severity: is.severity, rule: is.rule };
        if (JSON.stringify(got) !== JSON.stringify(want)) diffs.push(`issue ${i}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
        if (text.slice(is.start, is.end) !== is.text) diffs.push(`issue ${i}: span`);
    });
    return diffs;
}

/** The parity tests over every `every`-th text of the corpus. */
export function runParity(every) {
    const texts = corpus().filter((_, i) => i % every === 0);
    const tally = new Map();
    function count(kind, ok) {
        const t = tally.get(kind) ?? { texts: 0, same: 0, issues: 0 };
        t.texts++;
        if (ok) t.same++;
        tally.set(kind, t);
    }

    test(`check(): the site's cards (${texts.length} texts)`, { timeout: 30 * 60e3 }, async () => {
        const site = await openSite({ autoFix: false });
        await vajban.ready();
        const bad = [];
        let issues = 0;
        for (const { kind, text } of texts) {
            const d = await compareCheck(site, text, {}, DEFAULTS);
            count(`check · ${kind}`, d.length === 0);
            issues += site.v.reports.length;
            if (d.length) bad.push({ text, d });
        }
        site.close();
        console.log(`check(): ${texts.length - bad.length} of ${texts.length} texts the same, ${issues} cards`);
        assert.deepEqual(bad.slice(0, 5), []);
    });

    test(`fix(): «درست‌کن» after a paste, and the paste alone (${texts.length} texts)`, { timeout: 30 * 60e3 }, async () => {
        const site = await openSite({ autoFix: true });
        const bad = [];
        let changed = 0;
        for (const { kind, text } of texts) {
            const pageAuto = await site.fix(text, false);
            const pageAll = await site.fix(text, true);
            const auto = (await vajban.fix(text, { level: "auto" })).text;
            const all = (await vajban.fix(text)).text;
            // the page's own autoFix, word for word (src/page.ts), agrees with the loop fix() runs
            const pageAutoFix = await engine.pageAutoFix(text, DEFAULTS);
            const ok = auto === pageAuto && all === pageAll && pageAutoFix === pageAuto;
            count(`fix · ${kind}`, ok);
            if (all !== text) changed++;
            if (!ok) bad.push({ text, auto: auto === pageAuto, all: all === pageAll, pageAutoFix: pageAutoFix === pageAuto });
        }
        site.close();
        console.log(`fix(): ${texts.length - bad.length} of ${texts.length} texts the same (${changed} changed by «درست‌کن»)`);
        assert.deepEqual(bad.slice(0, 5), []);
    });

    const VARIANTS = [
        { name: "plural: apart", options: { plural: "apart" }, settings: { pluralMode: "apart" }, storage: { "vajban:plural-mode": "apart" } },
        { name: "plural: required-only", options: { plural: "required-only" }, settings: { pluralMode: "required-only" }, storage: { "vajban:plural-mode": "required-only" } },
        { name: "colloquial", options: { colloquial: true }, settings: { colloquialText: true }, colloquial: true },
        {
            name: "editing: false",
            options: { editing: false },
            settings: { styleOn: () => false },
            storage: { "vajban:style-off": JSON.stringify(["redundant-verbs", "arabic-plurals", "prepositions", "calques", "redundancy", "repeated-words", "long-sentences", "ra-placement", "comma-before-va", "word-choice", "phrases"]) }
        },
        {
            name: "editing: phrases and long-sentences off",
            options: { editing: { phrases: false, "long-sentences": false } },
            settings: { styleOn: (id) => id !== "phrases" && id !== "long-sentences" },
            storage: { "vajban:style-off": JSON.stringify(["long-sentences", "phrases"]) }
        }
    ];
    for (const v of VARIANTS) {
        const some = texts.filter((_, i) => i % 4 === 0);
        test(`check() and fix() with ${v.name} (${some.length} texts)`, { timeout: 30 * 60e3 }, async () => {
            const cardsPage = await openSite({ autoFix: false, storage: v.storage, colloquial: v.colloquial });
            const fixPage = await openSite({ autoFix: true, storage: v.storage, colloquial: v.colloquial });
            const bad = [];
            let differs = 0;
            for (const { text } of some) {
                const d = await compareCheck(cardsPage, text, v.options, { ...DEFAULTS, ...v.settings });
                if (JSON.stringify(await vajban.check(text, v.options)) !== JSON.stringify(await vajban.check(text))) differs++;
                const fixed = (await vajban.fix(text, v.options)).text === (await fixPage.fix(text, true));
                count(`settings · ${v.name}`, !d.length && fixed);
                if (d.length || !fixed) bad.push({ text, d, fixed });
            }
            cardsPage.close();
            fixPage.close();
            assert.deepEqual(bad.slice(0, 5), []);
            // the setting took effect somewhere (on the page as in the package)
            assert.ok(differs > 0, `${v.name} changed nothing in ${some.length} texts`);
        });
    }

    test.after(() => {
        console.log("\nparity (texts the same / texts):");
        for (const [k, t] of tally) console.log(`  ${k.padEnd(52)} ${t.same} / ${t.texts}`);
    });
}
