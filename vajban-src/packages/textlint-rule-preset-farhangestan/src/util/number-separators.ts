/*
 * جداکننده‌های عدد (1.6.17)، به رسم ویکی‌پدیای فارسی (ویکی‌پدیا:نشانه‌های نگارشی) و CLDR: ممیز «٫» (U+066B)،
 * جداکنندۀ سه‌رقمی «٬» (U+066C)؛ «/» فقط برای تاریخ و کسر. دستور خط دربارۀ جداکننده چیزی نمی‌گوید و تاریخ را
 * «۳۰/۴/۸۰» می‌نویسد.
 *
 * یک «عدد» اینجا رشته‌ای از رقم‌هاست که با یک نشانۀ تکی («. , ، ٫ ٬ /») به هم وصل‌اند؛ «گروه» یعنی دقیقاً سه رقم.
 * - چند جداکنندۀ یکسان که پس از هر کدام سه رقم آمده: سه‌رقمی، همه «٬» («۱٫۲۵۰٫۰۰۰»، «1,250,000»).
 * - دو جداکنندۀ گوناگون، گروه‌های پیش از آخری سه‌رقمی: آخری ممیز، بقیه سه‌رقمی («1,250.75» ← «۱٬۲۵۰٫۷۵»).
 * - «,» یا «،» بی‌فاصله پیش از سه رقم: سه‌رقمی («۳۰۰،۰۰۰» ← «۳۰۰٬۰۰۰»).
 * - یک «.» یا «٬» پیش از تعدادی رقم جز سه: ممیز («۳.۵»، «۳٬۵» ← «۳٫۵»)؛ «,/،» پیش از یک یا دو رقم: زرد
 *   (شاید فهرست: «۸۸،۸۹»).
 * - یک جداکننده پیش از «۰۰۰»: سه‌رقمی («۳۰۰٫۰۰۰» ← «۳۰۰٬۰۰۰»)؛ عددی با بخش صحیح «۰»: اعشاری («۰.۲۵۰» ← «۰٫۲۵۰»).
 * - یک «.» یا «/» پیش از سه رقم دیگر («۳.۵۰۰»): در هر دو خوانش غلط است؛ اگر همین متن جای دیگر آن نشانه را
 *   بی‌ابهام سه‌رقمی یا ممیز به کار برده، همان؛ وگرنه قرمز با دو گزینه. «٫» پیش از سه رقم («۳٫۵۰۰») شاید ممیز
 *   درستی باشد: فقط اگر متن «٫» را جای دیگر سه‌رقمی به کار برده (صفحه‌کلید فارسی آیفون فقط «٫» دارد).
 * - یک «/» پیش از تعداد دیگری رقم («۲/۵»): کسر، دست نمی‌خورد. تاریخ («۱/۸/۹۰»، «۱۴۰۲/۰۵/۱۲») هم.
 * - به عدد بی‌جداکننده («۱۴۰۳»، «۲۵۰۰۰۰۰») جداکننده افزوده نمی‌شود.
 */

/** A number with separators (or a plain one, for the Latin-digit card), nothing number-like on either side. */
export const NUMBER_TOKEN = /(?<![0-9۰-۹٠-٩A-Za-z_\-/.,،٫٬:#%$={^+@‌])[0-9۰-۹]+(?:[.,،٫٬/][0-9۰-۹]+)*(?![0-9۰-۹٠-٩A-Za-z_\-/$}]|[.,،٫٬:][0-9۰-۹٠-٩A-Za-z])/g;

export type SepClass =
    /** a date: d/d/d */
    | { kind: "date" }
    /** right as it is (or nothing to say) */
    | { kind: "ok" }
    /** not clear enough to say anything */
    | { kind: "skip" }
    /** one right form */
    | { kind: "fix"; rule: "group" | "mixed" | "comma" | "decimal" | "thousand" | "zero"; to: string }
    /** «,/،» before one or two digits: a decimal or a list */
    | { kind: "comma"; decimal: string; list: string }
    /** a single «.» or «/» before three digits (not «000»): thousands or a decimal */
    | { kind: "amb"; mark: string; thousands: string; decimal: string }
    /** a single «٫» before three digits (not «000»): a decimal, unless the text uses «٫» for thousands */
    | { kind: "ambDecimal"; thousands: string };

const isDigits = (s: string) => /^[0-9]+$/.test(s) || /^[۰-۹]+$/.test(s);
const val = (g: string) => Number(g.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)));
const zeros = (g: string) => /^[0۰]+$/.test(g);
/** A first group that can start a grouped number: 1–3 digits, not «0» or a leading zero. */
const leads = (g: string) => g.length <= 3 && !/^[0۰]/.test(g);

/** Is d/d/d (or d-d-d) a date? The middle part a month or a day, one outer part a day or a month. */
export function isDate(parts: string[]): boolean {
    if (parts.length !== 3) return false;
    const [a, b, c] = parts;
    if (!(a.length >= 1 && a.length <= 4 && b.length >= 1 && b.length <= 2 && c.length >= 1 && c.length <= 4)) return false;
    const vb = val(b);
    if (vb < 1 || vb > 31) return false;
    const va = val(a), vc = val(c);
    // one side a year (or a two-digit one), the other a day or month
    return (va >= 1 && va <= 31) || (vc >= 1 && vc <= 31);
}

/** What the separators of a number token say, by the rules above (no context: the caller looks at the text). */
export function classify(tok: string): SepClass {
    const groups = tok.split(/[.,،٫٬/]/);
    const seps: string[] = [...(tok.match(/[.,،٫٬/]/g) ?? [])];
    if (!seps.length) return { kind: "ok" };
    if (!groups.every(isDigits)) return { kind: "skip" }; // Latin and Persian digits mixed
    const TH = "٬";
    const DEC = "٫";
    const join = (gs: string[], ss: string[]) => gs.map((g, i) => (i ? ss[i - 1] : "") + g).join("");
    const n = seps.length;
    const g0 = groups[0];
    if (seps.every((s) => s === "/")) {
        if (n === 2 && isDate(groups)) return { kind: "date" };
        if (n >= 2) {
            if (leads(g0) && groups.slice(1).every((g) => g.length === 3)) return { kind: "fix", rule: "group", to: join(groups, seps.map(() => TH)) };
            return { kind: "skip" };
        }
    }
    if (n >= 2) {
        const last = seps[n - 1];
        const earlier = seps.slice(0, -1);
        if (!leads(g0) || !groups.slice(1, -1).every((g) => g.length === 3)) return { kind: "skip" };
        const lastG = groups[n];
        if (seps.every((s) => s === seps[0])) {
            if (lastG.length !== 3) return { kind: "skip" }; // «1.6.15»، «۸۸،۸۹،۹۰»
            if (seps[0] === TH) return { kind: "ok" };
            // an IP address: four parts of at most 255, no leading zero («192.168.100.100»)
            if (seps[0] === "." && n === 3 && groups.every((g) => val(g) <= 255 && !(g.length > 1 && /^[0۰]/.test(g)))) return { kind: "skip" };
            return { kind: "fix", rule: "group", to: join(groups, seps.map(() => TH)) };
        }
        if (!earlier.every((s) => s === earlier[0])) return { kind: "skip" };
        const e = earlier[0];
        if (e === TH && last === DEC) return { kind: "ok" };
        // «٬» is never a decimal mark; «000» is never a decimal part: all of them group
        if (last === TH || (lastG.length === 3 && zeros(lastG))) {
            if (lastG.length !== 3) return { kind: "skip" };
            return { kind: "fix", rule: "group", to: join(groups, seps.map(() => TH)) };
        }
        // the known conventions: «,» groups and «.» is the decimal (and «٫/» for it), or the other way round
        // («/» last only after «٬ ٫ .»: «۱٫۲۵۰/۷۵»; after a comma it is a volume and pages: «۲۸۳،۲۹۶/۶»)
        const pairOk = ([",", "،"].includes(e) && [".", DEC].includes(last)) || (e === TH && [".", DEC, "/"].includes(last)) || ([".", DEC].includes(e) && [",", "،", "/"].includes(last));
        if (!pairOk) return { kind: "skip" };
        return { kind: "fix", rule: "mixed", to: join(groups, [...earlier.map(() => TH), DEC]) };
    }
    // one separator
    const s = seps[0];
    const g1 = groups[1];
    const three = g1.length === 3;
    const zero = g0.length === 1 && zeros(g0);
    const withSep = (c: string) => g0 + c + g1;
    if (s === TH) {
        if (three && zero) return { kind: "fix", rule: "zero", to: withSep(DEC) };
        if (three) return { kind: "ok" };
        return { kind: "fix", rule: "decimal", to: withSep(DEC) };
    }
    if (s === DEC) {
        if (three && zeros(g1) && leads(g0)) return { kind: "fix", rule: "thousand", to: withSep(TH) };
        if (three && leads(g0)) return { kind: "ambDecimal", thousands: withSep(TH) };
        return { kind: "ok" };
    }
    if (s === ".") {
        if (!three) {
            if (g0.length > 1 && /^[0۰]/.test(g0)) return { kind: "skip" }; // «05.30»: a time or a code
            return { kind: "fix", rule: "decimal", to: withSep(DEC) };
        }
        if (zero) return { kind: "fix", rule: "zero", to: withSep(DEC) };
        if (!leads(g0)) return { kind: "skip" };
        if (zeros(g1)) return { kind: "fix", rule: "thousand", to: withSep(TH) };
        return { kind: "amb", mark: s, thousands: withSep(TH), decimal: withSep(DEC) };
    }
    if (s === "," || s === "،") {
        if (three) {
            if (zero) return { kind: "comma", decimal: withSep(DEC), list: g0 + "، " + g1 };
            if (!leads(g0)) return { kind: "skip" };
            return { kind: "fix", rule: "comma", to: withSep(TH) };
        }
        if (g1.length <= 2) return { kind: "comma", decimal: withSep(DEC), list: g0 + "، " + g1 };
        return { kind: "skip" };
    }
    // s === "/": a fraction («۲/۵») stays; only three digits after it say more
    if (three && leads(g0)) {
        if (zeros(g1)) return { kind: "fix", rule: "thousand", to: withSep(TH) };
        return { kind: "amb", mark: s, thousands: withSep(TH), decimal: withSep(DEC) };
    }
    return { kind: "skip" };
}

/** What a writer uses a mark for, by the numbers of the text that say it without doubt. */
export type Evidence = Map<string, { group: string | null; decimal: string | null }>;

/** The evidence of the classified numbers of a text (`found`: each token with its class). */
export function evidenceOf(found: Array<{ tok: string; cls: SepClass }>): Evidence {
    const ev: Evidence = new Map();
    const note = (mark: string, what: "group" | "decimal", tok: string) => {
        const e = ev.get(mark) ?? { group: null, decimal: null };
        if (!e[what]) e[what] = tok;
        ev.set(mark, e);
    };
    for (const { tok, cls } of found) {
        const seps: string[] = [...(tok.match(/[.,،٫٬/]/g) ?? [])];
        if (cls.kind === "fix") {
            if (cls.rule === "group" || cls.rule === "thousand" || cls.rule === "comma") for (const s of seps) note(s, "group", tok);
            else if (cls.rule === "mixed") {
                for (const s of seps.slice(0, -1)) note(s, "group", tok);
                note(seps[seps.length - 1], "decimal", tok);
            } else note(seps[0], "decimal", tok);
        } else if (cls.kind === "ok" && seps.length === 1 && seps[0] === "٫") note("٫", "decimal", tok);
        else if (cls.kind === "ok" && seps.length === 2 && seps[1] === "٫") note("٫", "decimal", tok);
    }
    return ev;
}

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"];
const TEENS = ["ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = ["", "صد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
function below1000(n: number): string {
    const parts: string[] = [];
    if (n >= 100) parts.push(HUNDREDS[Math.floor(n / 100)]);
    const r = n % 100;
    if (r >= 10 && r < 20) parts.push(TEENS[r - 10]);
    else {
        if (r >= 20) parts.push(TENS[Math.floor(r / 10)]);
        if (r % 10) parts.push(ONES[r % 10]);
    }
    return parts.join(" و ");
}
/** A whole number below a million in Persian words: 3500 → «سه هزار و پانصد». */
export function persianWords(n: number): string {
    if (!Number.isInteger(n) || n < 0 || n >= 1e6) return "";
    if (n === 0) return "صفر";
    const th = Math.floor(n / 1000);
    const rest = n % 1000;
    const parts: string[] = [];
    if (th) parts.push(th === 1 ? "هزار" : `${below1000(th)} هزار`);
    if (rest) parts.push(below1000(rest));
    return parts.join(" و ");
}
/** The value of «۳٬۵۰۰» or «3٬500». */
export const groupedValue = (s: string) => val(s.replace(/٬/g, ""));
