/**
 * «تو» run into the next word (1.6.15, the owner: «اگر این ۴۰ تومنو داده بودند»، «این دو تومنیا رو بده من»، «این دو تومنی
 * رو بگیر»): a token such as «تومنو» may be «تو» + «منو» (in me) or a known or bank word + an ending: «تومن» + the spoken
 * «را» («و»), «تومن» + «ی»، «تومنی» + «ا». With an ending that is right as written («ی»، «یا»، «ا/ها»، a pronoun) the token is
 * a correct word: no card. With «و» the word reading is «تومن رو», offered next to «تو منو», first after a number or
 * before a verb. Used by spoken-spelling and spelling; never a red card.
 */
import { isKnown } from "./words";
import { inBank } from "./colloquial-bank";
import { verbForm, isPresentStem } from "../rules/mi-prefix";
import { isFiniteVerb } from "./ezafe-model";
import { tail1 } from "./tail";

const OK_ENDINGS = ["هایی", "های", "ها", "یای", "یا", "ای", "ی", "ا", "مون", "تون", "شون", "مان", "تان", "شان", "م", "ت", "ش"];
const NUMBER = /^(?:[0-9۰-۹][0-9۰-۹٫,٬.]*|یک|یه|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه|ده|یازده|دوازده|بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود|صد|دویست|سیصد|پونصد|پانصد|هزار|میلیون|میلیارد|چند|چن)$/;
const word = (w: string) => w.length >= 3 && (isKnown(w) || inBank(w));
/** A verb next, written or spoken: «داده»، «بده»، «بگیر»، «می‌دم». */
function verbLike(w: string): boolean {
    if (!w) return false;
    if (verbForm(w) !== null || isFiniteVerb(w) || /^ن?می/.test(w)) return true;
    if (/ه$/.test(w) && verbForm(w.slice(0, -1) + "م") !== null) return true; // «داده»: a past participle
    const m = w.match(/^[بن](.+?)(?:م|ی|ه|یم|ین|ید|ن|ند)?$/);
    return !!m && (isPresentStem(m[1]) || /^(?:د|ر|ذار|گیر|خر|کن|زن|بر|گ|خور|خواب)$/.test(m[1]));
}

export type ToJoined = { none: true } | { none: false; word: string; first: string; second: string };

/** `split`: «تو منو» (the «تو» reading). null: the token is no word + ending. */
export function toJoined(token: string, split: string, input: string, index: number): ToJoined | null {
    if (!token.startsWith("تو")) return null;
    if (inBank(token) || isKnown(token)) return { none: true };
    if (token.endsWith("و") && word(token.slice(0, -1))) {
        const w = token.slice(0, -1);
        const ra = w + " رو";
        const prev = tail1(input, index, /\s/, /\S/).match(/(\S+)\s+$/)?.[1] ?? "";
        const next = input.slice(index + token.length).match(/^\s+([\p{L}‌]+)/u)?.[1] ?? "";
        return NUMBER.test(prev) || verbLike(next) ? { none: false, word: w, first: ra, second: split } : { none: false, word: w, first: split, second: ra };
    }
    for (const e of OK_ENDINGS) if (token.endsWith(e) && word(token.slice(0, -e.length))) return { none: true };
    return null;
}
