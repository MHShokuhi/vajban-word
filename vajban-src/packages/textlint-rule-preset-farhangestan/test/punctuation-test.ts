import TextLintTester from "textlint-tester";
import rule from "../src/rules/punctuation";
import { inv } from "./helpers";

new TextLintTester().run("punctuation", rule, {
    valid: [
        'او گفت "سلام\n\nخوبی؟ و رفت.', 'او گفت «سلام\nخوبی؟» و رفت.', 'قد ۵"\nو وزن ۶" بود.',
        // never: times and ratios, URLs, ranges, Latin compounds, a hyphen starting a list line, «؟!»
        "ساعت ۱۲:۳۰ بود و نسبت ۳:۱ است.", "نشانی http://example.com است.", "۴-۵\u00A0روز و ۱۳۹۰–۱۴۰۰ و ص\u00A0۱۲–۱۵", "x-y فارسی",
        "- مورد اول", "واقعاً؟! بله", "سال ۱۴۰۳ و ۵ ساله", "یک روز —\u00A0اگر باشد\u00A0— رفت.", "ق.م.، رفت",
        "سال ۱۳۰۰ ه.ق و ۵۰۰ ق.م",
        "ج.ا.ا",
        "در ۴۷سالگی و جشن ۵۰ساله",
        // 1.6.1: an adjective made with a number stays joined like the book's «۵ساله» («یک ۵کیلویی»، «4کاناله»);
        // a version, an address, a time or a range in Latin digits is left whole
        "یک ۵کیلویی", "نسخه 4.7 آمد.", "نسخهٔ 4.2.0 منتشر شد.", "آدرس 192.168.1.1 را باز کنید.", "ساعت 12:30 رسیدم.", "از 10..20 درصد",
        // the «numbers» rule joins these (دستور خط ص ۶۵): never ask for the space back
        "اما آدمِ ۷۵درصدی همان روزکار را جمع می‌کند، کاهش ۳۴درصدی، ۵ساله‌ای، ۱۲گانه، ۳نفره، ۲۰ساله‌اش",
        "سال ١٤٠٤ و ۴٠٤",                     // Arabic-Indic digits are not a word after a number
        "دامنهٔ .gt و فایل .pdf",               // a dot starting a Latin token is not a full stop
        "دهم ۲۰امین سالگرد",
        "سلام، جهان! من اینجا هستم؛ تو کجایی؟",
        "نشانی https://example.com/a,b?c=1 را ببینید.",
        "ایمیل من name@example.com است.",
        "Windows 10 و IBM-96 و ATM74",
        "قیمت ۱۲٬۵۴۳\u00A0تومان و نسبت ۴٫۷ است.",
        "This is English, really? Yes...",
        "«گیومه»، (پرانتز) و [کروشه]",
        '<strong title="نباید تغییر کند">سلام</strong>',
        "این افزونه نسخهٔ %1$s را لازم دارد.",
        "او گفت «من “نه” گفتم» و رفت.",
        "۵ - ۳ = ۲",
        "الف) نخست\nب) دوم",
        "خوب بود :)",
        "تابع f(g(x)) را ببینید.",           // no Persian outside the inner brackets
        "او (که [به گفتهٔ خودش] آمده بود) رفت."
    ],
    invalid: [
        // 1.6.8: a quotation over a line break inside one paragraph
        { text: 'نوشته است:\n"جمعی از اهالی آمدند.\nشاه متغیر شده فرمودند، دور کردند.".(۴)', output: 'نوشته است:\n«جمعی از اهالی آمدند.\nشاه متغیر شده فرمودند، دور کردند.».(۴)', errors: [{}, {}] },
        { text: 'او گفت "سلام\nخوبی؟" و رفت.', output: 'او گفت «سلام\nخوبی؟» و رفت.', errors: [{}, {}] },
        { text: 'او گفت «سلام\nخوبی؟" و رفت.', output: 'او گفت «سلام\nخوبی؟» و رفت.', errors: [{}] },
        { text: 'او گفت "سلام\nخوبی؟» و رفت.', output: 'او گفت «سلام\nخوبی؟» و رفت.', errors: [{}] },
        // 1.6.5: straight quotes typed against the wrong word still pair up by order on the line
        { text: 'مبنی بر اینکه" برو سؤال کن، شاید یادشون رفته" کاشف به عمل آمد.', output: 'مبنی بر اینکه «برو سؤال کن، شاید یادشون رفته» کاشف به عمل آمد.', errors: [{}] },
        { text: 'او گفت" برو "و رفت.', output: 'او گفت «برو» و رفت.', errors: [{}] },
        { text: '"برو "و رفت.', output: '«برو» و رفت.', errors: [{}] },
        inv("خوب است.این کتاب", "خوب است. این کتاب"),
        inv("او ۵سال ماند.", "او ۵\u00A0سال ماند."), // a unit: the no-break space (1.4.0)
        inv("او گفت ((بیا)) و رفت.", "او گفت «بیا» و رفت."),
        inv("او گفت <<بیا>> و رفت.", "او گفت «بیا» و رفت."),
        {
            text: "او (که (به گفتهٔ خودش) آمده بود) رفت.",
            output: "او (که (به گفتهٔ خودش) آمده بود) رفت.",
            errors: [{ message: "پرانتز درون پرانتز خوانا نیست؛ توضیحِ درون کمانک در قلاب می‌آید: «[به گفتهٔ خودش]» (قراردادهای رایج نشانه‌گذاری فارسی (در دستور خط نیامده))", index: 7 }]
        },
        // the dash «—», one space each side (نگارش و ویرایش، سمیعی، ص ۲۳۹)
        inv("تهران - مشهد", "تهران —\u00A0مشهد"),
        inv("فرقه – حشاشیون – را", "فرقه —\u00A0حشاشیون\u00A0— را", 2),
        inv("ساختمان—مثل کوه", "ساختمان —\u00A0مثل کوه"),
        // a dash alone opens; a pair: the inner spaces are no-break, the outer ones plain
        inv("موزی — که تقریباً است — درست کنار", "موزی —\u00A0که تقریباً است\u00A0— درست کنار", 2),
        inv("موزی–که آمد", "موزی —\u00A0که آمد"),
        inv("مهربان —سعی", "مهربان —\u00A0سعی"),
        inv("ـ دیروز آمدم.", "— دیروز آمدم."),
        inv("—سلام.", "— سلام."),
        // two marks in a row: the stronger stays
        {
            text: "آنها هستند،: علی و حسن",
            output: "آنها هستند: علی و حسن",
            errors: [{ message: "ویرگول پیش یا پس از نشانۀ دیگر نمی‌آید: «:» کافی است (قراردادهای رایج نشانه‌گذاری فارسی (در دستور خط نیامده))" }]
        },
        inv("رفت.، و آمد", "رفت. و آمد"),
        inv("رفتند؛. سپس", "رفتند. سپس"),
        inv("آیا؟، نه", "آیا؟ نه"),
        // 1.5.1: the mark kept brings the space the next word needs
        inv("مگه نه؟.راستش", "مگه نه؟ راستش"),
        // 1.5.1: «...» after the dialogue dash: the dash keeps its space, only the dots become «…»
        inv("— ...آره", "— …آره"),
        inv("— ... بگو", "— … بگو"),
        inv("ـ ...آره", "— …آره", 2),
        // «؛» ending a paragraph: a suggestion, «.» or «:»
        { text: "از این بابت متعجبم؛\nخط بعد", output: "از این بابت متعجبم؛\nخط بعد", errors: [{ message: "نقطه‌ویرگول بند را تمام نمی‌کند: «.»؛ اگر فهرست یا توضیحی در پی است، «:» (قراردادهای رایج نشانه‌گذاری فارسی (در دستور خط نیامده))" }] },
        // a missing space after «:»؛ an ellipsis glued to the next word
        inv("تازه یادش افتاد:خانه اصلاً دیواری نداشت", "تازه یادش افتاد: خانه اصلاً دیواری نداشت"),
        inv("آمد…دیوارها", "آمد… دیوارها"),
        // no-break spaces: a number and its unit, a citation, a day and its month (not «سال ۱۴۰۳»): since 1.14.0 a blue
        // recommendation, never made by the fixer
        inv("قد او ۱۴۰ سانت بود", "قد او ۱۴۰ سانت بود"),
        inv("سمیعی، ص ۲۳۹ و ج ۲", "سمیعی، ص ۲۳۹ و ج ۲", 2),
        inv("در ۲۵ مهر ۱۴۰۳ آمد", "در ۲۵ مهر ۱۴۰۳ آمد"),
        inv("آمد...دیوارها", "آمد… دیوارها"),
        // an unclosed «« is reported on itself only, and closed (as a suggestion) at the end of its sentence
        { text: "پسرم، «این کلید است.", output: "پسرم، «این کلید است.", errors: [{ range: [6, 7] }] },
        { text: "این (کتاب خوب است.", output: "این (کتاب خوب است.", errors: [{ range: [4, 5] }] },
        { text: "این کتاب) خوب است.", output: "این کتاب) خوب است.", errors: [{ range: [8, 9] }] },
        { text: "او گفت «بیا و رفت.", errors: [{}] },
        { text: "او (که آمد رفت.", errors: [{}] },
        inv("سلام , جهان", "سلام، جهان"),
        inv("سلام;", "سلام؛"),
        inv("سلام،جهان", "سلام، جهان"),
        inv("چطوری?", "چطوری؟"),
        inv('گفت "سلام" و رفت.', "گفت «سلام» و رفت."),
        inv("گفت ''سلام'' و رفت.", "گفت «سلام» و رفت."),
        inv("گفت “سلام” و رفت.", "گفت «سلام» و رفت."),
        inv("صبر کن...", "صبر کن…"),
        inv("صبر کن ...", "صبر کن…"),
        inv("کتاب؟؟؟", "کتاب؟"),
        inv("کتاب!!!!", "کتاب!"),
        inv("واقعاً!؟", "واقعاً؟!"),
        inv("گفت : سلام", "گفت: سلام"),
        inv("( پرانتز )", "(پرانتز)", 2),
        inv("سلام   جهان", "سلام جهان"),
        // Latin digits (1.6.6): a blue recommendation without a fix (the page converts them only when asked)
        inv("سال 1402 بود.", "سال 1402 بود."),
        inv("رشد 12% بود.", "رشد 12% بود."),
        // 1.6.17: «12,543» has a separator Persian Wikipedia writes «٬»: red, with Persian digits
        inv("قیمت 12,543 تومان", "قیمت ۱۲٬۵۴۳ تومان", 2),
        inv("رشد ۹۶% بود.", "رشد ۹۶٪ بود."),
        inv("خط کوتاه -- و خط بلند --- داریم.", "خط کوتاه —\u00A0و خط بلند\u00A0— داریم.", 2),
        inv("او ـ که پدرم بود ـ آمد.", "او —\u00A0که پدرم بود\u00A0— آمد.", 2),
        inv("{این} , [آن]", "{این}، [آن]")
    ]
});
