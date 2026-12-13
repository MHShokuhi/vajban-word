/**
 * The rules the page runs, and how their suggestions rank, without the page: app.ts and the
 * «no ping-pong» test (test/no-ping-pong-test.ts) both use this, so the test checks exactly
 * what the page shows.
 */
import textPlugin from "@textlint/textlint-plugin-text";
import preset from "../../textlint-rule-preset-farhangestan/src/index";
import shekaste, { formalRules as spokenInFormal, commonRules as spokenEverywhere } from "../../textlint-rule-preset-shekaste/src/index";
import { inBank } from "../../textlint-rule-preset-farhangestan/src/util/colloquial-bank";
import { straightQuotePairs } from "../../textlint-rule-preset-farhangestan/src/rules/punctuation";
import { registerSegments, spokenAt } from "../../textlint-rule-preset-farhangestan/src/util/colloquial";
import virayesh, { CERTAIN_RULES } from "../../textlint-rule-preset-virayesh/src/index";

export type Msg = {
    ruleId: string;
    message: string;
    range: [number, number];
    fix?: { range: [number, number]; text: string };
};

export type Settings = {
    /**
     * The register (since 1.5.0 found per sentence and quotation: util/colloquial.ts). "auto" (the
     * page), or one register for the whole text ("formal", "spoken"), for tests.
     */
    register?: "auto" | "formal" | "spoken";
    /**
     * «ها»ی جمع (1.6.5, one menu): "required-only" (only after «ه»: «خانهها»), "recommended" (the default: joined
     * «کتابها» gets the blue recommendation), "apart" (joined «ها» is fixed, silently with the typing fixes).
     */
    pluralMode: string;
    /** Which language-editing rules are on (all, if not given). */
    styleOn?: (ruleId: string) => boolean;
    /**
     * «کل متن محاوره‌ای است» (since 1.6.2, the writer's answer on a colloquial card): spoken words are
     * correct in every sentence. No register card («دیگه» ← «دیگر»، «رو» ← «را/روی»), and the bank's
     * words get no spelling or ezafe card anywhere. Which rules run per sentence does not change.
     */
    colloquialText?: boolean;
};
export const DEFAULT_SETTINGS: Settings = { register: "auto", pluralMode: "recommended" };
/** The ezafe after a silent «ه» is always «ۀ» (U+06C0) on the site, never «هٔ» (ه + U+0654; since 1.5.0, the other way round in 1.4.0). */
export const EZAFE_STYLE = "he-yeh";

/**
 * Language-editing rules (ویرایش زبانی). Each runs as two: under its own id the
 * suggestions (yellow, never in «اعمال همه»), and under `<id>:certain` the checks its book
 * calls a flat error (red, with a fix, in «اعمال همه»: «با این وجود»، «مثمر ثمر»…).
 */
export const STYLE_RULES = new Set(Object.keys(virayesh.rules));
export const CERTAIN_SUFFIX = ":certain";
/** «phrases:certain» → «phrases» */
export const baseRule = (ruleId: string) => (ruleId.endsWith(CERTAIN_SUFFIX) ? ruleId.slice(0, -CERTAIN_SUFFIX.length) : ruleId);
/** A suggestion of ویرایش زبانی (yellow). */
export const isStyle = (m: Msg) => STYLE_RULES.has(m.ruleId);
/** Any report of ویرایش زبانی, a suggestion or a certain error. */
export const isEditing = (m: Msg) => STYLE_RULES.has(baseRule(m.ruleId));
const SHEKASTE_RULES = new Set([...Object.keys(shekaste.rules), ...Object.keys(spokenInFormal), ...Object.keys(spokenEverywhere)]);
/** The register cards: a spoken word in a written sentence, «رو»، «اون»، «اونو» (none with «کل متن محاوره‌ای است»). */
export const REGISTER_RULES = new Set(["spoken-word", "spoken-ra"]);
/** What a word of the colloquial bank never gets (1.6.2): a spelling guess, an ezafe guess. */
const BANK_QUIET = new Set(["spelling", "ezafe-he"]);

/*
 * اصلاح خودکار ایرادهای تایپی (since 1.3.0). With the setting on (the default), these fixes
 * are made silently while typing and on paste, and are never marked: they are typing
 * mechanics, not choices — which letter, which space, which half-space. Each automatic
 * batch is one step of «بازگشت», and undoing it means «I meant that»: those fixes are then
 * left alone and marked as before.
 *
 * Only certain, context-free fixes are here. Per rule (a rule with `only` contributes just
 * the checks whose message matches it; `skip` leaves some out):
 * - normalize-characters: «ي ى ك» and other look-alike letters (ہ ە ھ ے ۍ ڪ ۃ), presentation
 *   forms, a doubled diacritic, soft hyphen and RLM/LRM between letters (→ نیم‌فاصله),
 *   «ی» + hamza → «ئ». Not: Arabic digits (left as they are), a kashida (may be decoration),
 *   «ي/ك» in what looks like an Arabic quotation (that has no fix anyway).
 * - invisible: special Unicode spaces → space, ZWSP (→ نیم‌فاصله between letters, else
 *   removed), BOM and word joiner, spaces at the start/end of a paragraph. (NBSP and ZWJ
 *   have no fix: they can be meant.)
 * - zwnj-cleanup: double ZWNJ, ZWNJ next to a space or at a word's edge, ZWNJ after a
 *   non-joining letter.
 * - mi-prefix: «می/نمی» + verb with a space or joined → نیم‌فاصله. Not the separated
 *   preverbs («در/بر/باز … می‌»), which are compound choices. Since 1.6.0 also the spoken forms
 *   with a space («می کنه»، «نمی شه»).
 * - spoken-spelling (since 1.6.0): the same half-space in a spoken form written joined («میگه» →
 *   «می‌گه»، «میاد» → «می‌آد»): 157 of 157 right in the study of blog and forum text.
 * - plural-ha: «کتاب ها» → «کتاب‌ها», «خانهها» → «خانه‌ها». Not the «ا+ی» reading guess
 *   («خستهایم») or the joined-«ها» recommendation (no fix).
 * - plural-ha with «ها»ی جمع: «همیشه جدا» (since 1.4.0, a checkbox until 1.6.5): «شباهتهای» → «شباهت‌های».
 * - tar-tarin: «بزرگ تر/بزرگتر/بزرگ ترین» → «بزرگ‌تر/بزرگ‌ترین», «بیش تر» → «بیشتر».
 * - ezafe-he: «هٔ» → «ۀ», the one form of the ezafe the site uses (since 1.5.0; the reverse in 1.4.0).
 * - hamza-tanvin and lexicon: a tanvin left out of the closed lists, «ایضا» → «ایضاً»،
 *   «فورا» → «فوراً» (since 1.4.0), and since 1.6.0 written with «ن»: «واقعن» → «واقعاً» (a closed list).
 * - punctuation: Latin «, ; ?» → «، ؛ ؟» after Persian (not in URLs, e-mails, numbers or
 *   before Latin), straight double quotes → «» (only when the line's quotes pair up),
 *   space before «، ؛ : ! ؟ .», a missing space after them (and after «:» and «…» between
 *   words, since 1.4.0), a comma next to another mark («هستند،:» → «هستند:»), the dash «—»
 *   with one space each side between words, the inner one no-break (سمیعی، ص ۲۳۹: «ساختمان—مثل»،
 *   «فرقه - حشاشیون»), a no-break space in «۲۰ درصد»، «ص ۲۳۹»، «۲۵ مهر», spaces inside «» () [],
 *   repeated spaces, spaces at a line's end. Not: digits, dashes, «!!!», «(( ))»,
 *   and never the space between a number and a word (the book joins «۷۵درصدی»: ص ۶۵).
 *   Since 1.5.2 also «...» → «…» (one character; its spacing as before, the dialogue dash's
 *   space kept) and guillemets typed the wrong way round when the line pairs them up («»سلام«»).
 *   Since 1.6.0 also «!؟»، «؟!!»، «?!» → «؟!».
 * Since 1.6.15 also the red errors that are wrong in every context and have one right form (certainAuto
 * below), each class measured by hand on blogs and Wikipedia with not one wrong fix: «بخصوص» → «به‌خصوص»
 * (a joined «ب»), «تاثیر» → «تأثیر» (the hamza list), «سئوال، لشگر، گزاشتم، راجب به» (Najafi's list and
 * patterns), «بارگزاری، سپاسگذار» (gozar), spoken «بزار، میخام» → «بذار، می‌خوام», and the ezafe typed as a
 * hamza («خانهء» → «خانۀ»).
 * Left out: whatever has another reading or several right forms (the rest of lexicon, dictionary,
 * joined-words (but, since 1.9.0, its auxiliary after a participle), spaced-compounds, word-spacing, compound-verbs, final-he, hamza-tanvin,
 * arabic-prefixes, verb-prefix-alef, bi-prefix and copula-attachment: «بی» and «ای» can be free words,
 * «بعد از» can be «بُعد از», «هر چند» «every few»), the statistical models (ezafe-he, «را»), numbers,
 * the spelling checker, and all of ویرایش زبانی (a writer's choice, and only in written sentences).
 */
export const AUTO_FIX: Record<string, { only?: RegExp; skip?: RegExp; test?: (m: Msg, text: string) => boolean }> = {
    "normalize-characters": { skip: /رقم عربی|کشیده/ },
    invisible: {},
    "zwnj-cleanup": {},
    "mi-prefix": { only: /^«ن?می» با نیم‌فاصله به فعل می‌چسبد/ },
    // the same half-space in the spoken form («میگه» → «می‌گه»; 1.6.0: 157 of 157 right in the blog study)
    "spoken-spelling": { only: /^در شکل شکسته هم «ن?می» با نیم‌فاصله/ },
    "plural-ha": { only: /^«ها»ی جمع با فاصلۀ کامل|^پس از «ه» نشانۀ جمع|^«ها» جدا نوشته می‌شود \(تنظیم/ },
    // 1.6.15: and the ezafe typed as a hamza («خانهء»، «خانه ء»), not in a Balochi line («کته ءُ»)
    "ezafe-he": { only: /^شکل یکدستِ نشانۀ اضافه|^نشانۀ اضافه پس از «ه»ی غیرملفوظ «ۀ» است \(/, test: (m, text) => !/^نشانۀ اضافه پس/.test(m.message) || certainAuto(m, text) },
    "tar-tarin": {},
    // tanvin left out («ایضا» ← «ایضاً»): the closed lists, never a homograph (those ask, yellow)
    "hamza-tanvin": { only: /^تنوین نصب «اً» نوشته می‌شود/ },
    lexicon: { only: /^تنوین نصب «اً» نوشته می‌شود|^بنا بر دستور خط \(«به»\)|^بنا بر قاعدۀ همزه در دستور خط/, test: (m, text) => /^تنوین/.test(m.message) || certainAuto(m, text) },
    // Najafi's list, «گزاشتم/گزشته» and «راجب به»; not the homophone list (names: «خان‌طومان»، «عرسال»، «شبیحه»؛ «درسده» is «در سدهٔ»)
    misspellings: { only: /^املای درست «[^«»]+» است، نه «[^«»]+» \(غلط ننویسیم|^«گذاشتن» با «ذ»|^«گذشتن» با «ذ»|^«راجع» درست است، نه «راجب»/, test: (m, text) => certainAuto(m, text) },
    gozar: {},
    // 1.9.0: an auxiliary after a past participle («رفته‌بود» → «رفته بود»: 974 of 974 right on blogs and Wikipedia)
    "joined-words": { only: /^فعل کمکی «/ },
    // «بزار» only in a spoken sentence (in a written one: «ابوبکر بزار»، «مسند بزار»، «دشت میزار»، «بزار» for «بازار»), and
    // never a bare «نزار» («زار و نزار»: gaunt)
    "typing-shortcuts": { only: /^شکستۀ «گذاشتن» با «ذ»|^«خوا» در «[^«»]+» با «و»/, test: (m, text) => !/^شکستۀ/.test(m.message) || (spokenAt(registerSegments(text), m.range[0]) && !/^نزار$/.test(text.slice(m.range[0], m.range[1]))) },
    // 1.16.0 (the owner: «هر سه مورد خودکار اصلاح بشه»): a kashida after a numbering digit («۳ـگیاه» → «۳ — گیاه»)، an
    // ending cut off by a kashida («رتبه ـم» → «رتبه‌م»)، a kashida with nothing to dash from («قفلـ»، «(ـقلعه)»)
    spelling: { only: /^پس از عدد شماره، خط تیره|^کشیده \(ـ\) پسوند|^کشیده \(ـ\) پیش از «و»|^کشیده \(ـ\) به (?:پایان|آغاز) «[^«»]+» چسبیده است و باید حذف شود/ },
    punctuation: {
        only: /^در متن فارسی «[،؛؟]»|^پرسش همراه با تعجب: «؟!»|^گیومه‌ها وارونه تایپ شده‌اند|^سه‌نقطه یک نویسه است|^در متن فارسی گیومۀ فارسی|^پیش از نشانه فاصله|^پس از نشانه یک فاصله|^پس از نقطه یک فاصله|^پس از سه‌نقطه یک فاصله|^داخل پرانتز و گیومه|^فاصلۀ اضافه در پایان سطر|^بین دو کلمه یک فاصله|^ویرگول پیش یا پس از نشانۀ دیگر|^خط تیره \(—\) میان دو واژه|^خط تیرۀ آغاز گفت‌وگو/
    }
};

/*
 * The red classes made silently since 1.6.15 (the owner: «what is red and wrong in every case, not 99%»): closed
 * lists with one right form, each measured by hand on blogs and Wikipedia without one wrong fix (≥300 cards a
 * class, or all of them). Their words that have another reading stay red: the joined «ب» before a noun of its own
 * («بجای خود» is «به جای خود»، «مقرون بصرفه» «مقرون‌به‌صرفه»، «قلم بدست»، «عاقبت بخیر»), «رای» and «راس» (also
 * names: «سرهنگ راس»), the surname «مومنی», «خشگی» (also a name), «علیه» + «ء» (its «ه» is pronounced) and a
 * word in «می» + «ء» («کار میکنه ء»: a stray hamza after a verb), and «راجب» before anything but «به» (its fix is
 * «راجع»: «راجب این» needs «راجع به این»).
 */
const JOINED_BE_NOT = new Set(["بجای", "بجانب", "بطرف", "بعکس", "بحکم", "بزحمت", "بصرفه", "بدست", "بخیر", "بگونه", "بحال"]);
/** «بخاطر سپردن، بخاطر آوردن، بخاطر داشتن»: «به خاطر» (into the mind), not «به‌خاطر» (because of). */
const MIND_VERB = /^(?:ن?می[\u200c ]?|ن?ب|ن)?(?:سپ|آور|آر|یا|اور|ار|آم|اوم|آی|بیا|دار|داشت|مان|ماند|مون|موند)/;
const HAMZA_NOT = /^(?:رای|راس|مومنی)/;
/** «خشگی» may be a name («سلسلهٔ خشگی»). */
const MISSPELT_NOT = /^خشگی$/;
/** The word a message's fix is on (its first part before a half-space), and the word after it. */
function wordsAt(m: Msg, text: string): [string, string] {
    const [s, e] = wordAround(text, m.fix!.range[0], m.fix!.range[1]);
    const w = text.slice(s, e).replace(/^[\u060C\u061B\u061F]+|[\u060C\u061B\u061F]+$/g, "");
    const next = text.slice(e).match(/^[ \u00a0]+([\p{L}\u200c]+)/u)?.[1] ?? "";
    return [w, next];
}
function certainAuto(m: Msg, text: string): boolean {
    const [word, next] = wordsAt(m, text);
    // a word drawn out with kashidas or written in presentation forms («بـرای»: not «رای») is left alone
    if (/[\u0640\uFB50-\uFEFF]/.test(word)) return false;
    const w = word.split("\u200c")[0];
    if (/^بنا بر دستور خط \(«به»\)/.test(m.message)) {
        // only the joined «ب» («بخصوص»), not «به عنوان» (that can be «به» + a noun: «به دلیل محکمی»)
        if (/[ \u00a0]/.test(text.slice(m.range[0], m.range[1])) || !/^ب(?!ه[ \u200c])/.test(w) || JOINED_BE_NOT.has(w)) return false;
        if (w === "بخاطر" && MIND_VERB.test(next)) return false;
        // «بصورت او»، «بصورت های مختلف»: «به صورت»
        if (/^بصورتی?$/.test(w) && /^(?:ها|های|هایی|او|وی|من|تو|ما|شما|خود|خودش|خودم|ایشان|آنها|اش|ام)$/.test(next)) return false;
        return true;
    }
    if (/^بنا بر قاعدۀ همزه/.test(m.message)) return !HAMZA_NOT.test(w);
    if (/^املای درست «/.test(m.message)) return !MISSPELT_NOT.test(w);
    if (/^«راجع» درست است/.test(m.message)) return next === "به";
    if (m.ruleId === "ezafe-he") {
        // «خانهء»: not a hamza with a vowel mark (Balochi «ءَ، ءُ»), nor on a line that writes them
        const e = m.range[1];
        const line = text.slice(text.lastIndexOf("\n", m.range[0] - 1) + 1, (text.indexOf("\n", e) + 1 || text.length + 1) - 1);
        // and not after a verb («خوب کار میکنه ء»: a stray hamza)
        return !/^علیه/.test(w) && !/^ن?می/.test(w) && !/ء[\u064B-\u0652]/.test(line) && !/[\u064B-\u0652]/.test(text[e] ?? "");
    }
    return true;
}

/** Is this message's fix one of the automatic typing fixes? */
export function isAuto(m: Msg, text: string): boolean {
    const spec = AUTO_FIX[m.ruleId];
    if (!spec || !m.fix || /^[\u2062\u2063\u2064]/.test(m.message)) return false; // a judgement, a choice or a recommendation is never silent
    if (spec.only && !spec.only.test(m.message)) return false;
    if (spec.skip && spec.skip.test(m.message)) return false;
    if (spec.test && !spec.test(m, text)) return false;
    if (m.ruleId === "punctuation") {
        const [s, e] = m.fix.range;
        const lineStart = text.lastIndexOf("\n", s - 1) + 1;
        const nl = text.indexOf("\n", s);
        const line = text.slice(lineStart, nl < 0 ? text.length : nl);
        if (/^در متن فارسی گیومۀ/.test(m.message)) {
            // only "…" and “…”, and only when every quote on the line has its pair
            // 1.6.8: one mark of a quotation over a line break (its own fix «« / »»): silent when it is one of a pair
            if (/^ ?[«»] ?$/.test(m.fix.text)) {
                const qAt = text.slice(s, e).indexOf('"');
                return qAt >= 0 && straightQuotePairs(text).has(s + qAt);
            }
            const q = text[s];
            // (1.6.8: when the count is odd, a tanvin typed as «"» after «ا» or an inch mark after a digit is not counted)
            if (q === '"') {
                const n = (line.match(/"/g) ?? []).length;
                return n % 2 === 0 || (line.replace(/(?<=[\u0600-\u06FF]ا\u064B?|[0-9۰-۹])"(?=[\s.،؛:!؟?)]|$)/g, "").match(/"/g) ?? []).length % 2 === 0;
            }
            if (q === "“") return (line.match(/“/g) ?? []).length === (line.match(/”/g) ?? []).length;
            return false;
        }
        if (/^در متن فارسی «/.test(m.message)) {
            // between Persian words: not before a Latin letter or a digit («,abc», «?2»)
            const next = text.slice(e).match(/^ *(\S)/)?.[1] ?? "";
            if (/[A-Za-z0-9]/.test(next)) return false;
        }
    }
    return true;
}

/** Which rules: those for every sentence, those for written ones, those for spoken ones. */
export type Part = "common" | "formal" | "spoken";
/** Rules whose options depend on the register: they run in both parts. */
const BY_REGISTER = new Set(["ezafe-he"]);

/**
 * The rules to run for one part; `forFix` leaves out what «اعمال همه» must not touch;
 * `autoOnly` keeps the automatic ones. Since 1.5.0 there is no «نوع متن» setting: a spoken
 * sentence or quotation gets «اصول شکسته‌نویسی» and the rules of the book that apply to dialogue
 * (what «گفت‌وگو» ran before), a written one the rest (ویرایش زبانی, the spoken words written
 * out); lintText puts the parts together.
 */
export function lintOptions(s: Settings, forFix = false, autoOnly = false, part: Part = "common") {
    const all: Array<[string, unknown, object]> = [];
    if (part === "common") {
        for (const [id, r] of Object.entries(preset.rules)) if (!BY_REGISTER.has(id)) all.push([id, r, {}]);
        if (!autoOnly) for (const [id, r] of Object.entries(spokenEverywhere)) all.push([id, r, {}]);
    } else {
        for (const id of BY_REGISTER) all.push([id, (preset.rules as Record<string, unknown>)[id], {}]);
    }
    if (part === "spoken") for (const [id, r] of Object.entries(shekaste.rules)) all.push([id, r, {}]);
    if (part === "formal" && !autoOnly) {
        for (const [id, r] of Object.entries(spokenInFormal)) all.push([id, r, {}]);
        // ویرایش زبانی: only the rules the writer left on
        for (const [id, rule] of Object.entries(virayesh.rules)) {
            if (s.styleOn && !s.styleOn(id)) continue;
            const split = CERTAIN_RULES.has(id);
            if (!forFix) all.push([id, rule, split ? { part: "suggest" } : {}]);
            if (split) all.push([id + CERTAIN_SUFFIX, rule, { part: "certain" }]);
        }
    }
    const rules = all
        .filter(([ruleId]) => !autoOnly || ruleId in AUTO_FIX)
        .map(([ruleId, rule, partOpts]) => {
            // the page shows every judgement with its replacement (yellow, with a button): not in the automatic runs
            let opts: object = autoOnly ? { ...partOpts } : { ...partOpts, suggestions: true };
            if (ruleId === "plural-ha") opts = { ...opts, mode: s.pluralMode === "required-only" ? "required-only" : "recommended", apart: s.pluralMode === "apart" };
            if (ruleId === "ezafe-he") opts = { ...opts, style: EZAFE_STYLE, formal: part !== "spoken" };
            if (baseRule(ruleId) === "calques") opts = { ...opts, ezafe: EZAFE_STYLE };
            return { ruleId, rule: rule as any, options: Object.keys(opts).length ? opts : true };
        });
    return { ext: ".txt", plugins: [{ pluginId: "text", plugin: (textPlugin as any).default ?? textPlugin }], rules };
}

type Kernel = { lintText(text: string, options: any): Promise<{ messages: unknown[] }> };
const optionCache = new Map<string, ReturnType<typeof lintOptions>>();

/**
 * Lint `text` as the page does: the rules for every sentence, then the written-sentence rules
 * where a sentence is written and the spoken ones where it is spoken (the message's start
 * decides). Messages in text order.
 */
export async function lintText(kernel: Kernel, text: string, s: Settings, forFix = false, autoOnly = false): Promise<Msg[]> {
    const opts = (part: Part) => {
        const k = JSON.stringify([part, forFix, autoOnly, s.pluralMode, s.styleOn ? STYLE_IDS.map((id) => s.styleOn!(id)) : null]);
        let o = optionCache.get(k);
        if (!o) optionCache.set(k, (o = lintOptions(s, forFix, autoOnly, part)));
        return o;
    };
    // (1.24.0, the audit: the linter drops a BOM at the start of the text and its fixes then sit one letter to the left,
    // «داروي» → «داریي»; it reads a word joiner there instead, which the invisible rule removes the same way)
    const bom = text.startsWith("\uFEFF");
    const linted = bom ? "\u2060" + text.slice(1) : text;
    const run = async (part: Part) => {
        const messages = (await kernel.lintText(linted, opts(part))).messages as unknown as Msg[];
        if (bom) for (const m of messages) if (m.range[0] === 0 && m.message.includes("word joiner")) m.message = m.message.replace("word joiner", "BOM");
        return messages;
    };
    const register = s.register ?? "auto";
    const segs = register === "auto" ? registerSegments(text) : [];
    const anySpoken = register === "spoken" || segs.some((x) => x.spoken);
    const anyFormal = register === "formal" || (register === "auto" && (segs.length === 0 || segs.some((x) => !x.spoken)));
    const isSpoken = (m: Msg) => (register === "auto" ? spokenAt(segs, m.range[0]) : register === "spoken");
    const out = await run("common");
    if (anyFormal) out.push(...(await run("formal")).filter((m) => !isSpoken(m)));
    if (anySpoken) out.push(...(await run("spoken")).filter(isSpoken));
    const kurdish = kurdishLines(text);
    const kept = out.filter((m) => !kurdish.some(([a, b]) => m.range[0] >= a && m.range[0] < b) && !bankQuiet(text, m) && !(s.colloquialText && REGISTER_RULES.has(m.ruleId)));
    return absorbSpaces(dedupe(kept)).sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
}

/**
 * A word of the colloquial bank is spelled as people write it (1.6.2): no spelling or ezafe guess on it,
 * in any sentence (in a written one it gets its written form as a recommendation instead, spoken-word).
 * A certain error (red) stays: the bank has none.
 */
// 1.19.0: «کتابه سفید را» is the spoken «the book» only without «را» right after the adjective, so the bank's «کتابه» says nothing here
const HE_EZAFE = /^[\u2062-\u2064]*اگر «ه» کسرۀ اضافه است، با «ه» نوشته نمی‌شود/;
function bankQuiet(text: string, m: Msg): boolean {
    if (!BANK_QUIET.has(m.ruleId) || isCertainMsg(m) || HE_EZAFE.test(m.message)) return false;
    const [s, e] = wordAround(text, m.range[0], m.range[1]);
    return inBank(text.slice(s, e));
}

/**
 * The same replacement on the same letters once (1.6.1: «منو» had two buttons «من را»، «بی‌رحم» a red and a
 * yellow card with one answer): of two reports that make the same change, the higher one stays (red before
 * yellow before blue, then precedence).
 */
/**
 * 1.6.8: «شهریه  ی»، «خانه  ای»، «کتاب  ها»: where a certain fix of a word takes in the extra spaces («شهریۀ»،
 * «خانه‌ای»، «کتاب‌ها»), the «one space between two words» fix of the same spaces is dropped: one answer per word.
 */
const DOUBLE_SPACE = /^[\u2063\u2064]*بین دو کلمه یک فاصله کافی است/;
function absorbSpaces(msgs: Msg[]): Msg[] {
    const words = msgs.filter((m) => m.fix && m.ruleId !== "punctuation" && isCertainMsg(m));
    if (!words.length) return msgs;
    return msgs.filter(
        (m) => !(m.ruleId === "punctuation" && m.fix && DOUBLE_SPACE.test(m.message) && words.some((w) => w.fix!.range[0] <= m.fix!.range[0] && w.fix!.range[1] >= m.fix!.range[1]))
    );
}

function dedupe(msgs: Msg[]): Msg[] {
    const best = new Map<string, Msg>();
    const key = (m: Msg) => `${m.range[0]}:${m.range[1]}|${m.fix!.range[0]}:${m.fix!.range[1]}|${m.fix!.text}`;
    for (const m of msgs) {
        if (!m.fix) continue;
        const k = key(m);
        const b = best.get(k);
        if (!b || severity(m) - severity(b) < 0 || (severity(m) === severity(b) && rank(m) < rank(b))) best.set(k, m);
    }
    return msgs.filter((m) => !m.fix || best.get(key(m)) === m);
}

/**
 * Kurdish (Sorani) lines are not Persian (1.6.0): letters Persian never writes («ێ ۆ ڵ ڕ»), twice or
 * more on a line, and the line is left alone entirely (no «ە» → «ه», no spelling guesses).
 */
export function kurdishLines(text: string): Array<[number, number]> {
    if (!/[ێۆڵڕ]/.test(text)) return [];
    const out: Array<[number, number]> = [];
    let a = 0;
    for (const line of text.split("\n")) {
        if ((line.match(/[ێۆڵڕ]/g) ?? []).length >= 2) out.push([a, a + line.length + 1]);
        a += line.length + 1;
    }
    return out;
}
const STYLE_IDS = Object.keys(virayesh.rules);

/** A `Lint` for conflictsOf and the tests: lintText with these settings, remembered per text. */
export function makeLint(kernel: Kernel, s: Settings, forFix = false, autoOnly = false): Lint {
    const cache = new Map<string, Msg[]>();
    return async (t: string) => {
        let r = cache.get(t);
        if (!r) {
            r = await lintText(kernel, t, s, forFix, autoOnly);
            if (cache.size > 20000) cache.clear();
            cache.set(t, r);
        }
        return r;
    };
}

// invisible characters inside a word (ZWNJ, ZWSP, ZWJ, RLM, word joiner) belong to it
const WORD_CHAR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿​-‏⁠ـ]/;
export function wordAround(text: string, start: number, end: number): [number, number] {
    while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
    while (end < text.length && WORD_CHAR.test(text[end])) end++;
    return [start, end];
}

export function splitMessage(m: Msg): { text: string; source: string } {
    // the source is the last parenthesis, which may itself contain one: «… (غلط‌یاب (واژه‌نامۀ …))»
    const msg = m.message.replace(/[\u2062\u2063\u2064]/g, "").trimEnd();
    if (!msg.endsWith(")")) return { text: msg, source: "" };
    let depth = 0;
    for (let i = msg.length - 1; i >= 0; i--) {
        if (msg[i] === ")") depth++;
        else if (msg[i] === "(" && --depth === 0) return { text: msg.slice(0, i).trimEnd(), source: msg.slice(i + 1, -1) };
    }
    return { text: m.message, source: "" };
}

/**
 * A guess or a reading, not a verdict: a model's «(احتمال ۸۲٪)», or «اگر … یک واژه است، …»
 * («خانه دار» may be «خانۀ دار»). Never red, never an objection to another rule's fix.
 */
export const TENTATIVE = /احتمال|^[\u2063\u2064]*اگر /;
/** A judgement the writer makes: a suggestion's replacement (pattern-rule's mark), a guess, an «اگر …». */
export const isSuggestion = (m: Msg) => /^\u2064?\u2063/.test(m.message);
/**
 * Blue, «پیشنهاد» (since 1.4.0): not an error, a recommendation — a check marked so
 * (pattern-rule's `kind: "suggestion"`), the suggestions of ویرایش زبانی, and the optional
 * spoken forms of dialogue. Never in «درست‌کن», never silent.
 */
export const isBlue = (m: Msg) => m.message.startsWith("\u2064") || isStyle(m) || m.ruleId === "may-break";
export const isTentative = (m: Msg) => isSuggestion(m) || isBlue(m) || TENTATIVE.test(m.message);
/** Red: a fix the book (or an editing book) makes without asking; «درست‌کن» makes all of them. */
export const isCertainMsg = (m: Msg) => !!m.fix && !isStyle(m) && !isTentative(m);
/**
 * A red error with several right forms (1.6.17, pattern-rule's CHOICE: «۳.۵۰۰» is «۳٬۵۰۰» or «۳٫۵۰۰»): red, one card
 * with a button for each, and «درست‌کن» makes none of them.
 */
export const isChoice = (m: Msg) => m.message.startsWith("\u2062");

/**
 * «درست‌کن»: make the certain fixes among `msgs` (the page passes what it shows), right to
 * left, never two that overlap; the caller lints again for the fixes one fix makes possible.
 */
export function applyCertain(text: string, msgs: Msg[]): string {
    const fixes = msgs
        .filter((m) => isCertainMsg(m) && !isChoice(m))
        .map((m) => m.fix!)
        .sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
    const pick: Array<{ range: [number, number]; text: string }> = [];
    let end = -1;
    let lastStart = -1;
    for (const f of fixes) {
        if (f.range[0] < end || f.range[0] === lastStart) continue;
        pick.push(f);
        end = f.range[1];
        lastStart = f.range[0];
    }
    let out = text;
    for (const f of pick.reverse()) out = out.slice(0, f.range[0]) + f.text + out.slice(f.range[1]);
    return out;
}

/**
 * The Latin-digit card (1.6.6): «3» ← «۳». The book has no rule on digits, so it is a recommendation (blue): never
 * in «درست‌کن», never made silently. Its versions, addresses, times, codes and Latin neighbours stay out (the rule).
 * 1.6.17: a number whose separator is wrong by Persian Wikipedia's rule («1.250.000» ← «۱٬۲۵۰٬۰۰۰») is one red card
 * that writes it in Persian digits too; «همۀ عددها» takes it as well. Not the yellow «,» cards and the red cards with
 * two answers («3.500»): there the writer decides.
 */
export const isLatinDigits = (m: Msg) => m.ruleId === "punctuation" && !!m.fix && /^(?:\u2064\u2063)?در متن فارسی رقم فارسی به کار می‌رود/.test(m.message);
/**
 * «همۀ عددها» → «بله» (1.6.6): every number the digit card marks in `msgs` (a lint of `text`) written in Persian
 * digits, with their separators as the card writes them («4.5» ← «۴٫۵»، «1,000» ← «۱٬۰۰۰»، «1/8/90» ← «۱/۸/۹۰»), all
 * at once.
 */
export function digitFixes(msgs: Msg[]): Array<{ range: [number, number]; text: string }> {
    const fixes = msgs
        .filter(isLatinDigits)
        .map((m) => m.fix!)
        .sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
    const pick: typeof fixes = [];
    let end = -1;
    for (const f of fixes) {
        if (f.range[0] < end) continue;
        pick.push(f);
        end = f.range[1];
    }
    return pick;
}
export function convertDigits(text: string, msgs: Msg[]): string {
    let out = text;
    for (const f of digitFixes(msgs).reverse()) out = out.slice(0, f.range[0]) + f.text + out.slice(f.range[1]);
    return out;
}

/** A common convention the book has no rule for: no book meter, never «قطعی». */
export const NOT_IN_BOOK = /در دستور خط نیامده/;

/*
 * Precedence, when two rules disagree about the same letters (lower wins):
 *   0  دستور خط and فرهنگ املایی (the book's own rules and lists)
 *   1  the other Farhangestan rules (models, common misspellings) and شکسته‌نویسی in dialogue
 *   2  ویرایش زبانی
 *   3  conventions the book does not have («در دستور خط نیامده»: punctuation, spaces)
 *   4  the spelling checker
 *   5  recommendations (blue, «پیشنهاد»: not errors)
 * The lower rule stays silent where it would contradict a higher one.
 */
export function rank(m: Msg): number {
    if (isBlue(m)) return 5; // a recommendation yields to everything, a «maybe» included
    if (m.ruleId === "spelling") return 4;
    if (isEditing(m)) return 2;
    const source = splitMessage(m).source;
    if (NOT_IN_BOOK.test(source)) return 3;
    if (SHEKASTE_RULES.has(m.ruleId)) return 1;
    if (/^(دستور خط|فرهنگ املایی)/.test(source) && !isTentative(m)) return 0;
    return 1;
}

/** At `pos` (in the text before the edit), `removed` became `inserted`. */
export type Edit = { pos: number; removed: string; inserted: string };
export const applyFix = (text: string, f: { range: [number, number]; text: string }) => text.slice(0, f.range[0]) + f.text + text.slice(f.range[1]);

/**
 * A fix as the letters it really changes: «"…"» → «‹…›» is two edits (the two quotes), not
 * one over the whole quotation. Short replacements are diffed letter by letter.
 */
export function editsOf(text: string, range: [number, number], ins: string): Edit[] {
    let a = range[0];
    let b = range[1];
    let i = 0;
    let j = ins.length;
    while (a < b && i < j && text[a] === ins[i]) {
        a++;
        i++;
    }
    while (a < b && i < j && text[b - 1] === ins[j - 1]) {
        b--;
        j--;
    }
    const x = text.slice(a, b);
    const y = ins.slice(i, j);
    if (!x || !y || x.length * y.length > 250000) return [{ pos: a, removed: x, inserted: y }];
    // longest common subsequence, then the runs between the common letters
    const n = x.length;
    const m = y.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let p = n - 1; p >= 0; p--) for (let q = m - 1; q >= 0; q--) L[p][q] = x[p] === y[q] ? L[p + 1][q + 1] + 1 : Math.max(L[p + 1][q], L[p][q + 1]);
    const out: Edit[] = [];
    let p = 0;
    let q = 0;
    let cur: Edit | null = null;
    while (p < n || q < m) {
        if (p < n && q < m && x[p] === y[q]) {
            if (cur) out.push(cur);
            cur = null;
            p++;
            q++;
            continue;
        }
        cur = cur ?? { pos: a + p, removed: "", inserted: "" };
        if (q < m && (p === n || L[p][q + 1] >= L[p + 1][q])) cur.inserted += y[q++];
        else cur.removed += x[p++];
    }
    if (cur) out.push(cur);
    return out;
}

/** The letters an edit put in, as [start, end) in the text after the fixes (`shift`: before → after). */
const insertedSpan = (e: Edit, shift: (p: number) => number): [number, number] => {
    const s = shift(e.pos);
    return [s, s + e.inserted.length];
};

/** Does edit `e2` (in the text after the fix) touch the letters the fix put in at [s, e) (s = e: where it took some out)? */
export function touches(e2: Edit, s: number, e: number): boolean {
    const a0 = e2.pos;
    const a1 = e2.pos + e2.removed.length;
    if (a1 > a0) return e > s ? a0 < e && a1 > s : a0 <= s && a1 >= s;
    return a0 >= s && a0 <= e;
}

/** A fix the writer just made: the text before and after, the letters it put in (in `after`), its rule's precedence. */
export type JustApplied = { before: string; after: string; spans: Array<[number, number]>; rank: number };

/**
 * Does `m` (a report on `just.after`) take back or flip the fix the writer just made? Only then is it
 * left out (1.6.2: before, any lower report whose range merely overlapped the corrected letters was
 * hidden, so «ايرانيها» → «ایرانیها» lost the plural-«ها» suggestion «ایرانی‌ها» on the corrected word).
 * - its fix gives back the text before the fix (ping-pong);
 * - a lower rule's fix removes or replaces letters the fix put in (a flip: «‌» → « »);
 * - a lower rule without a fix objects to exactly those letters.
 * A different rule's mark on the corrected word that leaves those letters alone (an insertion beside
 * them, a change elsewhere in the word) is shown, as a fresh lint of the text would show it.
 */
export function undoesJustApplied(m: Msg, just: JustApplied): boolean {
    const text = just.after;
    if (m.fix && applyFix(text, m.fix) === just.before) return true;
    if (rank(m) <= just.rank) return false;
    // a span [s, e) the fix put in; s = e: where it took letters out
    const overlaps = (a: number, b: number) => just.spans.some(([s, e]) => (e > s ? a < e && b > s : a <= s && b >= s));
    if (m.fix) {
        return editsOf(text, m.fix.range, m.fix.text).some((e) => {
            const a = e.pos;
            const b = e.pos + e.removed.length;
            // letters the fix put in removed or replaced; or something put back where the fix took letters out
            if (b > a) return just.spans.some(([s, en]) => (en > s ? a < en && b > s : a < s && b > s));
            return just.spans.some(([s, en]) => en === s && a === s);
        });
    }
    return objects(m) && overlaps(m.range[0], m.range[1]);
}

/** A message without the words it quotes: «پرانتز درون پرانتز: «[به گفتۀ خودش]»» says the same after the fix. */
const gist = (m: Msg) => m.message.replace(/«[^«»]*»/g, "«»");
/** Same rule, same message, on the same letters (as far as a re-lint can tell): an old message, not a new one. */
const sameMsg = (a: Msg, b: Msg, shift: (p: number) => number) =>
    a.ruleId === b.ruleId &&
    gist(a) === gist(b) &&
    shift(a.range[0]) <= b.range[1] &&
    shift(a.range[1]) >= b.range[0];

export type Lint = (text: string) => Promise<Msg[]>;

/** Rules whose reports are options, never objections: «می‌شه» may be written, a sentence may be split. */
const OPTIONAL = new Set(["may-break", "long-sentences", "ra-placement", "repeated-words", "comma-before-va", "spelling"]);
/**
 * Does `d` say the text is wrong (rather than offer something)? A certain fix (red), or a
 * judgement without a fix from a rule that is not an option: «۷۵درصدی» → «میان عدد و کلمه
 * فاصله می‌آید» objects; «می‌شود» → «در گفت‌وگو: می‌شه» does not.
 */
export function objects(d: Msg): boolean {
    if (OPTIONAL.has(d.ruleId) || isStyle(d) || isTentative(d)) return false;
    // a recommendation without a fix: both forms are correct («گوئی» / «گویی»، «آنها» / «آن‌ها»)
    if (!d.fix && /توصیه/.test(d.message)) return false;
    return true;
}
/**
 * restores:  the new message's fix gives back the text before the fix (ping-pong);
 * cycle:     making its fix brings back `m`'s own rule on the same letters (ping-pong over three steps);
 * outranked: a rule of higher precedence finds fault with the letters the fix put in;
 * flags:     a rule of the same or lower precedence, without a fix, finds fault with them
 *            (the «۷۵ درصدی» → «۷۵درصدی» → «میان عدد و کلمه فاصله می‌آید» case);
 * changes:   a rule of the same or lower precedence changes them again (a further step, not a conflict).
 */
export type Conflict = { kind: "restores" | "cycle" | "outranked" | "flags" | "changes"; by: Msg };

/**
 * Messages that object to `m`'s fix: new messages in the fixed text (not in `before`, the
 * text's own messages) on the letters the fix changed.
 */
export async function conflictsOf(lint: Lint, text: string, m: Msg, before: Msg[]): Promise<Conflict[]> {
    if (!m.fix) return [];
    const [r0, r1] = m.fix.range;
    const edits = editsOf(text, m.fix.range, m.fix.text);
    if (!edits.length) return [];
    const fixed = applyFix(text, m.fix);
    const delta = fixed.length - text.length;
    // a position before the fix → after it (inside the replaced range: the edit's own mapping)
    const shift = (p: number) => {
        if (p <= r0) return p;
        if (p >= r1) return p + delta;
        let d = 0;
        for (const e of edits) {
            if (p < e.pos) break;
            if (p < e.pos + e.removed.length) return e.pos + d;
            d += e.inserted.length - e.removed.length;
        }
        return p + d;
    };
    const spans = edits.map((e) => insertedSpan(e, shift));
    const out: Conflict[] = [];
    for (const d of await lint(fixed)) {
        if (before.some((b) => sameMsg(b, d, shift))) continue; // it was there before the fix
        const [ds, de] = d.fix ? [Math.min(d.range[0], d.fix.range[0]), Math.max(d.range[1], d.fix.range[1])] : d.range;
        if (d.fix && applyFix(fixed, d.fix) === text) {
            // a lower suggestion asking the old text back does not undo a higher rule's fix: that
            // suggestion is the one left out (its own check finds this rule restoring it)
            if (rank(d) > rank(m) && isTentative(d)) continue;
            out.push({ kind: "restores", by: d });
            continue;
        }
        // which of its letters does it touch? a fix: the letters it changes; no fix: its range
        const touched = d.fix
            ? editsOf(fixed, d.fix.range, d.fix.text).some((e2) => spans.some(([s, e]) => touches(e2, s, e)))
            : spans.some(([s, e]) => (e > s ? ds < e && de > s : ds <= s && de >= s));
        if (!touched) continue;
        if (!objects(d)) continue; // a suggestion that the new letters made possible, not an objection
        if (rank(d) < rank(m)) {
            out.push({ kind: "outranked", by: d });
            continue;
        }
        if (!d.fix) {
            out.push({ kind: "flags", by: d });
            continue;
        }
        // a further change by a rule no higher: fine, unless it brings `m`'s rule back. Not a
        // message that was already there on other letters («درباره ى چى»: the second «ى», 1.5.1)
        const third = applyFix(fixed, d.fix);
        const dDelta = d.fix.text.length - (d.fix.range[1] - d.fix.range[0]);
        const shiftD = (p: number) => (p <= d.fix!.range[0] ? p : p >= d.fix!.range[1] ? p + dDelta : d.fix!.range[0]);
        const already = await lint(fixed);
        const back = (await lint(third)).some(
            (x) =>
                x.ruleId === m.ruleId &&
                x.message === m.message &&
                x.range[0] <= de + 2 &&
                x.range[1] >= ds - 2 &&
                !already.some((y) => y.ruleId === x.ruleId && y.message === x.message && shiftD(y.range[0]) === x.range[0] && shiftD(y.range[1]) === x.range[1])
        );
        out.push({ kind: back ? "cycle" : "changes", by: d });
    }
    return out;
}

/**
 * Should the page keep quiet about `m`? Yes, if its fix would be taken back (at once or over
 * a further step), or a rule of higher precedence would find fault with what it puts in.
 */
export function outranked(m: Msg, conflicts: Conflict[]): boolean {
    return conflicts.some((c) => c.kind === "restores" || c.kind === "cycle" || c.kind === "outranked");
}

/*
 * One span, one answer (1.5.2: «اینهمه» had two red cards, «این همه» and «این‌همه»). Two reports
 * that change the same letters in different ways are never shown as two cards:
 * - if making the higher one's fix leaves the lower one nothing to say, the lower one is moot
 *   («میکنه» → «می‌کنه»: the ezafe on «میکنه» has nothing left to say);
 * - if one rule ranks above the other, the lower one keeps quiet (it may speak after the fix);
 * - two of the same rank that still disagree are one yellow card with both replacements as
 *   buttons, the higher one's first, and «درست‌کن» makes neither.
 * «Higher»: the lower rank, then red before yellow before blue.
 */
export const severity = (m: Msg) => (isCertainMsg(m) ? 0 : isBlue(m) ? 2 : 1);
const byPrecedence = (a: Msg, b: Msg) => rank(a) - rank(b) || severity(a) - severity(b);
/** Do `a` and `b` change the same letters of `text` to different results? Not one rule's alternatives. */
export function contradict(text: string, a: Msg, b: Msg): boolean {
    if (!a.fix || !b.fix) return false;
    // (each edit lies within its fix's range: fixes apart change different letters)
    if (!touching(a.fix.range, b.fix.range)) return false;
    if (a.ruleId === b.ruleId && a.range[0] === b.range[0] && a.range[1] === b.range[1]) return false;
    if (sameResult(text, a.fix, b.fix)) return false;
    const ea = editsOf(text, a.fix.range, a.fix.text);
    const eb = editsOf(text, b.fix.range, b.fix.text);
    const span = (e: Edit): [number, number] => [e.pos, e.pos + e.removed.length];
    return ea.some((x) =>
        eb.some((y) => {
            const [s1, e1] = span(x);
            const [s2, e2] = span(y);
            if (x.removed === y.removed && x.inserted === y.inserted && s1 === s2) return false; // the same edit
            // two insertions at one point; an insertion inside the other's letters; overlapping removals
            // (a closing «)» and a closing «]» at one point go together: «…(۱۴۵۲ میلادی» + «)]»)
            if (s1 === e1 && s2 === e2) return s1 === s2 && !(/^[()[\]{}«»]+$/.test(x.inserted) && /^[()[\]{}«»]+$/.test(y.inserted));
            // (an insertion right after the other's letters is no conflict: «300» → «۳۰۰» and «300پیکسل» → «300 پیکسل»)
            if (s1 === e1) return s2 <= s1 && s1 < e2;
            if (s2 === e2) return s1 <= s2 && s2 < e1;
            return s1 < e2 && s2 < e1;
        })
    );
}
/** Do two ranges share a letter or a point ([1, 3] and [3, 5] do)? */
const touching = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];
/** applyFix(text, f) === applyFix(text, g), comparing only the stretch they change (not two copies of the whole text). */
function sameResult(text: string, f: { range: [number, number]; text: string }, g: { range: [number, number]; text: string }): boolean {
    const lo = Math.min(f.range[0], g.range[0]);
    const hi = Math.max(f.range[1], g.range[1]);
    return text.slice(lo, f.range[0]) + f.text + text.slice(f.range[1], hi) === text.slice(lo, g.range[0]) + g.text + text.slice(g.range[1], hi);
}
/**
 * For each of `fixed`, the later ones (by index) whose fix range touches its own, in index order: the only pairs that can
 * contradict (1.6.18: every pair was compared, two copies of the whole text each, 3.6 s at 30,000 letters).
 */
function touchingLater(fixed: Msg[]): number[][] {
    const out: number[][] = fixed.map(() => []);
    const byStart = fixed.map((_, i) => i).sort((x, y) => fixed[x].fix!.range[0] - fixed[y].fix!.range[0]);
    let active: number[] = [];
    for (const i of byStart) {
        const [s, e] = fixed[i].fix!.range;
        active = active.filter((j) => fixed[j].fix!.range[1] >= s);
        for (const j of active) {
            if (touching(fixed[j].fix!.range, [s, e])) out[Math.min(i, j)].push(Math.max(i, j));
        }
        active.push(i);
    }
    for (const l of out) l.sort((x, y) => x - y);
    return out;
}
/** Every edit of `a` is one of `b`'s (b makes a's change and more: «علی‌ای» within «علی‌ای‌حال»). */
function within(text: string, a: Msg, b: Msg): boolean {
    const key = (e: Edit) => `${e.pos}|${e.removed}|${e.inserted}`;
    const eb = new Set(editsOf(text, b.fix!.range, b.fix!.text).map(key));
    return editsOf(text, a.fix!.range, a.fix!.text).every((e) => eb.has(key(e)));
}
/** Marks a report as a judgement (yellow, never in «درست‌کن») that shares its card with others. */
export type Grouped = Msg & { group?: string };
/**
 * `msgs` as the page shows them: moot and outranked contradicting reports left out, equal ones
 * grouped (`group`, the same for the reports of one card; their messages marked as judgements).
 */
export async function oneAnswerPerSpan(
    lint: Lint,
    text: string,
    msgs: Msg[],
    piece: (s: number, e: number) => [number, number] = () => [0, text.length]
): Promise<Grouped[]> {
    const fixed = msgs.filter((m) => m.fix).sort(byPrecedence);
    const drop = new Set<Msg>();
    const groupOf = new Map<Msg, string>();
    const later = touchingLater(fixed);
    for (let i = 0; i < fixed.length; i++) {
        const hi = fixed[i];
        if (drop.has(hi)) continue;
        for (const j of later[i]) {
            const lo = fixed[j];
            if (drop.has(lo) || !contradict(text, hi, lo)) continue;
            // one makes the other's change and more: the fuller one stays
            if (within(text, lo, hi)) {
                drop.add(lo);
                continue;
            }
            if (within(text, hi, lo) && rank(lo) <= rank(hi)) {
                drop.add(hi);
                break;
            }
            // moot: after the higher fix, the lower rule says nothing on those letters
            // the line around it is enough (the register is found within a line)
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
