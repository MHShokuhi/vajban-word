import assert from "assert";
import { TextlintKernel } from "@textlint/kernel";
import { DEFAULT_SETTINGS, Msg, Lint, lintText, makeLint, oneAnswerPerSpan, contradict, applyFix, editsOf, rank, severity, wordAround, isAuto, applyCertain } from "../src/lint-setup";

/*
 * 1.6.18: speed on long tokens and long texts, and the page's post-processing without its quadratic steps (the same
 * answers). The page's own behaviour: v1618-page-test.ts.
 */
const kernel = new TextlintKernel();
const lint = (t: string) => lintText(kernel, t, DEFAULT_SETTINGS);
const pieceAround = (text: string, s: number, e: number): [number, number] => {
    let a = s;
    while (a > 0 && s - a < 700 && text[a - 1] !== "\n") a--;
    let b = e;
    while (b < text.length && b - e < 700 && text[b] !== "\n") b++;
    if (b < text.length) b++;
    return [a, b];
};

/** Error-dense text: sentences of the tests, joined into lines of ~400 letters. */
const SENTENCES = [
    "او ميرود و کتابها را ميخواند , \"خوب\" است ? و بزرگ تر از آن.",
    "با این وجود، آنچه که گفت مثمر ثمر بود و از آن استفاده بردند.",
    "این خانه توسط پدرم ساخته شد و کتابی که به من داده بودی را خواندم.",
    "گاهاً می‌آید، دوماً رفت، ناچاراً پذیرفت، تلفناً گفت، جاناً و مالاً.",
    "منهای سالهای بچگی و شباهتهای آنها. حالا کمکم کن. صندلی عقبی و دندانهای او.",
    "در راستای اهداف، او قدرت را به چالش کشید و در ارتباط با نظرات لازم به ذکر است.",
    "پسرم، «این کلید است. ساختمان—مثل کوه. این کتابه من است. خانه دار بود.",
    "قیمت ۱٫۲۵۰٫۰۰۰ است و وزن ۳.۵۰۰ و سال 1403 بود؛ اینهمه سواستفاده و بخصوص تاثیر."
];
function dense(size: number): string {
    let out = "";
    let line = 0;
    for (let i = 0; out.length < size; i++) {
        const s = SENTENCES[i % SENTENCES.length];
        out += s;
        line += s.length;
        if (line > 400) {
            out += "\n";
            line = 0;
        } else out += " ";
    }
    return out.slice(0, size);
}

/** contradict as it was before 1.6.18 (two copies of the whole text, every pair). */
function contradictOld(text: string, a: Msg, b: Msg): boolean {
    if (!a.fix || !b.fix) return false;
    if (a.ruleId === b.ruleId && a.range[0] === b.range[0] && a.range[1] === b.range[1]) return false;
    if (applyFix(text, a.fix) === applyFix(text, b.fix)) return false;
    const ea = editsOf(text, a.fix.range, a.fix.text);
    const eb = editsOf(text, b.fix.range, b.fix.text);
    const span = (e: { pos: number; removed: string }): [number, number] => [e.pos, e.pos + e.removed.length];
    return ea.some((x) =>
        eb.some((y) => {
            const [s1, e1] = span(x);
            const [s2, e2] = span(y);
            if (x.removed === y.removed && x.inserted === y.inserted && s1 === s2) return false;
            if (s1 === e1 && s2 === e2) return s1 === s2 && !(/^[()[\]{}«»]+$/.test(x.inserted) && /^[()[\]{}«»]+$/.test(y.inserted));
            if (s1 === e1) return s2 <= s1 && s1 < e2;
            if (s2 === e2) return s1 <= s2 && s2 < e1;
            return s1 < e2 && s2 < e1;
        })
    );
}
/** oneAnswerPerSpan as it was before 1.6.18: every pair, two copies of the whole text each. */
async function oneAnswerPerSpanOld(lint: Lint, text: string, msgs: Msg[], piece: (s: number, e: number) => [number, number]) {
    const byPrecedence = (a: Msg, b: Msg) => rank(a) - rank(b) || severity(a) - severity(b);
    const old = (a: Msg, b: Msg) => contradictOld(text, a, b);
    const within = (a: Msg, b: Msg) => {
        const key = (e: { pos: number; removed: string; inserted: string }) => `${e.pos}|${e.removed}|${e.inserted}`;
        const eb = new Set(editsOf(text, b.fix!.range, b.fix!.text).map(key));
        return editsOf(text, a.fix!.range, a.fix!.text).every((e) => eb.has(key(e)));
    };
    const fixed = msgs.filter((m) => m.fix).sort(byPrecedence);
    const drop = new Set<Msg>();
    const groupOf = new Map<Msg, string>();
    for (let i = 0; i < fixed.length; i++) {
        const hi = fixed[i];
        if (drop.has(hi)) continue;
        for (let j = i + 1; j < fixed.length; j++) {
            const lo = fixed[j];
            if (drop.has(lo) || !old(hi, lo)) continue;
            if (within(lo, hi)) {
                drop.add(lo);
                continue;
            }
            if (within(hi, lo) && rank(lo) <= rank(hi)) {
                drop.add(hi);
                break;
            }
            const [ps, pe] = piece(Math.min(hi.fix!.range[0], lo.fix!.range[0]), Math.max(hi.fix!.range[1], lo.fix!.range[1]));
            const local = { range: [hi.fix!.range[0] - ps, hi.fix!.range[1] - ps] as [number, number], text: hi.fix!.text };
            const after = applyFix(text.slice(ps, pe), local);
            const [ws, we] = wordAround(after, local.range[0], local.range[0] + local.text.length);
            const still = (await lint(after)).some((d) => {
                if (d.ruleId !== lo.ruleId) return false;
                const [ds, de] = d.fix ? [Math.min(d.range[0], d.fix.range[0]), Math.max(d.range[1], d.fix.range[1])] : d.range;
                return ds < we && de > ws;
            });
            if (!still || rank(lo) > rank(hi)) {
                drop.add(lo);
                continue;
            }
            const g = groupOf.get(hi) ?? `${hi.ruleId}@${hi.range[0]}`;
            groupOf.set(hi, g);
            groupOf.set(lo, g);
        }
    }
    const mark = (m: Msg): Msg => (/^⁤?⁣/.test(m.message) ? m : { ...m, message: "⁣" + m.message.replace(/^⁤/, "") });
    return msgs.filter((m) => !drop.has(m)).map((m) => (groupOf.has(m) ? { ...mark(m), group: groupOf.get(m) } : m));
}

describe("1.6.18: speed", function () {
    this.timeout(120000);

    it("a 20,000-letter line of one token is linted in under 3 s (spelling, spoken forms, punctuation were quadratic)", async () => {
        await lint("سلام");
        // (not the tokens that make 10,000 reports and more: textlint itself compares those two by two)
        for (const unit of ["و", "ب", "ء", "کتاب", "می", "«ب", "\"ب", "ب.", "ی‌", "سلام‌", "a", "ه", "ها"]) {
            const t = unit.repeat(Math.ceil(20000 / unit.length)).slice(0, 20000);
            const start = Date.now();
            await lint(t);
            const ms = Date.now() - start;
            assert.ok(ms < 3000, `${JSON.stringify(unit)}: ${ms} ms`);
        }
    });

    it("30,000 letters of error-dense text: lint and one answer per span in under 3 s (3.6 s for oneAnswerPerSpan alone before)", async () => {
        const text = dense(30000);
        const start = Date.now();
        const msgs = await lint(text);
        await oneAnswerPerSpan(makeLint(kernel, DEFAULT_SETTINGS), text, msgs, (s, e) => pieceAround(text, s, e));
        const ms = Date.now() - start;
        assert.ok(msgs.length > 500, String(msgs.length));
        assert.ok(ms < 3000, `${ms} ms`);
    });
});

describe("1.6.18: the same answers", function () {
    this.timeout(120000);

    it("oneAnswerPerSpan compares only fixes that touch, with the same result as every pair", async () => {
        const L = makeLint(kernel, DEFAULT_SETTINGS);
        for (const text of [dense(3000), ...SENTENCES, "اینهمه کتابهای خوبی بود", "علی‌ایحال رفت و در ضمن گفت", "او ميرود و ميرود"]) {
            const msgs = await lint(text);
            const now = await oneAnswerPerSpan(L, text, msgs, (s, e) => pieceAround(text, s, e));
            const before = await oneAnswerPerSpanOld(L, text, msgs, (s, e) => pieceAround(text, s, e));
            assert.deepStrictEqual(now, before, text.slice(0, 60));
        }
    });

    it("contradict: fixes apart never contradict; the same result is found from the stretch they change", () => {
        const text = "ابپتث جچحخد ذرزژس شصضطظ";
        const fixes: Msg[] = [];
        for (let a = 0; a <= text.length; a += 3) for (const len of [0, 1, 4]) for (const t of ["", "ب", "خ د", "ذر"]) if (a + len <= text.length) fixes.push({ ruleId: "r" + t, message: "x", range: [a, a + len], fix: { range: [a, a + len], text: t } });
        for (const x of fixes) {
            for (const y of fixes) {
                assert.strictEqual(contradict(text, x, y), contradictOld(text, x, y), JSON.stringify([x.fix, y.fix]));
                if (x.fix!.range[1] < y.fix!.range[0]) assert.strictEqual(contradict(text, x, y), false);
            }
        }
    });

    it("M5: «—)» converges under the typing fixes (it flipped between «— )» and «—)»)", async () => {
        let cur = "—) سلام بر شما";
        for (let i = 0; i < 3; i++) {
            const msgs = await lint(cur);
            cur = applyCertain(cur, msgs.filter((m) => isAuto(m, cur)));
        }
        assert.strictEqual(cur, "—) سلام بر شما");
    });
});
