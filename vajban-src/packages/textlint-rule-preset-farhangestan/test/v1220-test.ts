import TextLintTester from "textlint-tester";
import spacedCompounds from "../src/rules/spaced-compounds";
import { z } from "./helpers";

/*
 * 1.22.0: what a third round against another checker showed missing, closed by class: a spoken compound whose
 * written form is in the farhang («قهوه خونه»)، the farhang's «با/به» adverbs («با وجود»، «به احتمال»)، number + «برابر».
 */
const tester = new TextLintTester();
/** A yellow card: reported, no fix without the option `suggestions`. */
const asked = (text: string) => ({ text: z(text), output: z(text), errors: [{}] });

tester.run("spaced-compounds: spoken compounds, «با/به» adverbs, number + «برابر» (1.22.0)", spacedCompounds, {
    valid: [
        // «به/با» as a preposition after a word that takes it
        "با توجه به احتمال خطر رفت.",
        "نسبت به سرعت نور کم است.",
        // «به» + the noun of a compound verb
        "آن روز را به خاطر آورد.",
        "آثاری به جای گذاشتند.",
        "این را به خاطر بسپارید.",
        // «برابر» is «equal»
        "این دو برابر هم هستند.",
        // «با/به» + a noun of an ezafe chain, a plural or a preposition of its own (review of 1.22.0)
        "با تجربه‌های اخیر زمین‌لرزه‌ها آمد.",
        "هنر هند با هنر و ادبیات پارسی ادغام شد.",
        "واژگان با معنی و شاهد آمد.",
        "با سابقه‌ی شاید چند هزار ساله‌ی خود.",
        "با تجربه و دانش خود کار کرد.",
        "با تجربه به این نتیجه رسیدم.",
        "با هوش و ذکاوت خود رفت.",
        "با خبر و گزارش تازه آمد.",
        "با ایمان به خدا زندگی کرد.",
        "با نمک و فلفل پخت.",
        "با نفوذ در دربار قدرت گرفت.",
        "به احتمال وقوع زلزله اشاره کرد.",
        "به زور بازوی خود تکیه کرد.",
        "عدد سه برابر است با شش.",
        // written already
        z("قهوه‌خانه و به‌احتمال و باوجود")
    ],
    invalid: [
        asked("می‌گفت اینجا فقط یه قهوه خونه کوچیک بوده."),
        asked("توی آشپز خونه بود."),
        asked("به احتمال زیاد خودشان می‌آیند."),
        asked("به موقع رسید."),
        asked("با وجود مشکلات رفت."),
        asked("جنبه‌های با اهمیت را دید."),
        asked("هزینه‌ها سه برابر شد."),
        asked("او را به زور برد."),
        asked("ساختمانی با شکوه و مجلل بود."),
        asked("او با خبر شد.")
    ]
});
