// Texts for the parity test, all from the repository (never the benchmark):
// - Wikipedia paragraphs and blog/forum paragraphs (the preset's ezafe and «را» model fixtures: 352 + 379);
// - the same Wikipedia paragraphs with typing errors put in (half-spaces as spaces or dropped, Arabic «ي/ك», Latin «,»);
// - every Persian string of the site's own tests (packages/web/test: the hard cases of every release).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixture = (f) => JSON.parse(readFileSync(join(PKG, "textlint-rule-preset-farhangestan", "test", "fixtures", f), "utf8")).map((x) => x[0]);

/** Typing errors, the same every time: every other half-space a space, every third dropped, some «ی/ک» Arabic, «،» Latin. */
export function noisy(t, seed = 0) {
    let k = seed;
    return t.replace(/[‌یک،]/g, (c) => {
        k++;
        if (c === "‌") return k % 3 === 0 ? "" : k % 2 === 0 ? " " : c;
        if (c === "ی") return k % 7 === 0 ? "ي" : c;
        if (c === "ک") return k % 9 === 0 ? "ك" : c;
        return k % 3 === 0 ? "," : c;
    });
}

function siteTestStrings() {
    const dir = join(PKG, "web", "test");
    const out = new Set();
    for (const f of readdirSync(dir).sort()) {
        for (const m of readFileSync(join(dir, f), "utf8").matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
            let t;
            try {
                t = JSON.parse(`"${m[1]}"`);
            } catch {
                continue;
            }
            if (/[؀-ۿ]/.test(t) && t.length >= 12) out.add(t);
        }
    }
    return [...out];
}

/** The texts, each with its kind. */
export function corpus() {
    const wiki = fixture("ezafe-parity.json");
    const blog = fixture("ra-parity.json");
    return [
        ...wiki.map((text) => ({ kind: "wikipedia", text })),
        ...blog.map((text) => ({ kind: "blog", text })),
        ...wiki.map((text, i) => ({ kind: "wikipedia+typos", text: noisy(text, i) })),
        ...siteTestStrings().map((text) => ({ kind: "site tests", text }))
    ];
}
