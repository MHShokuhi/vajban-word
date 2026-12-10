import assert from "assert";
import TextLintTester from "textlint-tester";
import punctuation from "../src/rules/punctuation";
import { classify, isDate, persianWords } from "../src/util/number-separators";
import { inv } from "./helpers";

/*
 * 1.6.17: number separators by Persian Wikipedia (ویکی‌پدیا:نشانه‌های نگارشی) and CLDR: the decimal mark «٫», the
 * thousands separator «٬», «/» for dates and fractions. (The page's view, with the two-answer cards: packages/web/test/v1617-test.ts.)
 */
new TextLintTester().run("punctuation: number separators (1.6.17)", punctuation, {
    valid: [
        "وزن بار ۳٫۵۰۰ است.", "عدد ۳٫۵ است.", "قیمت ۳۰۰٬۰۰۰ است.", "قیمت ۱٬۲۵۰٫۷۵ است.", "سال ۱۴۰۳ بود.",
        "نسخۀ ۱.۶ آمد.", "ساعت ۱۲:۳۰ بود.", "نسبت ۲/۵ است.", "در تاریخ ۳۰/۴/۸۰ تصویب شد.", "ویندوز ۸.۱ نصب است.",
        "در بندهش (۳۵.۳) آمده است.", "نقاط (۰٬۰) و (۱٬۰) را دیدیم.", "ابن منظور، ۷/۳۲۹", "۱.۱ مقدمه"
    ],
    invalid: [
        inv("قیمت ۱٫۲۵۰٫۰۰۰ است.", "قیمت ۱٬۲۵۰٬۰۰۰ است."),
        inv("قیمت ۱،۲۵۰،۰۰۰ است.", "قیمت ۱٬۲۵۰٬۰۰۰ است."),
        inv("قیمت ۳۰۰،۰۰۰ است.", "قیمت ۳۰۰٬۰۰۰ است."),
        inv("وزن ۳.۵ است.", "وزن ۳٫۵ است."),
        inv("وزن ۳٬۵ است.", "وزن ۳٫۵ است."),
        inv("قیمت ۳۰۰٫۰۰۰ است.", "قیمت ۳۰۰٬۰۰۰ است."),
        inv("قیمت ۳۰۰/۰۰۰ است.", "قیمت ۳۰۰٬۰۰۰ است."),
        inv("عدد ۰.۲۵۰ است.", "عدد ۰٫۲۵۰ است."),
        inv("قیمت ۱٫۲۵۰/۷۵ است.", "قیمت ۱٬۲۵۰٫۷۵ است."),
        inv("قیمت 1,250.75 است.", "قیمت ۱٬۲۵۰٫۷۵ است."),
        // two answers: reported, no fix of its own (the page offers both)
        inv("وزن ۳.۵۰۰ است.", "وزن ۳.۵۰۰ است."),
        // the text decides
        inv("۱٫۲۵۰٫۰۰۰ و ۳٫۵۰۰ بود", "۱٬۲۵۰٬۰۰۰ و ۳٬۵۰۰ بود", 2),
        // a date: digits (blue, no fix here) and the missing space
        inv("از تاریخ 1/8/90کلیهٔ پاسخ‌ها", "از تاریخ 1/8/90 کلیهٔ پاسخ‌ها", 2)
    ]
});

describe("1.6.17: the separator classes", () => {
    it("classify", () => {
        assert.deepStrictEqual(classify("۳.۵۰۰"), { kind: "amb", mark: ".", thousands: "۳٬۵۰۰", decimal: "۳٫۵۰۰" });
        assert.deepStrictEqual(classify("۳٫۵۰۰"), { kind: "ambDecimal", thousands: "۳٬۵۰۰" });
        assert.strictEqual(classify("1.6.15").kind, "skip");
        assert.strictEqual(classify("192.168.100.100").kind, "skip");
        assert.strictEqual(classify("۱/۸/۹۰").kind, "date");
        assert.strictEqual(classify("۲/۵").kind, "skip");
        assert.strictEqual(classify("۸۸،۸۹").kind, "comma");
    });
    it("dates and words", () => {
        assert.ok(isDate(["1402", "05", "12"]) && isDate(["1", "8", "90"]) && !isDate(["12", "45", "67"]));
        assert.strictEqual(persianWords(3500), "سه هزار و پانصد");
        assert.strictEqual(persianWords(125750), "صد و بیست و پنج هزار و هفتصد و پنجاه");
    });
});
