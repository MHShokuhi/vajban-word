import TextLintTester from "textlint-tester";
import spelling from "../src/rules/spelling";
import gozar from "../src/rules/gozar";
import { inv } from "./helpers";

/*
 * 1.18.0 (the owner's sentence «چمدونم ولا نمی تونی بروی خب نرو خیلی ازت سپاشگذارم هممی شن»):
 * - «سپاسگذارم»: the gozar rule takes the endings of «بودن» too (it took «ی، ان، ها» only);
 * - «سپاشگذارم»: one more letter of the same shape or sound wrong in a word of the gozar list: red, the list's form;
 * - «هممی»: a prefix or an ending and two letters is no word the lists missed (yellow, in no list);
 * - «ولا» for «والله»: «والا», yellow; not in Arabic nor «اهل ولا».
 */
const SRC = " (غلط‌یاب (واژه‌نامۀ ساخته‌شده از ویکی‌پدیای فارسی؛ در دستور خط نیامده))";
const card = (text: string, n = 1) => ({ text, output: text, errors: Array.from({ length: n }, () => ({})) });
new TextLintTester().run("gozar: endings of «بودن» (1.18.0)", gozar, {
    valid: ["از شما سپاسگزارم.", "جلسه برگزار شد و گزارش دادند."],
    invalid: [
        inv("خیلی ازت سپاسگذارم.", "خیلی ازت سپاسگزارم."),
        inv("از شما سپاسگذاریم.", "از شما سپاسگزاریم."),
        inv("خدمتگذارند.", "خدمتگزارند.")
    ]
});
new TextLintTester().run("spelling: the owner's sentence (1.18.0)", spelling, {
    valid: ["ای که دل اهل ولا تا صف محشر", "لا حول ولا قوة الا بالله", "همسر و همدم و همتا آمدند.", "سرم درد می‌کند."],
    invalid: [
        { text: "خیلی ازت سپاشگذارم.", output: "خیلی ازت سپاشگذارم.", errors: [{ message: `«سپاشگذارم» در فارسی واژه نیست؛ درستش «سپاسگزارم» است${SRC}` }] },
        { text: "از شما سپاشگزارم.", output: "از شما سپاشگزارم.", errors: [{ message: `«سپاشگزارم» در فارسی واژه نیست؛ درستش «سپاسگزارم» است${SRC}` }] },
        { text: "این هممی است.", output: "این هممی است.", errors: [{ message: `«هممی» در هیچ واژه‌نامه‌ای نیست؛ اگر نام یا واژۀ بیگانه نیست، احتمالاً غلط است.${SRC}` }] },
        card("این همخر است."),
        { text: "چمدونم ولا نمی‌دونم.", output: "چمدونم ولا نمی‌دونم.", errors: [{ message: `«ولا» در گفتار به معنای «والله» درست «والا» است${SRC}` }] }
    ]
});
