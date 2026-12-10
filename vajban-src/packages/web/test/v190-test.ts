import assert from "assert";
import { TextlintKernel } from "@textlint/kernel";
import { DEFAULT_SETTINGS, lintText, isAuto, severity, applyCertain } from "../src/lint-setup";
import { pingPong } from "./ping-pong";

/*
 * 1.9.0 on the page: a space beside a guillemet (red), «که» glued to the word before (red after a verb or a noun,
 * yellow otherwise), an auxiliary after a participle (red, made silently), two words joined by a ZWNJ (yellow).
 */
const kernel = new TextlintKernel();
const lint = (t: string) => lintText(kernel, t, DEFAULT_SETTINGS);
const NEW = /^[⁢-⁤]*(?:پس از گیومۀ بسته یک فاصله|پیش از گیومۀ باز یک فاصله|«که» با فاصلۀ کامل|فعل کمکی «|دو کلمۀ جدا)/;
async function cards(t: string) {
    return (await lint(t)).filter((m) => NEW.test(m.message)).map((m) => ({ w: t.slice(m.range[0], m.range[1]), sev: "RYB"[severity(m)], auto: isAuto(m, t) }));
}

describe("1.9.0 cards", () => {
    it("are red, yellow and silent as measured", async () => {
        assert.deepStrictEqual(await cards("«خیر»گفت"), [{ w: "»", sev: "R", auto: false }]);
        assert.deepStrictEqual(await cards("او بودکه رفت"), [{ w: "بودکه", sev: "R", auto: false }]);
        assert.deepStrictEqual(await cards("امروزکه رفتم"), [{ w: "امروزکه", sev: "Y", auto: false }]);
        assert.deepStrictEqual(await cards("او رفته‌بود."), [{ w: "رفته‌بود", sev: "R", auto: true }]);
        assert.deepStrictEqual(await cards("من‌هم آمدم."), [{ w: "من‌هم", sev: "Y", auto: false }]);
        assert.strictEqual(applyCertain("او رفته‌بود و داشته‌باشی.", await lint("او رفته‌بود و داشته‌باشی.")), "او رفته بود و داشته باشی.");
    });
    it("leave alone what the book and the older checks own", async () => {
        for (const t of [
            "او«خیر گفت", "»سلام« گفت", "به عبارت بهتر،»اوانجلیکال «هستند", "«خیر »گفت", "کتاب «رسا»ی او و «خانه»اش",
            "اینکه آنکه همین‌که همان‌که چنان‌که بلکه درحالی‌که کوچکه تیکه یکه زیراکه",
            "رفته‌ام رفته‌اند نوشته‌شده پیش‌از پس‌از آمده‌است صحبت‌کرد کتاب‌ها"
        ]) assert.deepStrictEqual(await cards(t), [], t);
    });
    it("do not ping-pong", async () => {
        const texts = [
            "«خیر»گفت و همین‌که«خیر» گفت، ولی«خیر» و به«خیر» و و«شر» و «خیر»را.",
            "می‌بینم‌که بدهم‌که نیست‌که داشت‌که می‌کردکه بودکه آبی‌که خورشی‌که می‌زدی‌که نداشتی‌که.",
            "رفته‌بود، داشته‌باشی، رفته‌باشد، گفته‌بودند، آمده‌است.",
            "من‌هم وقت‌آن می‌گویم‌آدم برویم‌ولی داری‌کمی شنیدن‌کی‌بود خیال‌کن صرفه‌جویی‌کنیم کتاب‌را.",
            'او "خیر"گفت و بودکه«خیر» گفت.'
        ];
        const problems: string[] = [];
        for (const t of texts) problems.push(...(await pingPong(t, DEFAULT_SETTINGS)));
        assert.deepStrictEqual(problems, []);
    });
});
