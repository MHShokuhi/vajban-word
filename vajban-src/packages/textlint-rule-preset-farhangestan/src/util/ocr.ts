/**
 * The OCR mode (1.11.0; ocrFix 1.12.0, its spelling step 1.13.0): the words of a scanned text the checker cannot read, for a strong model to correct.
 *
 * Correcting a whole OCR text with the ordinary rules makes it worse (the rules trust the words; OCR's words are wrong in
 * ways no writer's are). This mode only lists: every word no part of the checker accounts for, and the words it knows that
 * are likelier words OCR ran together, with what they may be. Most of an OCR text is right, so what is left is short,
 * and only that goes to a model.
 *
 * The kinds, from a book of 23,000 words (بوف کور، OCR, 2026-12):
 * - broken: a word cut by a space («شرو ع» ← «شروع»، «در ختهای» ← «درختهای»، «جلور فتم» ← «جلو رفتم»);
 * - joined: words run together («ازارتباط» ← «از ارتباط»، «دادهکه» ← «داده که»), also into a word the lexicon has from its
 *   corpus, which has OCR's errors too («راکه»، «بودکه»، «درحالت»), and a space printed as a ZWNJ («حمامی‌که»، «رویش‌کشیدم»;
 *   1,800 in the book, each a word the checker knows on either side);
 * - letters: letters OCR confuses: «ث» for «ئ» or «ک» («جادوثی»، «نزدیث»), «ع/غ» («چراع»), «ة» for «ه», an «س» too
 *   many («خسودم»، «می‌تسوانستم»), a last letter lost («ترسنا» ← «ترسناک»);
 * - old: «ب» joined to a word, and words run together as books printed before the 1970s did («بدیوار»، «یکنفر»،
 *   «همینکه»، «آنوقت»): the text as written, not an OCR error;
 * - unknown: nothing found (a rare word, a name, a word OCR broke beyond guessing): what the model is for.
 *
 * Every suggestion is a guess for the model (or the reader) to judge, never a fix made: nothing here changes the text.
 */
import { verbForm } from "../rules/mi-prefix";
import { accepted, corpusBucket, spellingCheck, spokenInflection } from "./speller";
import { isKnown } from "./words";

export type OcrKind = "broken" | "joined" | "letters" | "old" | "unknown";
export type OcrSuspect = { start: number; end: number; text: string; kind: OcrKind; suggestions: string[] };

const ZWNJ = "\u200C";
const bucket = (w: string) => corpusBucket(w.replace(/\u200C/g, "")) ?? -1;
const isWord = (w: string) => w === "و" || (w.length >= 2 && accepted(w));
/**
 * After a joined «ب», a word of the lexicon or a common one, bare or with a pronoun or a plural (1.14.0): «بخیالم»،
 * «بمشتریانش»، «بکوزۀ»; not «بچکانم» (a verb), «بکدانه» (OCR's «یکدانه»).
 */
const nounAfterBe = (y: string) => {
    const base = y.replace(/ۀ$/, "ه");
    const cut = base.match(/^(.+?)(?:ها|های|هایی|هایش|هایم|هایت|ان|انش|ات|ی|م|ت|ش|مان|تان|شان)$/);
    return [base, cut?.[1] ?? ""].some((b) => b.length >= 2 && (isKnown(b) || bucket(b) >= 8));
};
/** «زخمهائی»، «موروئی»: the old «ئی» for «یی» */
const modernYe = (w: string) => w.replace(/([او])ئی/g, "$1یی");

/** Two-letter words a run-together word may hold (others: a two-letter word seen often, not «وب» or the like). */
const SHORT = new Set(["از", "با", "تا", "او", "را", "هر", "یا", "که", "نه", "در", "بر", "هم", "آن", "من", "تو", "ما", "به", "چه", "پس", "دو", "سه", "شد", "بی", "می"]);

/** Endings, never a word of their own in a run-together word. */
const ENDINGS = new Set(["تر", "ها", "ان", "ات", "ای", "ام", "اش", "ید", "ند", "یم", "ین", "ست"]);

/** Words OCR runs into the next or the last one more than any other («راکه»، «بودکه»، «درحالت»، «ومرا»). */
const GLUE = new Set(["و", "که", "را", "از", "در", "به", "تا", "یا", "بر", "با"]);
// at the start; not «بر» («برداشتم»), «تو» («تودار»), «هر» («هراز»), «ما» («مازنی»), «دو» («دواتمی»): they begin words of their own.
// The sure ones in a word the lexicon has seldom too, the others only in one it lacks («بامیان»، «اگرچه» are words)
const GLUE_START = new Set(["و", "که", "را", "از", "در", "به", "یک", "این", "آن"]);
const GLUE_START_LACKED = new Set(["تا", "یا", "با", "اما", "اگر", "او", "من", "بعد"]);
// at the end; not «هم» («بدهم»، «درهم»)
const GLUE_END = new Set(["که", "را"]);
const GLUE_END_LACKED = new Set(["و", "از", "او", "من", "ما"]);
/** Words old books ran into the next («یکنفر»، «اینهمه»، «آنروز»، «همینکه»). */
const OLD_FIRST = new Set(["یک", "این", "آن", "همین", "همان", "هیچ", "هر"]);
/** Prefixes of verbs, not words before «می» («برمی‌داشتند»، «درمی‌آمد»). */
const VERB_PREFIXES = new Set(["بر", "در", "باز", "فرو", "ور", "وا"]);
/** «به‌طوری‌که»، «همین‌که»، «چنان‌که»: «که» after a ZWNJ by rule */
const BEFORE_KEH = new Set(["بطوری", "طوری", "حالی", "درحالی", "چنان", "چنین", "همین", "همان", "این", "آن", "آنچنان"]);
/** First parts a ZWNJ follows by rule («می‌رود»، «بی‌کار»، «هم‌کلاس»). */
const PREFIXES = new Set(["می", "نمی", "بی", "هم", "نا", "کم", "پر", "خوش", "بد", "نیم", "پیش", "پس", "بین", "فرا", "ضد", "غیر", "فوق", "پان", "تک", "چند", "ریز", "درون", "برون", "ابر", "دی", "تری", "مونو", "پلی"]);
/** Second parts of compounds written with a ZWNJ («زهرآلود»، «نکبت‌بار»، «دانش‌آموز»). */
const SECONDS = new Set(["آلود", "بار", "ناک", "مند", "وار", "گاه", "گر", "گری", "ستان", "دان", "کده", "آمیز", "انگیز", "شناس", "شناسی", "نامه", "خانه", "کار", "دار", "ساز", "سازی", "پذیر", "گیر", "کش", "نما", "آموز", "پرور", "پرست", "رو", "خور", "فروش", "نشین", "زاده", "وش", "سان", "گون", "فام", "زار", "یاب", "بخش", "انداز", "شده", "نگار", "نگاری", "محور", "رود", "نشان", "پیما", "سنج", "باز", "بازی", "پوش", "خواه", "دوست", "نویس", "شکن", "کن", "زن", "ده", "رس", "ران", "گو", "یار"]);
/** Endings after a ZWNJ («کتاب‌ها»، «خانه‌ام»، «سخت‌تر»). The alternatives overlap («ها» + «ی» = «های»), so a regex
 * was exponential on long runs of them: matched by DP instead. */
const SUFFIXES = ["هایش", "هایم", "هایت", "های", "ها", "هائی", "ی", "یی", "ئی", "ای", "ام", "ات", "اش", "مان", "تان", "شان", "ایم", "اید", "اند", "ید", "یم", "ند", "ترین", "تر", "است", "ست", "گی"];
function isSuffix(s: string): boolean {
    const n = s.length;
    const ok = new Array<boolean>(n + 1).fill(false);
    ok[0] = true;
    for (let i = 0; i < n; i++) {
        if (!ok[i]) continue;
        for (const t of SUFFIXES) if (s.startsWith(t, i)) ok[i + t.length] = true;
    }
    return n > 0 && ok[n];
}

type Reading = { s: string; b: number; n: number; last: number; old: boolean; fn: boolean };

export function createOcr() {
    const fineMemo = new Map<string, boolean>();
    const pieceMemo = new Map<string, { s: string; b: number } | null>();
    const soloMemo = new Map<string, { kind: OcrKind; suggestions: string[] }>();

    /** A word the checker accounts for: the lexicon, a word with affixes, a verb, a name, a spoken form. */
    function fine(w: string): boolean {
        let r = fineMemo.get(w);
        if (r === undefined) {
            r = isWord(w) || isWord(modernYe(w)) || spokenInflection(w.replace(/\u200C/g, ""), true);
            fineMemo.set(w, r);
        }
        return r;
    }

    /** «میکشیدم» as the rules write it, «می‌کشیدم» */
    function withMi(x: string): string {
        const m = /^(ن?می)(.{3,})$/.exec(x);
        return m && verbForm(m[2]) ? m[1] + ZWNJ + m[2] : x;
    }

    /** A piece of a run-together word, with how common it is (the lexicon's bucket), or null. */
    function piece(x: string): { s: string; b: number } | null {
        if (pieceMemo.has(x)) return pieceMemo.get(x)!;
        let r: { s: string; b: number } | null = null;
        const b = bucket(x);
        if (/^[ۀءٔ]/.test(x)) r = null;
        else if (x === "و") r = { s: x, b: 20 };
        // an ending is not a word of its own («ترسنا» is not «تر سنا», «دردهارا» not «درد هارا»)
        else if (ENDINGS.has(x) || /^ها.{0,2}$/.test(x)) r = null;
        else if (x.length === 2) r = SHORT.has(x) || (b >= 11 && x[0] !== "و") ? { s: x, b: Math.max(b, 12) } : null;
        else if (x.length === 3) r = b >= 5 && isWord(x) ? { s: x, b } : null;
        else if (b >= 2 && isWord(x)) r = { s: withMi(x), b };
        // a word with affixes the lexicon does not list as such («گیسوانش»): the least likely piece
        else if (b < 0 && isWord(x)) r = { s: x, b: 1 };
        pieceMemo.set(x, r);
        return r;
    }

    /** The likeliest reading of a word as two to four words: a reading with fewer words, unless the other is far likelier. */
    const score = (r: Reading) => r.b - 5 * (r.n - 2);
    function split(w: string, depth = 3): Reading | null {
        let best: Reading | null = null;
        for (let k = 1; k < w.length; k++) {
            const x = w.slice(0, k);
            const y = w.slice(k);
            // «سرمیکشیدم» is «سر می‌کشیدم», not «سرمی کشیدم»
            if (k > 2 && x.endsWith("می") && verbForm(y)) continue;
            // «رانمیدانستم» is «را نمی‌دانستم», not «ران می‌دانستم»
            if (x.endsWith("ن") && GLUE_START.has(x.slice(0, -1)) && y.startsWith("می") && verbForm(y.slice(2))) continue;
            // «تن درمیداد» is «درمی‌داد», a verb with its prefix, as likely as «در می‌داد»
            if (VERB_PREFIXES.has(x) && /^ن?می/.test(y) && verbForm(y.replace(/^ن?می/, ""))) continue;
            let px: { s: string; b: number; old?: boolean } | null;
            // «بدیوار»: «به» joined, as old books print it; «بکنم» is a verb, not «به کنم»
            // (1.14.0) nor «بچکانم» «به چکانم»
            if (x === "ب") px = isWord(w) || verbForm(y) || !nounAfterBe(y) ? null : { s: "به", b: 15, old: true };
            else px = piece(x);
            if (!px) continue;
            // after «و» or «یا» a short word too («ولب»، «وگس»، «یاکج»); and OCR loses the space after «و» more than
            // any other, so «وزود» is «و زود» before it is «ورود»
            const after = x === "و" || x === "یا";
            const short = after && !ENDINGS.has(y) && bucket(y) >= (y.length === 2 ? 6 : 3) && isWord(y) ? { s: y, b: bucket(y) } : null;
            const one = piece(y) ?? short;
            let py: Reading | null = one ? { s: one.s, b: one.b, n: 1, last: y.length, old: false, fn: SHORT.has(one.s) || one.b >= 11 } : null;
            if (!py && depth > 1) py = split(y, depth - 1);
            if (!py) continue;
            const c: Reading = { s: `${px.s} ${py.s}`, b: Math.min(px.b, py.b) + (after ? 3 : 0), n: 1 + py.n, last: py.last, old: !!px.old && py.n === 1, fn: py.fn || x === "و" || x === "ب" || px.b >= 11 };
            if (!best || score(c) > score(best) || (score(c) === score(best) && (c.n < best.n || (c.n === best.n && c.last > best.last)))) best = c;
        }
        return best;
    }

    /** A space OCR printed as a ZWNJ («حمامی‌که»، «رویش‌کشیدم»، «این‌حالت»): two whole words no compound or ending makes one. */
    function zwnjForSpace(a: string, b: string): boolean {
        if (a.length < 2 || b.length < 2 || isSuffix(b) || !fine(a) || !fine(b)) return false;
        if (b === "که" && BEFORE_KEH.has(a)) return false;
        const j = bucket(a + b);
        // «به‌سرعت»، «دست‌به‌کار»، «بر»: with a ZWNJ in compounds
        if (["به", "بر"].includes(a) || ["به", "بر"].includes(b)) return false;
        if (GLUE.has(a) || GLUE.has(b)) return j < 10;
        // «امین‌الحسینی»; «بازپخش‌کننده»، «شبکه‌کردن»: an agent noun, an infinitive; «داده‌نگاری»، «کنترل‌گرها»
        const base = b.replace(/(?:ها|ی|ای|گی)+$/, "");
        if (PREFIXES.has(a) || SECONDS.has(b) || SECONDS.has(base) || b.startsWith("ال") || /ند(?:ه|گی|گان)$/.test(b) || /[دت]ن$/.test(b)) return false;
        return j < 0;
    }

    /** A word the checker knows that is likelier two run together («راکه»، «بودکه»، «درحالت»، «ومرا»، «کالبداو»): one the lexicon
     * lacks or has seldom (its corpus has OCR's errors too), with a glue word at one end of a common reading. */
    function hiddenJoin(x: string): { s: string; old: boolean } | null {
        if (x.length < 3) return null;
        const b = bucket(x);
        if (b >= 9) return null;
        const sp = split(x, 2);
        if (!sp || sp.old) return null;
        const ws = sp.s.split(" ");
        const first = ws[0];
        const last = ws[ws.length - 1];
        // «باو»، «بمن»: «به» written as old books did, not two words run together
        if (x.length <= 3) return null;
        // «باادب»، «باهوش»: «با» makes adjectives; only a word no adjective is made of
        if (first === "با" && !GLUE_END.has(ws[1]) && bucket(ws[1]) < 14) return null;
        const glue = (y: string) => GLUE_START.has(y) || GLUE_END.has(y) || GLUE_START_LACKED.has(y) || GLUE_END_LACKED.has(y);
        if (!(GLUE_START.has(first) || GLUE_END.has(last) || (b < 0 && (GLUE_START_LACKED.has(first) || GLUE_END_LACKED.has(last))))) return null;
        // the other words common and not short («ازلی» is not «از لی», «بهمین» not «به مین»)
        if (ws.some((y) => !glue(y) && (y.length < 3 || bucket(y) < 10))) return null;
        // «درآمد»، «درگذشت»: «در» before a verb is its prefix
        if (first === "در" && verbForm(x.slice(2))) return null;
        if (score(sp) < Math.max(b, 0) + 4) return null;
        // «یکنفر»، «همینکه»، «آنوقت»، «وقتیکه»، «آنرا»: written so before the rules of today, a word the lexicon has; not OCR's
        const old = b >= 0 && (OLD_FIRST.has(first) || (last === "که" && first.endsWith("ی")) || (last === "را" && ["آن", "این", "او"].includes(first)));
        return { s: sp.s, old };
    }

    /** Letters OCR takes one for another (their dots, their shape). */
    const GROUPS = ["ثئ", "ثک", "عغ", "جچحخ", "بپتثنی", "رزژ", "دذ", "سش", "صض", "طظ", "فق", "کگ", "هة", "یئ", "اآ"];
    const SUB = new Map<string, Set<string>>();
    for (const g of GROUPS) for (const a of g) for (const c of g) if (a !== c) (SUB.get(a) ?? SUB.set(a, new Set()).get(a)!).add(c);
    const ALPHABET = "ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیآئ";
    function* edits(w: string): Generator<string> {
        for (let i = 0; i < w.length; i++) {
            for (const c of SUB.get(w[i]) ?? []) yield w.slice(0, i) + c + w.slice(i + 1);
            // an «س» too many: OCR reads a tooth of «ب/ت/ن/ی» as one («خسودم»، «می‌تسوانستم»)
            if (w[i] === "س") yield w.slice(0, i) + w.slice(i + 1);
        }
        // the last letter lost («ترسنا»، «مضح»، «چطو»)
        for (const c of ALPHABET) yield w + c;
    }
    function letters(w: string): Array<{ s: string; b: number }> {
        // «ة» for «ه», «ۀٔ» (the mark twice)
        const plain = w.replace(/ۀٔ/g, "هٔ").replace(/ة/g, "ه");
        if (plain !== w && fine(plain)) return [{ s: plain, b: 20 }];
        const seen = new Map<string, number>();
        const consider = (c: string, cost: number) => {
            if (c.length < 2 || !isWord(c)) return;
            const b = bucket(c);
            if (b < 4) return;
            const k = b - 2 * cost;
            if ((seen.get(c) ?? -Infinity) < k) seen.set(c, k);
        };
        for (const a of edits(w)) consider(a, 1);
        if (!seen.size && w.length <= 9) for (const a of edits(w)) for (const c of edits(a)) consider(c, 2);
        return [...seen].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([s, b]) => ({ s, b }));
    }

    /** A reading's words read once more for words run together («تاآنجاکه» → «تا آنجاکه» → «تا آنجا که»). */
    const again = (r: string) => r.split(" ").map((w) => (w.length >= 3 && fine(w) && hiddenJoin(w)?.s) || w).join(" ");

    /** What a word may be: for a word the checker does not know, words run together or letters confused; for one it knows,
     * words run together only («راکه»، «حمامی‌که»). */
    function solo(w: string): { kind: OcrKind; suggestions: string[] } {
        let r = soloMemo.get(w);
        if (r) return r;
        // each part between ZWNJs that is not a word: words run together, or letters OCR confused, whichever is likelier
        let split_ = false;
        let weak = false;
        let lettered: { at: number; all: string[] } | null = null;
        let old = true;
        const parts = w.split(ZWNJ);
        // «درمی‌داد»، «برنمی‌داشت»: a verb's prefix, «می» and the verb, a ZWNJ by rule
        const prefixed = (x: string, y: string | undefined) => { const m = /^(.*?)ن?می$/.exec(x); return !!m && y !== undefined && VERB_PREFIXES.has(m[1]) && verbForm(y); };
        const read = parts.map((x, at) => {
            if (x.length < 2 || prefixed(x, parts[at + 1])) return x;
            if (fine(x)) {
                const h = hiddenJoin(x);
                // «آب‌وهوا»، «سی‌وهشتم»: «و» after a ZWNJ is a compound's
                if (!h || (at > 0 && h.s.startsWith("و "))) return x;
                split_ = true;
                old &&= h.old;
                return again(h.s);
            }
            const sp = split(x);
            const L = letters(x);
            if (sp && (!L.length || score(sp) > L[0].b)) {
                split_ = true;
                // no common word among them («از»، «را»، «مرا»، «اما»، «کرد»…): as likely one word the lexicon lacks (a term, a foreign
                // name: «فلوئوروشیمی», «نیتروباکتر») as two run together; a guess, not a finding
                weak ||= !sp.fn && score(sp) < 5;
                old &&= sp.old;
                return again(sp.s);
            }
            if (!L.length) return null;
            lettered = { at, all: L.map((l) => l.s) };
            return L[0].s;
        });
        // «بومی‌کشید»، «ظاهرمی‌سازد»: «می» run into the word before the verb it begins
        parts.forEach((x, at) => {
            const y = parts[at + 1];
            // not «قدیمی‌ترین»، «شیمی‌دان»: a word of its own, and a verb after it
            if (y === undefined || x.length < 4 || !x.endsWith("می") || bucket(x) >= 5 || isSuffix(y) || !verbForm(y)) return;
            // «درنمی‌آمد»، «برنمی‌داشت»: a verb's prefix and «نمی»
            if (x.endsWith("نمی") && VERB_PREFIXES.has(x.slice(0, -3))) return;
            const head = x.slice(0, -2);
            if (fine(head) && !VERB_PREFIXES.has(head)) {
                read[at] = `${head} می`;
                split_ = true;
                old = false;
            }
        });
        // a space OCR printed as a ZWNJ
        // (between the words as read: «وخواهم‌داشت» is «و خواهم» and «داشت»)
        const edge = (x: string | null, y: string, last: boolean) => { const ws = (x ?? y).split(" "); return last ? ws[ws.length - 1] : ws[0]; };
        const seps = parts.slice(1).map((b, at) =>
            (read[at] !== parts[at] && read[at]?.endsWith(" می")) || (read[at] === parts[at] && prefixed(parts[at], b)) ? ZWNJ : zwnjForSpace(edge(read[at], parts[at], true), edge(read[at + 1], b, false)) ? " " : ZWNJ
        );
        const spaced = seps.includes(" ");
        const join = (xs: Array<string | null>) => xs.map((x, at) => (at ? seps[at - 1] : "") + x).join("");
        const changed = read.every((x) => x !== null) && (spaced || read.some((x, at) => x !== parts[at]));
        const l = lettered as { at: number; all: string[] } | null;
        if (changed && l) {
            // the other guesses for the part whose letters were read anew
            r = { kind: "letters", suggestions: l.all.map((g) => join(read.map((x, at) => (at === l.at ? g : x)))) };
        } else if (changed && (split_ || spaced)) r = { kind: weak ? "unknown" : old && split_ && !spaced ? "old" : "joined", suggestions: [join(read)] };
        else {
            const c = spellingCheck(w);
            const sug = c && "suggestions" in c ? c.suggestions : [];
            r = { kind: sug.length && sug[0].includes(" ") ? "joined" : "unknown", suggestions: sug };
        }
        soloMemo.set(w, r);
        return r;
    }

    /** The suspect words of a text, in order. */
    function suspects(text: string): OcrSuspect[] {
        const tokens: Array<{ w: string; s: number; e: number }> = [];
        const re = /[\u0621-\u063A\u0641-\u064A\u064B-\u0652\u0654\u067E\u0686\u0698\u06A9\u06AF\u06CC\u06C0\u0640\u200C]+/g;
        for (let m; (m = re.exec(text)); ) {
            let s = m.index;
            let e = s + m[0].length;
            while (s < e && /[\u064B-\u0654\u0640\u200C]/.test(text[s])) s++;
            while (e > s && /[\u0640\u200C]/.test(text[e - 1])) e--;
            const w = text.slice(s, e).replace(/\u0640/g, "");
            // a word with a digit or a Latin letter beside it is a code, a number, a name: not read
            if (w && !/[0-9A-Za-z۰-۹٠-٩]/.test(text[s - 1] ?? "") && !/[0-9A-Za-z۰-۹٠-٩]/.test(text[e] ?? "")) tokens.push({ w, s, e });
        }
        const out: OcrSuspect[] = [];
        const used = new Set<number>();
        // a letter alone, or a word not known and not words run together: half of a word a space cut
        const cut = (w: string) => (w.length === 1 ? w !== "و" : !fine(w) && !["joined", "old"].includes(solo(w).kind));
        for (let i = 0; i + 1 < tokens.length; i++) {
            const a = tokens[i];
            const b = tokens[i + 1];
            if (text.slice(a.e, b.s) !== " " || a.w === "و" || b.w === "و") continue;
            const aCut = cut(a.w);
            const bCut = cut(b.w);
            if (!aCut && !bCut) continue;
            const both = a.w + b.w;
            const cands: Array<{ s: string; b: number }> = [];
            if (!both.includes(ZWNJ) && isWord(both) && bucket(both) >= 8) cands.push({ s: both, b: bucket(both) + 3 });
            // the space in the wrong place («جلور فتم»): only when both halves are not words, or one is a letter alone
            if ((aCut && bCut) || a.w.length === 1 || b.w.length === 1) {
                for (let k = 2; k <= both.length - 2; k++) {
                    if (k === a.w.length) continue;
                    const x = piece(both.slice(0, k));
                    const y = piece(both.slice(k));
                    if (x && y && Math.min(x.b, y.b) >= 7) cands.push({ s: `${x.s} ${y.s}`, b: Math.min(x.b, y.b) });
                }
            }
            if (!cands.length) continue;
            cands.sort((x, y) => y.b - x.b);
            out.push({ start: a.s, end: b.e, text: text.slice(a.s, b.e), kind: "broken", suggestions: [...new Set(cands.map((c) => c.s))].slice(0, 2) });
            used.add(i).add(i + 1);
            i++;
        }
        tokens.forEach((t, i) => {
            if (used.has(i) || t.w.length < 2) return;
            // «درمی‌داد»، «برنمی‌داشت»: a verb with its prefix, as the rules write it
            const ps = t.w.split(ZWNJ);
            if (ps.length === 2 && /^(?:بر|در|باز|فرو|ور|وا)ن?می$/.test(ps[0]) && verbForm(ps[1])) return;
            // «تن درمیداد»: the same with no ZWNJ (the ordinary fix puts it in); as likely as «در می‌داد»
            const pm = /^(?:بر|در|باز|فرو|ور|وا)ن?می(.{2,})$/.exec(t.w);
            if (pm && verbForm(pm[1])) return;
            const r = solo(t.w);
            // a word the checker knows: only when it is words run together
            if (fine(t.w) && r.kind !== "joined" && r.kind !== "old") return;
            out.push({ start: t.s, end: t.e, text: text.slice(t.s, t.e), kind: r.kind, suggestions: r.suggestions });
        });
        return out.sort((x, y) => x.start - y.start);
    }

    return { suspects };
}

let shared: ReturnType<typeof createOcr> | null = null;
/** The suspects of a text (the memos are kept: a book is read once, its pages one by one). */
export function ocrSuspects(text: string): OcrSuspect[] {
    shared ??= createOcr();
    return shared.suspects(text);
}
