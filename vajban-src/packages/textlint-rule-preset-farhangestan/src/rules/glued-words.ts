/*
 * کلمه‌های چسبیده، کشیدهٔ چسبیده و کلمهٔ شکسته (۱.۱۶.۰)
 *
 * این پرونده قاعدهٔ جدا نیست؛ غلط‌یاب (spelling.ts) از آن می‌پرسد. هر سه دسته از ۴۲٬۵۱۶ غلطِ
 * داوری‌شدهٔ کتاب‌های OCR (jibibook) پیدا شد که واج‌بان ۱.۱۵.۰ به ۸۰٪ آن‌ها هیچ کارتی نمی‌داد:
 *
 * - حرف اضافه یا ربطِ چسبیده به کلمهٔ بعد: «بمن» ← «به من»، «ودانشجویان» ← «و دانشجویان»،
 *   «ازیک» ← «از یک»، «به‌او» ← «به او»، و «را» چسبیده به کلمهٔ قبل: «پدررا» ← «پدر را».
 *   دستور خط: «به» (ص ۳۸)، حروف اضافهٔ ساده (ص ۶۹)، «را» (ص ۳۳).
 * - کشیده‌ای که از خط تیره مانده و به آغاز یا پایان کلمه چسبیده: «کردـ»، «ـمن».
 * - کلمه‌ای که فاصله دو تکه‌اش کرده: «کتا بخانه» ← «کتابخانه».
 *
 * هر سه قرمزند، اما با دکمه، و «درست‌کن» آن‌ها را عوض نمی‌کند (choice): درستیِ کلمه قطعی است،
 * شکل درست گاهی دوتاست («باسلام»: «با سلام» یا «به اسلام»).
 */
import { ZWNJ } from "../util/persian";
import { corpusBucket, inLexicon } from "../util/speller";
import { isKnown, isDictionaryWord, BOOK_JOINED, FARHANG } from "../util/words";
import { isSpokenStem } from "../util/colloquial";
import { verbForm, PRESENT, PAST } from "./mi-prefix";
import { BE_ZWNJ, commonNoun, WAW_NOT } from "./word-spacing";

const bucket = (w: string): number => corpusBucket(w) ?? -1;
const known = (w: string): boolean => isKnown(w) || isDictionaryWord(w) || BOOK_JOINED.has(w);

/** Pronouns, demonstratives and determiners: after a glued preposition they are never part of one word. */
export const GLUED_PRONOUNS = new Set(
    "من تو او ما شما ایشان آنها آن‌ها اینها این‌ها آن این وی خود خودش خودم خودت خودمان خودشان همه همین همان هیچ هر یک یکی کسی چیزی جایی آنجا اینجا چه کدام اینکه آنکه کجا تمام".split(" ")
);
const POSSESSIVE = ["مان", "تان", "شان", "م", "ت", "ش"];
const PRONOUN_ENDINGS = ["مان", "شان", "تان", "ام", "ات", "اش", "یم", "یت", "یش", "م", "ت", "ش"];

/** A verb or a verb stem: «دارم»، «فهم»، «نشسته»، «ببرش»؛ with `infinitive`, also «رفتن». */
function verbish(r: string, infinitive = false, spokenEndings = false): boolean {
    if (verbForm(r) || (/^ن?می/.test(r) && verbForm(r.replace(/^ن?می‌?/, ""))) || PRESENT.has(r)) return true;
    for (const e of ["ش", "م", "ت", "شان", "مان", "تان", "ید", "یم", "ند", "د", "ی", ...(spokenEndings ? ["ه", "ین", "ن"] : [])]) {
        if (r.endsWith(e) && PRESENT.has(r.slice(0, -e.length))) return true;
    }
    for (const e of ["ه", "ه‌اند", "ه‌است", "ه‌ای", "ه‌ام", ...(infinitive ? ["ن", "نی"] : [])]) {
        if (r.endsWith(e) && PAST.has(r.slice(0, -e.length))) return true;
    }
    return false;
}
/** «ب» + a verb stem or form: «ببخش»، «بگیرد» (the caller decides by what is around it). */
export const beVerb = (w: string): boolean => /^ب[^ه]/.test(w) && verbish(w.slice(1));
const isVerb = (w: string): boolean => !!verbForm(w) || (/^ن?می/.test(w) && !!verbForm(w.replace(/^ن?می‌?/, "")));
const isInfinitive = (r: string): boolean => /ن$/.test(r) && PAST.has(r.slice(0, -1));

/** «به» before a noun: a ZWNJ for the book's adverbs and compound prepositions («به‌ندرت»)، else a space. */
const afterBe = (r: string): string => (BE_ZWNJ.has(r) ? "به" + ZWNJ + r : "به " + r);

// «که» only before a pronoun or a function word (AFTER_KE): it starts names («کهمرد»، «کهریز»)
const PREFIXES = ["از", "با", "بر", "تا", "که", "ب", "و", "هر", "برای", "توی"];
/** Function words that never follow a preposition: «بنیز» (poetry) is no «به نیز». */
const NOT_AFTER = new Set(["نیز", "هم", "را", "که", "یا", "اما", "اگر", "پس", "چون"]);
/** The rest must be at least this frequent in Wikipedia (log2 bucket). 1.16.0: lowered from 10 for «ب» and «و»
 * («بدهات»، «ببهانۀ»، «وننه»: 5,390 judged wrong, none right). */
// («هر»: 1.19.0 review, «هرروز»: a frequent common noun only, and a guess: the book joins «هرچه»، «هرگز»، «هرکدام»)
const MIN_REST: Record<string, number> = { از: 8, با: 8, بر: 10, تا: 12, که: 10, ب: 6, و: 6, هر: 10, برای: 99, توی: 10 };
// («توی»: a frequent common noun, a guess, «تویخانه»; «برای»: a pronoun only, «برایمن» is «برای من», not «بر» + «ایمن»; 1.19.0 review)

/**
 * `weak`: the rest is no pronoun, no common noun and not in the Academy's dictionary («باباکو»: «باکو»): a name
 * glued this way comes back in its text, so the caller drops it when the word recurs.
 */
export type Glued = { to: string; others: string[]; weak: boolean; guess: boolean };

/** After «که» glued to the next word: pronouns and function words only («کهمن»، «کهاگر»)؛ «کهمرد»، «کهریز» are names. */
const AFTER_KE = new Set([...GLUED_PRONOUNS, "اگر", "چرا", "باز", "چون", "تا", "از", "به", "در", "با", "هر", "خدا", "او", "ما"]);

/**
 * A preposition or conjunction run into the next word, or «را» into the word before it (1.16.0). Measured on the
 * 22,446 judged words of the OCR books. Red where the joined form had next to no right reading; a guess (yellow,
 * `guess`) where it had a few: «به‌» + a noun («به‌خانه»: 4,894 wrong, 277 the book's compound adverbs «به‌سلامت»)،
 * «ب» + what looks like a verb («بمردم»: 316 wrong, 70 the verb «بفهم»)، a known part before a ZWNJ («بیک‌بار»: 746
 * wrong, 71 right). The owner's choice (12-09): the groups with next to no exceptions red, these three yellow.
 */
export function gluedWord(w: string, spokenSentence = false): Glued | null {
    if (known(w) || /[يك]/.test(w) || WAW_NOT.has(w)) return null;
    // a word in «ه» with the «ی» of the ezafe or of one («بار و بنهی»): the ezafe rules', not «به نهی» (1.19.0 review)
    if (/هی$/.test(w) && known(w.slice(0, -1))) return null;
    // a word seen often in Wikipedia is a word, not two («برایمان»، «بارها»)
    // (1.23.0, the long-text test: but the old joined «ب» is in Wikipedia too, in every quoted old text: «باو»، «باین»،
    // «بدست»، «برنگ»، «بدور» are in no dictionary, and what follows the «ب» is a pronoun, or a common noun far more frequent
    // than the joined form; of the 113 such forms of the Wikipedia list the ones left out are verbs («ببرد») and
    // two-letter rests («بوی»، «بنو»). The noun ones a guess: «بسنت» may be a name.)
    let old = false;
    if (bucket(w) > 4) {
        const r = w.slice(1);
        // (not «بوی»: «بو» with the ezafe)
        const pron = GLUED_PRONOUNS.has(r) && r !== "هر" && r !== "یک" && bucket(w) <= 8 && !(w.endsWith("ی") && known(w.slice(0, -1)));
        if (!/^ب[^ه]/.test(w) || !(pron || (r.length >= 3 && commonNoun(r) && bucket(r) >= 12 && bucket(r) >= bucket(w) + 3 && !verbish(r) && !isVerb(w)))) return null;
        old = !pron;
    }
    // spoken «به/با» + a pronoun: «بهمون»، «بهت»، «باهات»
    if (/^(?:به|باها?|از)(?:م|ت|ش|مون|تون|شون|ات|اش|ام|ون)$/.test(w)) return null;
    // the plural of a two-letter word: «برها» (groups)
    if (/ها$/.test(w) && w.length <= 4 && known(w.slice(0, -2))) return null;
    let guess = old;
    // a known part before a ZWNJ («بیک‌بار»، but «بازی‌ست»، «باده‌ها»): a guess
    if (w.includes(ZWNJ) && !w.startsWith("به" + ZWNJ) && known(w.split(ZWNJ)[0])) guess = true;
    // a frequent word with a pronoun ending: «برایمان»، «ازشان»، «بعدم»
    for (const e of PRONOUN_ENDINGS) {
        const s = w.slice(0, -e.length);
        if (w.endsWith(e) && !BE_ZWNJ.has(w.slice(1)) && s.length >= 2 && known(s) && bucket(s) >= 10) return null;
    }
    // a hamza left out: «تاملی» is «تأملی»، not «تا ملی»
    if (/^.?ا/.test(w)) {
        const h = w.replace(/^(.?)ا/, "$1أ");
        if (bucket(h) >= 8 || bucket(h.replace(/ی$/, "")) >= 8) return null;
    }
    // «ب» + a verb is the verb («برسان»، «بفهم»، «بنشسته»)، also spoken («بخونی»): a guess, never in a spoken sentence
    if (/^ب[^ه]/.test(w) && !GLUED_PRONOUNS.has(w.slice(1)) && !commonNoun(w.slice(1))) {
        if (isSpokenStem(w.slice(1)) || isSpokenStem(w.slice(1).replace(/(ی|م|ه|ن|یم|ید|ین)$/, ""))) return null;
        // only when the rest is also a noun («بمردم»، «بگردش»)؛ «بدارم»، «بزیست» are the verb alone
        if (verbish(w.slice(1))) {
            // (1.19.0 review: and a noun of some weight, «پاش» of «بریز و بپاش» is no «به پاش»)
            if (spokenSentence || !commonNoun(w.slice(1)) || bucket(w.slice(1)) < 9) return null;
            guess = true;
        }
    }
    // «به‌» with a ZWNJ: red before a pronoun; before a noun a guess (the book's compound adverbs look the same)
    if (w.startsWith("به" + ZWNJ)) {
        const r = w.slice(3);
        if (GLUED_PRONOUNS.has(r)) return { to: "به " + r, others: [], weak: false, guess: false };
        if (!r.includes(ZWNJ) && commonNoun(r) && bucket(r) >= 10) return { to: afterBe(r), others: [], weak: false, guess: true };
        return null;
    }
    // a conjunction with «که» written as one word: «بسکه»، «چنانکه»، «همینکه» (not «به سکه»)
    if (/^(بس|چنان|همین|آن|این|چون|بل|چنین)که$/.test(w)) return null;
    const found: { to: string; score: number; weak: boolean; guess: boolean }[] = [];
    for (const p of PREFIXES) {
        if (!w.startsWith(p)) continue;
        // a whole «به» glued («بهیچ»، «بهمراهی»): «به» + the rest
        const full = p === "ب" && w.startsWith("به") && !w.startsWith("به" + ZWNJ);
        const r = w.slice(full ? 2 : p.length);
        if (r.length < 2 || r.startsWith(ZWNJ)) continue;
        if (p === "ب" && r.startsWith("ه") && !full) continue;
        if (full && !(GLUED_PRONOUNS.has(r) || (known(r) && bucket(r) >= 10))) continue;
        const mi = /^ن?می/.test(r) && isVerb(r);
        let br = bucket(r);
        // «بدستم»، «بسرش»: a frequent common noun with a pronoun ending counts as the noun does (1.23.0)
        // (1.24.0: after «با» and «از» too: «بادوستم»، «ازدستش»)
        if ((p === "ب" && !full) || p === "با" || p === "از") {
            for (const e of POSSESSIVE) {
                const stem = r.slice(0, -e.length);
                if (r.endsWith(e) && stem.length >= 2 && commonNoun(stem) && bucket(stem) >= 12) br = Math.max(br, bucket(stem) - 3);
            }
        }
        if (!(br >= MIN_REST[p] || GLUED_PRONOUNS.has(r) || (p === "و" && mi && br >= 6))) continue;
        if (p === "که" && !AFTER_KE.has(r)) continue;
        // a two-letter rest: a known frequent word («بحد»، «بآب»، «بصد»، «بکف»)
        if (r.length < 3 && !GLUED_PRONOUNS.has(r) && !(known(r) && br >= 10)) continue;
        if (POSSESSIVE.includes(r) || /^(ا?مان|ا?شان|ا?تان|اش|ام|ات)$/.test(r)) continue;
        if ((p === "و" || p === "ب") && r.startsWith("ال")) continue; // «والله»، «والسلام»، «بالحق»
        if (/^(است|هست|نیست|بود|شد)$/.test(r) && p !== "و" && p !== "که") continue;
        if (p !== "و" && p !== "که" && NOT_AFTER.has(r)) continue;
        if (p === "بر" && w.startsWith("برای") && GLUED_PRONOUNS.has(w.slice(4))) continue;
        if (p === "بر" && verbish(r, true, true)) continue; // «برگیر»، «بررفتن»، «برانگیزه»: «بر» is the verb's prefix
        // a rest less frequent in Wikipedia: a guess (on Wikipedia and the blogs about half of these were names or
        // other words: «وفیات»، «برویس»، «بکاریا»، «بسار» for «بسیار»)
        let maybe = guess || (br < 10 && !GLUED_PRONOUNS.has(r) && !mi);
        if (p === "هر" || p === "توی") {
            if (!commonNoun(r) || r.includes(ZWNJ)) continue;
            maybe = true;
        }
        if (p === "ب" && !full) {
            if (spokenSentence && !GLUED_PRONOUNS.has(r)) continue; // «بشور» (wash) in a spoken sentence
            if (/^(بر|در|ور|فرو|فرا|باز)/.test(w) && verbish(w.replace(/^(بر|در|ور|فرو|فرا|باز)/, ""), true)) continue; // «برشد»
            if (!isInfinitive(r) && (verbish(r) || isVerb(w))) {
                if (spokenSentence || !commonNoun(r) || br < 9) continue;
                maybe = true;
            }
        }
        if (p === "و" && !mi && isVerb(w)) continue;
        const rest = mi ? r.replace(/^(ن?می)‌?/, "$1" + ZWNJ) : r;
        // «بهمین»، «بهمه»: the «ه» of «به» is also the first letter of the word («به همین»، «به همه»)
        if (full && known("ه" + r) && bucket("ه" + r) >= br) {
            found.push({ to: afterBe("ه" + r), score: bucket("ه" + r), weak: false, guess: maybe });
            continue;
        }
        // a form Wikipedia has, the rest no common noun, no pronoun and in no dictionary: a term («براکی‌سفالی»), not «به راکی» (1.23.0)
        if (p === "ب" && !full && bucket(w) >= 3 && !(GLUED_PRONOUNS.has(r) || mi || commonNoun(r) || r in FARHANG || known(r) || (r.endsWith("ی") && commonNoun(r.slice(0, -1))))) continue;
        found.push({ to: p === "ب" ? afterBe(r) : p + " " + rest, score: GLUED_PRONOUNS.has(r) ? 20 : br, weak: !(GLUED_PRONOUNS.has(r) || mi || commonNoun(r) || r in FARHANG), guess: maybe });
    }
    // «را» run into the word before it: «خدارا»، «سررا»، «عثمانی‌را»; only after a known word («یانگرا»، «کامارا» are names)
    if (w.endsWith("را") && w.length >= 4) {
        const s = w.slice(0, -2).replace(/‌$/, "");
        if (s.length >= 2 && bucket(s) >= 8 && !isVerb(s) && (known(s) || commonNoun(s) || GLUED_PRONOUNS.has(s))) {
            const sure = bucket(s) >= 10 && (commonNoun(s) || s in FARHANG || GLUED_PRONOUNS.has(s));
            found.push({ to: s + " را", score: bucket(s), weak: !sure, guess: guess || !sure });
        }
    }
    if (!found.length) return null;
    found.sort((a, b) => Number(a.guess) - Number(b.guess) || b.score - a.score);
    // «باسلام»: «با سلام» first, then «به اسلام» (both are read from the same letters)
    const ba = found.findIndex((f) => f.to.startsWith("با "));
    if (ba > 0 && found[0].to.startsWith("به ا") && found[0].to.slice(4) === found[ba].to.slice(3)) {
        const [f] = found.splice(ba, 1);
        found.unshift({ ...f, guess: found[0].guess });
    }
    const all = [...new Set(found.map((f) => f.to))];
    return { to: all[0], others: all.slice(1), weak: found[0].weak, guess: found.every((f) => f.guess) };
}

/**
 * Two pieces of one word split by a space (OCR): «کتا بخانه» → «کتابخانه»، «بدرو ازه» → «به دروازه».
 * One piece at least is no word anywhere, and the whole is a frequent one.
 */
export function brokenWord(a: string, b: string): string | null {
    // a piece is no word: in none of the dictionaries, and rare in Wikipedia (Lilak holds odd pieces like «کتا»، «نکه»)
    const rare = (x: string) => !known(x) && bucket(x) <= 5;
    if (!rare(a) && !rare(b)) return null;
    const low = Math.max(rare(a) ? bucket(a) : -1, rare(b) ? bucket(b) : -1);
    for (const whole of [a + b, a + ZWNJ + b]) {
        // not «واژ ههاي» → «واژههاي» (Arabic letters, and «ه» + «ه» needs a ZWNJ: «واژه‌های»)
        if (/[يك]/.test(whole) || (a.endsWith("ه") && b.startsWith("ه"))) continue;
        if (bucket(whole) >= 10 && bucket(whole) >= low + 6) return whole;
    }
    // «بدرو ازه»: a «ب» glued in front of the joined word
    const joined = a + b;
    if (joined.startsWith("ب") && !joined.startsWith("به") && bucket(joined.slice(1)) >= 10 && !verbish(joined.slice(1))) return afterBe(joined.slice(1));
    return null;
}
