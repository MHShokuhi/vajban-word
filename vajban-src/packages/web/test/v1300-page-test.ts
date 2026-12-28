import assert from "node:assert";
import { openPage, Page, Msg } from "./page-harness";

/* 1.30.0: the network for «کتابه من» is fetched after the lexicon; the page checks again when it comes, and lives without it. */
const HEKASRE = "اگر «ه» کسرۀ اضافه است";
const cards = (page: Page) => (page.v.messages as Msg[]).filter((m) => m.message.includes(HEKASRE));
async function until(ok: () => boolean) {
    for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
}

describe("the page and the network for «ه» of the ezafe (1.30.0)", () => {
    it("gives the card once the network has come, and does not change the text", async () => {
        const page = await openPage({ draft: "کتابه من کجاست؟", lexicon: true, kasra: true });
        await until(() => cards(page).length > 0);
        await page.idle();
        assert.strictEqual(cards(page).length, 1);
        assert.strictEqual(page.$("text").textContent, "کتابه من کجاست؟");
        assert.deepStrictEqual(page.errors, []);
        page.close();
    });
    it("waits for a check under way, whose automatic fixes are made", async () => {
        let release: () => void = () => undefined;
        const page = await openPage({ lexicon: true, kasra: new Promise<void>((r) => (release = r)) });
        page.type("او رفت. به نظره من كار خوبی بود. ", " ");
        const first = page.v.check();
        release();
        assert.strictEqual(await first, true);
        await until(() => cards(page).length > 0);
        await page.idle();
        assert.strictEqual(cards(page).length, 1);
        assert.ok(!page.$("text").textContent.includes("ك"));
        page.close();
    });
    it("goes on without it", async () => {
        const page = await openPage({ draft: "کتابه من کجاست؟ نیتجه را دید.", lexicon: true });
        await page.idle(300);
        assert.strictEqual(cards(page).length, 0);
        assert.ok((page.v.messages as Msg[]).some((m) => m.message.includes("نیتجه")));
        assert.deepStrictEqual(page.errors, []);
        page.close();
    });
});
