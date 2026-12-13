import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import ezafeHe from "../src/rules/ezafe-he";
import lexicon from "../src/rules/lexicon";
import normalizeCharacters from "../src/rules/normalize-characters";
import typingShortcuts from "../src/rules/typing-shortcuts";
import spacedCompounds from "../src/rules/spaced-compounds";
import { z } from "./helpers";

/*
 * 1.24.0: the classes behind the misses and the wrong cards of the second long-text test (ten more collected texts,
 * 1.23.0): a spoken text that drops its spaces around a word of a closed class («چرامن»، «بیشترازاین»، «ازخودتون»)،
 * the numbered noun before «شماره» or a number word («تبصره یک ماده ۱۸۶»)، joined «ب» + noun that the spoken bank
 * let off («بخدا»، «بنظرم»)، a word stretched in several places («بخـشنـامـه»)، «ی» after a Latin word, and a part of
 * the body after a preposition («پشت سر زنش»).
 */
const tester = new TextLintTester();
const asked = (text: string, count = 1) => ({ text: z(text), errors: Array.from({ length: count }, () => ({})) });
const kept = (text: string, count = 1) => ({ text: z(text), output: z(text), errors: Array.from({ length: count }, () => ({})) });
const fixed = (text: string, output: string) => ({ text: z(text), output: z(output), errors: [{}] });

tester.run("spelling: words run together around a closed-class word (1.24.0)", spelling, {
    valid: [
        // a name of Wikipedia is no run of short words
        "باربادو جزیره‌ای است.",
        "ملیتوی ساردیس نویسنده بود.",
        // a word with its spoken ending
        "اونورتر وایسا دیگه.",
        "برنامتو بگو ببینم چی شد.",
        "بوشهریا خیلی خاصن به خدا.",
        "اینجوریه دیگه چیکار کنم."
    ],
    invalid: [
        kept("چرامن باید برم اونجا؟"),
        kept("ازخودتون بپرسید که چی شده."),
        kept("دیروزبه خونه رفتم."),
        kept("بیشترازاین چیزی نگفت."),
        kept("امروزمن خیلی خسته‌ام."),
        kept("رفتم بادوستم حرف زدم."),
        asked("بخاطرش رفتم.")
    ]
});

tester.run("lexicon: joined «ب» + noun is no spoken form (1.24.0)", lexicon, {
    valid: ["به خدا راست گفت."],
    invalid: [fixed("بخدا راست گفت.", "به خدا راست گفت."), fixed("بنظرم خوب است.", "به نظرم خوب است.")]
});

tester.run("ezafe-he: a numbered noun before «شماره» or a number word (1.24.0)", ezafeHe, {
    valid: ["این جلسه یک ساعت طول کشید.", "خانه شماره ندارد."],
    invalid: [kept("طبق تبصره یک ماده ۱۸۶ قانون عمل شد.", 2), kept("بخشنامه شماره ۳۷۷۴ ابلاغ شد.", 2), kept("تبصره یک آن اجرا شد.")]
});

tester.run("normalize-characters: a word stretched in several places (1.24.0)", normalizeCharacters, {
    valid: [],
    invalid: [
        { text: "بخـشنـامـه ابلاغ شد.", output: "بخشنامه ابلاغ شد.", errors: [{}, {}, {}] },
        { text: z("دوره‌ای تـاریـخی بود."), output: z("دوره‌ای تاریخی بود."), errors: [{}, {}] }
    ]
});

tester.run("typing-shortcuts: «ی» after a Latin word is the ezafe (1.24.0)", typingShortcuts, {
    valid: ["JDK ی جاوا نصب شد."],
    invalid: [asked("کتاب ی خوب خریدم.")]
});

tester.run("spaced-compounds: a part of the body after a preposition (1.24.0)", spacedCompounds, {
    valid: ["پشت سر زنش ایستاد."],
    invalid: [asked("از دوست پسرش گفت."), asked("این کار را اهل سنت انجام می‌دهند."), asked("سیم کارت خریدم.")]
});
