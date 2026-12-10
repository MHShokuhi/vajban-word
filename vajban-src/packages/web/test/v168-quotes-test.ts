import { TextlintKernel } from "@textlint/kernel";
import { DEFAULT_SETTINGS, lintText, isAuto, Msg } from "../src/lint-setup";
const kernel = new TextlintKernel();
async function auto(t: string) {
  for (let r = 0; r < 6; r++) {
    const ms = (await lintText(kernel, t, DEFAULT_SETTINGS, false, true)).filter((m: Msg) => m.fix && isAuto(m, t));
    if (!ms.length) break;
    const fx = ms.map((m) => m.fix!).sort((a, b) => a.range[0] - b.range[0]);
    const pick: any[] = []; let end = -1;
    for (const f of fx) { if (f.range[0] < end) continue; pick.push(f); end = f.range[1]; }
    for (const f of pick.reverse()) t = t.slice(0, f.range[0]) + f.text + t.slice(f.range[1]);
  }
  return t;
}
const C: Array<[string, string]> = [
 ['او گفت "برو" و رفت.', 'او گفت «برو» و رفت.'],
 ['او گفت" برو "و رفت.', 'او گفت «برو» و رفت.'],
 ['مبنی بر اینکه" برو سؤال کن، شاید یادشون رفته" کاشف به عمل آمد.', 'مبنی بر اینکه «برو سؤال کن، شاید یادشون رفته» کاشف به عمل آمد.'],
 ['او گفت "سلام\nخوبی؟" و رفت.', 'او گفت «سلام\nخوبی؟» و رفت.'],
 ['نوشته است:\n\n"جمعی از اهالی آمدند.\nشاه فرمودند، دور کردند..".(۴)', 'نوشته است:\n\n«جمعی از اهالی آمدند.\nشاه فرمودند، دور کردند..».(۴)'],
 ['"سلام"', '«سلام»'],
 ['گفت:"سلام" و رفت.', 'گفت: «سلام» و رفت.'],
 ['گفت "سلام "', 'گفت «سلام»'],
 ['او "الف" و "ب" را گفت.', 'او «الف» و «ب» را گفت.'],
 ['او گفت "یک\nدو\nسه" و رفت.', 'او گفت «یک\nدو\nسه» و رفت.'],
 ['او "حتما" گفت.', 'او «حتماً» گفت.'],
 // 1.14.0: the tanvin typed or OCR'd as «"» becomes «اً» (hamza-tanvin), the «"» with it
 ['او گفت "برو" و حتما" بیا.', 'او گفت «برو» و حتماً بیا.'],
 ['قد ۵" بود.', 'قد ۵" بود.'],
 ['کتاب "رسا"ی دلواپسان', 'کتاب «رسا»ی دلواپسان'],
 ['«او گفت "نه" و رفت»', '«او گفت "نه" و رفت»'],
 ['title="سلام" بود', 'title="سلام" بود'],
 ['او گفت "سلام\n\nخوبی؟ و رفت.', 'او گفت "سلام\n\nخوبی؟ و رفت.'],
 ['گفت: "می‌آیم."', 'گفت: «می‌آیم.»'],
 ['"سلام"، گفت.', '«سلام»، گفت.'],
 ['او ("سلام") گفت.', 'او («سلام») گفت.'],
 ['اینکه"برو"کاشف', 'اینکه «برو» کاشف'],
 ['او گفت " برو " و رفت.', 'او گفت «برو» و رفت.'],
 ['حتما" می‌آیم.', 'حتماً می‌آیم.'],
 ['امیدوارم سال "نو"یی داشته باشید.', 'امیدوارم سال «نو»یی داشته باشید.'],
 ['او گفت «سلام\nخوبی؟" و رفت.', 'او گفت «سلام\nخوبی؟» و رفت.'],
 ['او گفت «سلام\nخوبی؟» و رفت.', 'او گفت «سلام\nخوبی؟» و رفت.'],
 ['گرما را توضیح دهیم."دانشجو ادامه داد: "و تاریکی؟', 'گرما را توضیح دهیم."دانشجو ادامه داد: "و تاریکی؟'],
];
// 1.6.8: straight double quotes, every shape (the owner reported three in a row)
describe("v168 quotes", () => { for (const [i, o] of C) it(JSON.stringify(i), async () => { const r = await auto(i); if (r !== o) throw new Error("got " + JSON.stringify(r)); }); });
