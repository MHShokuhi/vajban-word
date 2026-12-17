# واج‌بان (vajban)

<div dir="rtl">

**واج‌بان، نگهبان سخن:** بررسی و اصلاح املای فارسی بر پایهٔ **دستور خطّ فارسی** و **فرهنگ املایی** فرهنگستان زبان و ادب فارسی. این بسته موتور همان سایت [vajban.com](https://vajban.com) است، برای Node.js: همان قاعده‌ها، همان رنگ‌ها (قرمز، زرد، آبی)، همان پیام‌های فارسی و همان «درست‌کن». نسخهٔ بسته همیشه با نسخهٔ سایت یکی است.

- **غلط قطعی** (قرمز): کتاب می‌گوید غلط است، مثل «ي» عربی، «کتاب ها» با فاصله، «با این وجود».
- **شاید غلط** (زرد): نویسنده تصمیم می‌گیرد، مثل حدس مدل آماری یا غلط تایپی احتمالی.
- **پیشنهاد** (آبی): غلط نیست، توصیه است.

**حریم خصوصی:** همه‌چیز روی دستگاه خودتان اجرا می‌شود. متن به هیچ جا فرستاده نمی‌شود و بسته به شبکه وصل نمی‌شود.

## نصب

```sh
npm install vajban
```

نیازمند Node.js ۲۲ یا بالاتر است. بسته هیچ وابستگی‌ای ندارد.

## استفاده در کد

</div>

```js
import { check, fix } from "vajban"; // یا: const { check, fix } = require("vajban");

const issues = await check("او ميرود و کتاب ها را مي خواند.");
```

<div dir="rtl">

خروجی (بخشی از آن):

</div>

```json
[
  {
    "start": 3,
    "end": 8,
    "text": "ميرود",
    "severity": "error",
    "message": "«ي» حرف عربی است؛ باید «ی» فارسی نوشته شود",
    "rule": "normalize-characters",
    "source": "دستور خط، جدول‌های ۱ و ۲ (نشانه‌های خط فارسی)، ص ۲۹–۳۳",
    "replacements": ["میرود"],
    "auto": true
  },
  {
    "start": 11,
    "end": 18,
    "text": "کتاب ها",
    "severity": "error",
    "message": "«ها»ی جمع با فاصلۀ کامل نوشته نمی‌شود",
    "rule": "plural-ha",
    "source": "دستور خط، «ها (نشانۀ جمع)»، ص ۴۰",
    "replacements": ["کتاب‌ها"],
    "auto": true
  }
]
```

```js
const { text } = await fix("او ميرود و کتاب ها را مي خواند. با این وجود خسته ام.");
// "او می‌رود و کتاب‌ها را می‌خواند. باوجوداین خسته‌ام."

await fix("او ميرود و کتاب ها را مي خواند. با این وجود خسته ام.", { level: "auto" });
// { text: "او می‌رود و کتاب‌ها را می‌خواند. با این وجود خسته ام.", applied: [...] }
```

<div dir="rtl">

- `check(text, options?)` همهٔ کارت‌های سایت را برمی‌گرداند. `auto: true` یعنی سایت این یکی را بی‌پرسش (با «اصلاح خودکار») درست می‌کند.
- `fix(text, options?)` همان کاری را می‌کند که «درست‌کن» سایت بعد از چسباندن متن: اصلاح‌های خودکار تایپی و سپس همهٔ غلط‌های قطعی. هیچ‌وقت کارت زرد یا آبی، و هیچ‌وقت کارتی را که دو جواب دارد، اعمال نمی‌کند. با `level: "auto"` فقط اصلاح‌های خودکار تایپی.
- `ocr(text)` برای متن OCR: فقط کلمه‌های مشکوک، هرکدام با دسته و حدسی برای درستش ([متن OCR](#متن-ocr-کتاب-و-صفحهٔ-اسکن‌شده) را ببینید). متن را تغییر نمی‌دهد.
- `ocrFix(text, { kinds?, loose?, spelling? })` برای متن OCR: با احتیاط فاصله‌های مطمئن (چسبیده و شکسته) را درست می‌کند، بعد املا را مثل «درست‌کن» سایت (بی قاعده‌های ویرایش زبانی)، و بقیه را جدا برمی‌گرداند: `{ text, applied, spelling, skipped }`.
- `ready()` اختیاری است: قاعده‌ها و واژه‌نامه را از پیش بار می‌کند (کمتر از یک ثانیه).

## خط فرمان

</div>

```sh
npx vajban notes.txt          # بررسی
npx vajban --fix notes.txt    # «درست‌کن»، در خود فایل
cat notes.txt | npx vajban    # از ورودی استاندارد
```

```text
notes.txt
  1:4   error      normalize-characters  ميرود → میرود
        «ی» عربی ← «ی» فارسی
        «ي» حرف عربی است؛ باید «ی» فارسی نوشته شود
        دستور خط، جدول‌های ۱ و ۲ (نشانه‌های خط فارسی)، ص ۲۹–۳۳
  1:12  error      plural-ha             کتاب ها → کتاب‌ها
        «ها»ی جمع با فاصلۀ کامل نوشته نمی‌شود
        دستور خط، «ها (نشانۀ جمع)»، ص ۴۰
  1:23  error      normalize-characters  مي → می
        «ی» عربی ← «ی» فارسی
        «ي» حرف عربی است؛ باید «ی» فارسی نوشته شود
        دستور خط، جدول‌های ۱ و ۲ (نشانه‌های خط فارسی)، ص ۲۹–۳۳
  2:1   error      phrases               با این وجود → باوجوداین
        «با این وجود» نادرست است؛ «باوجوداین»، «با این همه» یا «با این وصف»
        نگارش و ویرایش، احمد سمیعی گیلانی، ص ۱۵۵
  2:18  error      copula-attachment     خسته ام → خسته‌ام
        «ام» پس از «ه»ی غیرملفوظ با نیم‌فاصله نوشته می‌شود: «خسته‌ام»
        دستور خط، «مجموعۀ ام، ای، است، ایم، اید، اند»، ص ۴۲

5 errors, 0 warnings, 0 suggestions
```

<div dir="rtl">

اگر غلط قطعی پیدا شود، کد خروج ۱ است (برای CI). همهٔ گزینه‌ها: `npx vajban --help`.

## متن OCR (کتاب و صفحهٔ اسکن‌شده)

اصلاح کل متن OCR با قاعده‌های معمولی کار را خراب‌تر می‌کند، چون قاعده‌ها به کلمه‌ها اعتماد می‌کنند و کلمه‌های OCR جور دیگری غلط‌اند. حالت `--ocr` چیزی را عوض نمی‌کند. فقط کلمه‌هایی را فهرست می‌کند که هیچ بخشی از واج‌بان آن‌ها را نمی‌شناسد، و کلمه‌های آشنایی که به احتمال زیاد دو کلمهٔ چسبیده‌اند («راکه»)، با چند کلمهٔ پیش و پس از آن‌ها و حدسی برای درستشان. بیشتر متن OCR درست است، پس فهرست کوتاه است و می‌شود فقط همین‌ها را برای یک مدل قوی فرستاد.

</div>

```sh
npx vajban --ocr book.txt                       # فهرست کلمه‌های مشکوک
npx vajban --ocr --json book.txt                # همراه با متن اطراف، برای فرستادن به مدل
npx vajban --ocr --kinds broken,letters,unknown book.txt
npx vajban --ocr --fix book.txt                 # اصلاح مطمئن‌ها و غلط‌های قطعی املا، در خود فایل؛ و فهرست بقیه
npx vajban --ocr --fix --level auto book.txt    # فقط اصلاح‌های خودکارِ املا، نه همهٔ غلط‌های قطعی
npx vajban --ocr --fix --stdout book.txt > book.fixed.txt
npx vajban --ocr --fix --keep-spelling book.txt # فقط غلط‌های OCR؛ املای چاپ دست نمی‌خورد
npx vajban --ocr --fix --keep-print book.txt    # کتاب قدیمی همان‌طور که چاپ شده؛ فقط فاصله‌هایی که ظاهر کلمه را عوض نمی‌کنند
```

```text
book.txt
  1:50  joined   راکه → را که
        چسبیده: …یکی از این پیش آمدها می‌پردازم، آنچه راکه ازارتباط وقایع در نظرم مانده بنویسم.…
  1:55  joined   ازارتباط → از ارتباط
        چسبیده: …از این پیش آمدها می‌پردازم، آنچه راکه ازارتباط وقایع در نظرم مانده بنویسم. ولی…
  2:5   joined   یادگارچشمهای → یادگار چشمهای
        چسبیده: …وقایع در نظرم مانده بنویسم. ولی یادگارچشمهای جادوثی یا شرارهٔ کشندهٔ چشمهایش در…
  2:18  letters  جادوثی → جادویی
        حرف: …در نظرم مانده بنویسم. ولی یادگارچشمهای جادوثی یا شرارهٔ کشندهٔ چشمهایش در زندگی من…
  3:29  broken   شرو ع → شروع
        شکسته: …من ماند. بعضی هستند که از بیست سالگی شرو ع بجان کندن می‌کنند.…

5 suspect words: 1 broken, 3 joined, 1 letters
```

<div dir="rtl">

پنج دسته:

- `broken` (شکسته): کلمه‌ای که فاصله وسطش افتاده: «شرو ع» ← «شروع»، «جلور فتم» ← «جلو رفتم»؛
- `joined` (چسبیده): کلمه‌هایی که فاصلهٔ بینشان افتاده: «ازارتباط» ← «از ارتباط»، «راکه» ← «را که»؛ یا به جای فاصله نیم‌فاصله گرفته‌اند: «حمامی‌که» ← «حمامی که»؛
- `letters` (حرف): حرف‌هایی که OCR با هم اشتباه می‌گیرد («جادوثی» ← «جادویی»، «چراع» ← «چراغ»)، «س» اضافه («خسودم» ← «خودم») و حرف آخرِ افتاده («ترسنا» ← «ترسناک»)؛
- `old` (املای قدیم): «ب» چسبیده و کلمه‌های چسبیده، آن‌طور که کتاب‌های چاپ قدیم می‌نوشتند («بدیوار»، «یکنفر»): احتمالاً غلط OCR نیست؛
- `unknown` (ناشناخته): چیزی پیدا نشد؛ کلمهٔ نادر، نام، یا کلمه‌ای که OCR بیش از حد خرابش کرده. کار مدل همین‌جاست.

پیشنهادها حدس‌اند و باید در متن سنجیده شوند. در کد: `await ocr(text)`، و در MCP ابزار `find_ocr_errors`.

### اصلاح خودکار بعد از OCR (برای پروژه‌ای که کتاب OCR و منتشر می‌کند)

`--ocr --fix` (و در کد `ocrFix`) از دو دستهٔ مطمئن، `joined` و `broken`، فقط پیشنهادی را در متن می‌گذارد که (۱) تنها حدسِ آن کلمه باشد، (۲) فقط فاصله و نیم‌فاصله را جابه‌جا کند و حرفی را عوض نکند، و (۳) دو حرفِ به‌هم‌چسبیده را از هم جدا نکند. OCR فاصله را جایی گم می‌کند که حرف‌ها به هم نمی‌چسبند («ازارتباط»، «راکه»)؛ دو حرفِ چسبیده («منکه»، «بقدرکافی») بیشتر املای خودِ چاپ است یا حدسِ غلط («بهمین» ← «به مین»). بقیه دست نمی‌خورد. روی یک کتاب کامل (بوف کور، ۲۵ هزار کلمه، در مقایسه با متن چاپی دیگر) این اصلاح‌ها:

- ۸۲٪ کاملاً درست بودند، ۱۲٪ نیمه‌درست (مثلاً یکی از دو جدایی)، ۳٪ غلط، و ۲٪ روی کلمهٔ سالم؛
- روی هم ۵۲٪ غلط‌های OCR کتاب را درست کردند. غلطِ حرفی می‌ماند، چون خیلی‌هایش کلمهٔ درست دیگری شده‌اند («کوچ» به جای «کوچک»).

`--loose` (در کد `loose: true`) پیشنهاد اولِ همه را می‌گذارد، دسته‌های `letters` و `old` را هم اگر با `--kinds` بخواهید: ۵۷٪ غلط‌ها درست می‌شود، ولی دقت پایین‌تر است (۸۱٪ درست، ۴٪ غلط).

**بعد از آن، املا** (از ۱.۱۴.۰): همان کاری که «درست‌کن» سایت می‌کند، بی قاعده‌های ویرایش زبانی (سبکِ کتاب مال خودش است): اصلاح‌های خودکار (فاصلهٔ پیش و پس از نشانه‌ها، «میخواستم» ← «می‌خواستم»، نیم‌فاصله‌های بی‌جا، «ي/ك» عربی، «اصلا» ← «اصلاً») و همهٔ غلط‌های قطعی (قرمز) دستور خط و فرهنگ املایی («اطاق» ← «اتاق»، «آنرا» ← «آن را»، «همینکه» ← «همین‌که»، «بی اختیار» ← «بی‌اختیار»). هیچ‌وقت کارت زرد یا آبی، یا کارتی را که دو جواب دارد، اعمال نمی‌کند. «ب» و «را»ی چسبیدهٔ کتاب‌های قدیم هم جدا می‌شود («بدیوار» ← «به دیوار»، «اورا» ← «او را»)، مگر کلمه‌ای که قاعده‌ها خودشان شکل دیگری برایش دارند («بزحمت» ← «به‌زحمت») یا فعل است («بچکانم»). روی همان کتاب: ۳۰۶۷ اصلاح خودکار و ۵۹۲ اصلاح قطعی، و ۹۳ «ب» و «را»ی جداشده. همه را نوع‌به‌نوع نگاه کردیم؛ حدود ۲۰ اصلاحِ غلطی را که پیدا شد در خود قاعده‌ها درست کردیم (در سایت هم همین‌ها غلط بودند: «دندان‌های» ← «دندانه‌ای»، «بدیوار» ← «بدی‌وار»، «گم شده است» ← «گم‌شده است»، «رانمی‌کنند» ← «رانمی کنند»…). جدا کردنی که مرحلهٔ املا دوباره می‌چسباند («پس‌از» ← «پس از» ← «پس‌از») انجام نمی‌شود، پس دو مرحله با هم دعوا نمی‌کنند. فقط اصلاح‌های خودکار: `--level auto` (در کد `spelling: "auto"`)؛ نگه داشتنِ املای خودِ چاپ و درست کردنِ فقط غلط‌های OCR: `--keep-spelling` (در کد `spelling: false`).

**کتاب قدیمی، همان‌طور که چاپ شده** (از ۱.۲۵.۰): `--keep-print` (در کد `spelling: "print"`). «درست‌کن» کتاب قدیمی را امروزی می‌کند («بموجب» ← «به موجب»، «میکند» ← «می‌کند»، «هٔ» ← «ۀ»). این حالت چیزی را که خواننده می‌بیند عوض نمی‌کند: فقط فاصلهٔ «می»، «ها»، «است»، «بی» و «تر» وقتی ظاهر کلمه همان بماند (فاصله نیم‌فاصله شود یا نیم‌فاصله فاصله: «می کند» ← «می‌کند»، «خانه ها» ← «خانه‌ها»؛ «میکند» و «و‌معلوم» می‌مانند)، فاصلهٔ کنار نشانه‌ها («است .» ← «است.»؛ خودِ نشانه عوض نمی‌شود) و «ي/ك/ى» عربی. هیچ حرف، همزه، کسرهٔ اضافه، چسبیدگی یا جدانویسیِ چاپ دست نمی‌خورد، و هیچ جدا کردنِ OCR هم انجام نمی‌شود مگر با `--kinds` یا `--loose`. سنجش: ۵۵ کتاب ویکی‌نبشته، متن خام اسکن در برابر برگهٔ بازبینی‌شده که از چاپ پیروی می‌کند: «درست‌کن» متن را ۱۶٪ از چاپ دورتر می‌کرد؛ این حالت آن را تقریباً همان‌قدر نزدیک نگه می‌دارد که متن خام بود.

پس متن خیلی بهتر می‌شود، ولی بی‌نقص نه. توصیه‌ها:

- متن خام OCR را نگه دارید و نتیجه را جدا ذخیره و منتشر کنید.
- دسته‌های دیگر را فقط با `--loose --kinds` (در کد `loose` و `kinds`) روشن کنید: `letters` کم‌دقت‌تر است و `old` غلط OCR نیست، فقط املای قدیم است.
- اگر می‌توانید، `skipped` (یا فهرستی که `--ocr --fix` چاپ می‌کند) را با متن اطرافش به یک مدل قوی یا یک ویراستار بدهید.
- **`--fix` معمولی (بدون `--ocr`) را روی متن خام OCR اجرا نکنید.** لازم هم نیست: `--ocr --fix` غلط‌های قطعی را خودش درست می‌کند.
- همه‌چیز روی سیستم خودتان اجرا می‌شود و به هیچ سروری، از جمله vajban.com، درخواستی نمی‌رود.
- متن را صفحه به صفحه یا فصل به فصل بدهید. چند کتاب پشت سر هم در یک پردازش سریع‌تر است (کتاب ۲۵ هزار کلمه‌ای: حدود ۳۰ ثانیه). اجرای دوباره روی خروجی چند جای دیگر را هم درست می‌کند (در این کتاب ۲۹ جا، که با جدا شدن کلمه‌ها تازه پیدا شده‌اند) و اجرای سوم هیچ چیز را عوض نمی‌کند.

</div>

```js
import { ocrFix } from "vajban";

const { text, applied, spelling, skipped } = await ocrFix(page); // با احتیاط، و بعد املا مثل «درست‌کن»
// text: متن اصلاح‌شده؛ applied: غلط‌های OCR که درست شد؛ spelling: اصلاح‌های املا؛ skipped: بقیه، برای مدل یا ویراستار
// ocrFix(page, { spelling: "auto" }): فقط اصلاح‌های خودکارِ املا؛ ocrFix(page, { spelling: false }): فقط غلط‌های OCR
```

<div dir="rtl">

## استفاده در هوش مصنوعی (MCP)

واج‌بان یک سرور MCP هم دارد تا Claude، Cursor، VS Code و هر برنامهٔ هوش مصنوعی دیگری که MCP را می‌شناسد، متن فارسی را با همین موتور بررسی و اصلاح کند. همه‌چیز روی کامپیوتر خودتان اجرا می‌شود و متن جایی فرستاده نمی‌شود. Node.js 22 یا بالاتر لازم است.

در تنظیمات MCP برنامه (مثلاً `claude_desktop_config.json` یا `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "vajban": { "command": "npx", "args": ["-y", "vajban", "mcp"] }
  }
}
```

در Claude Code: `claude mcp add vajban -- npx -y vajban mcp`

چهار ابزار می‌دهد:

- `check_persian_text`: همهٔ ایرادها با رنگ (قرمز، زرد، آبی)، توضیح فارسی، منبع کتاب و پیشنهاد اصلاح؛
- `fix_persian_text`: متن اصلاح‌شده، مثل «درست‌کن» سایت (فقط اصلاح‌های قطعی)، با فهرست تغییرها؛
- `find_ocr_errors`: برای متن OCR، فقط کلمه‌های مشکوک با متن اطرافشان، تا مدل فقط همان‌ها را اصلاح کند؛
- `fix_ocr_text` (از ۱.۲۵.۰): متن OCR را اصلاح می‌کند و کلمه‌های مشکوکِ مانده را برمی‌گرداند. حالت (`mode`) را مدل از روی کاربرد متن انتخاب می‌کند:
  - `print`: کتاب قدیمی همان‌طور که چاپ شده (نسخهٔ دیجیتال، بایگانی، نقل‌قول)؛ هیچ‌چیزِ دیدنی عوض نمی‌شود: فقط فاصلهٔ «می/ها/است/بی/تر» وقتی ظاهر کلمه بماند، فاصلهٔ کنار نشانه‌ها و «ي/ك» عربی؛
  - `certain` (پیش‌فرض): نسخهٔ امروزی؛ جدا کردن‌های مطمئن OCR و همهٔ اصلاح‌های قطعی «درست‌کن» بی ویرایش زبانی («میکند» ← «می‌کند»، «بدیوار» ← «به دیوار»)؛
  - `auto`: جدا کردن‌های مطمئن OCR و فقط اصلاح‌های خودکار تایپی؛
  - `ocr-only`: فقط جدا کردن‌های مطمئن OCR؛ املا دست نمی‌خورد.
  هیچ حالتی حرفِ غلط‌خوانده («خسودم») را عوض نمی‌کند؛ این‌ها در فهرست مانده‌ها می‌آیند تا مدل در متن بسنجد.

## تنظیم‌ها

همان تنظیم‌های سایت، با همان پیش‌فرض‌ها:

| گزینه | مقدار | پیش‌فرض | معنا |
| --- | --- | --- | --- |
| `plural` | `"required-only"`، `"recommended"`، `"apart"` | `"recommended"` | «ها»ی جمع: فقط جاهای الزامی، پیشنهاد جدانویسی، همیشه جدا |
| `colloquial` | `true`، `false` | `false` | «کل متن محاوره‌ای است» |
| `editing` | `true`، `false`، یا `{ "phrases": false, … }` | `true` | ویرایش زبانی (همه، هیچ، یا تک‌تک قاعده‌ها) |
| `register` | `"auto"`، `"formal"`، `"spoken"` | `"auto"` | گونهٔ متن، جمله‌به‌جمله (سایت همیشه `"auto"`) |
| `level` (فقط `fix`) | `"certain"`، `"auto"` | `"certain"` | «درست‌کن»، یا فقط اصلاح‌های خودکار |
| `digits` (فقط `fix`) | `true`، `false` | `false` | «همۀ عددها»: عددها با رقم فارسی |

## دقت

دقت سایت روی آزمونی قفل‌شده از متن‌های واقعی سنجیده و منتشر می‌شود: [vajban.com/about#accuracy](https://vajban.com/about#accuracy). این بسته همان نتیجه‌ها را می‌دهد؛ آزمون برابری بسته، بیش از ۱۷۰۰ متن را هم در صفحهٔ سایت و هم در بسته بررسی می‌کند و باید همه یکی باشند.

## مجوز

- استفادهٔ **غیرتجاری** رایگان است: [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) (فایل `LICENSE`).
- برای استفادهٔ **تجاری** باید مجوز خرید: Berahmand@gmail.com، [berahmand.com](https://berahmand.com).
- فایل‌های داده (`dist/data`) از منابع دیگرند و مجوز خودشان را دارند (دادهٔ فرهنگستان فقط برای استفادهٔ رایگان و غیرتجاری با ذکر منبع): `THIRD_PARTY_NOTICES.md`.

</div>

---

## English

**vajban** checks and fixes Persian (Farsi) orthography by the Persian Academy's *Dastur-e Khatt-e Farsi* and *Farhang-e Emla'i*. It is the engine of [vajban.com](https://vajban.com), packaged for Node.js: the same rules, the same severities (red, yellow, blue), the same merging and conflict handling, and the same Persian messages. The package version is always the site version whose results it gives.

**Privacy:** everything runs locally. No text is sent anywhere; the package makes no network requests.

### Install

```sh
npm install vajban
```

Node.js 22 or later. No dependencies. ESM and CommonJS, with TypeScript types.

### API

```js
import { check, fix } from "vajban"; // or: const { check, fix } = require("vajban");

const issues = await check("او ميرود و کتاب ها را مي خواند.");
// [{ start: 3, end: 8, text: "ميرود", severity: "error", rule: "normalize-characters",
//    message: "«ي» حرف عربی است؛ باید «ی» فارسی نوشته شود", source: "دستور خط، … ص ۲۹–۳۳",
//    replacements: ["میرود"], auto: true }, …]

const { text, applied } = await fix("او ميرود و کتاب ها را مي خواند. با این وجود خسته ام.");
// text: "او می‌رود و کتاب‌ها را می‌خواند. باوجوداین خسته‌ام."
```

- **`check(text, options?) → Promise<Issue[]>`**: every card the site shows, in text order.
- **`fix(text, options?) → Promise<{ text, applied }>`**: what the site's «درست‌کن» makes after a paste: the silent typing fixes, then every certain (red) fix. Never a yellow or blue finding, never a red one with two answers. `applied` lists the fixes in the order they were made; each one's `start`/`end` refer to the text just before it.
- **`ocr(text) → Promise<OcrSuspect[]>`**: for OCR text, only the suspect words, each `{ start, end, text, kind, suggestions }` (see Command line). Changes nothing.
- **`ocrFix(text, { kinds?, loose?, spelling? }) → Promise<{ text, applied, spelling, skipped }>`**: for OCR text, carefully: of the sure kinds (`joined`, `broken` by default), a word's guess put in the text only if it is its only guess, moves only spaces and ZWNJs, and sets no two joining letters apart; `loose: true` puts in every first guess. Then the spelling, as the site's «درست‌کن» without the language-editing rules (`spelling: "certain"`, the default; returned in `spelling`): the silent fixes and every certain red one, and an old book's joined «ب» and «را» set apart («بدیوار» → «به دیوار»); `spelling: "auto"` only the silent fixes, `false` none. The other suspects are returned in `skipped` (offsets into the text given).
- **`ready() → Promise<void>`**: optional; loads the rules and the spelling lexicon ahead of the first call (under a second).
- **`editingRules`**, **`version`**.

An **`Issue`** is `{ start, end, text, severity, message, rule, source, replacements, auto, confidence? }`:

| Field | |
| --- | --- |
| `start`, `end`, `text` | the flagged span (UTF-16 offsets) and its text |
| `severity` | `"error"` (red: the book says it is wrong), `"warning"` (yellow: the writer judges), `"suggestion"` (blue: a recommendation) |
| `message` | the explanation, in Persian, as on the site |
| `rule`, `source` | the rule, and the book and page it follows (Persian) |
| `replacements` | each a full replacement for `text` (empty when there is no fix) |
| `auto` | the site fixes it silently while typing («اصلاح خودکار») |
| `confidence` | a statistical model's confidence in percent, when it is a model's guess |

Calls are queued internally, so concurrent calls are safe. Text is checked as given; the site only ever sees `"\n"` line breaks, so convert `"\r\n"` first (the CLI does this for you).

### Options

The site's settings, with the site's defaults:

| Option | Values | Default | |
| --- | --- | --- | --- |
| `plural` | `"required-only"`, `"recommended"`, `"apart"` | `"recommended"` | plural «ها»: only where required, recommend writing it apart, always apart |
| `colloquial` | boolean | `false` | the whole text is colloquial: spoken words are never flagged |
| `editing` | `true`, `false`, or `{ [rule]: boolean }` | `true` | language editing (ویرایش زبانی): all, none, or single rules off |
| `register` | `"auto"`, `"formal"`, `"spoken"` | `"auto"` | found per sentence (the site always uses `"auto"`) |
| `level` (`fix` only) | `"certain"`, `"auto"` | `"certain"` | «درست‌کن», or only the silent typing fixes |
| `digits` (`fix` only) | boolean | `false` | also write numbers in Persian digits («همۀ عددها») |

Invalid options throw a `TypeError`.

### Command line

```sh
npx vajban notes.txt                 # check
npx vajban --fix notes.txt           # fix in place («درست‌کن»)
npx vajban --fix --stdout notes.txt  # print the fixed text
cat notes.txt | npx vajban --json    # stdin, JSON output
```

For OCR text (a scanned book): `npx vajban --ocr book.txt` changes nothing and lists only the words no part of the checker accounts for, and known words likelier two run together, each with its kind (`broken`: cut by a space; `joined`: words run together, or a space printed as a ZWNJ; `letters`: letters OCR confuses, an «س» too many, a last letter lost; `old`: «ب» or words joined as old books print them; `unknown`: nothing found), guesses for what it may be, and the words around it, so only those need a strong model. `--json` for the list as data, `--kinds <list>` to keep some kinds; in code, `await ocr(text)`. Correcting OCR text with `--fix` makes it worse: the rules trust the words.

For a pipeline that OCRs books and publishes them, `npx vajban --ocr --fix book.txt` (in code, `await ocrFix(text)`) fixes the sure kinds, `joined` and `broken`, carefully: a word's guess goes in only if it is its only one, moves only spaces and ZWNJs, and sets no two joining letters apart (OCR loses a space where the letters do not join; two joining letters are likelier the printing's spelling or a wrong guess). It lists the rest. On a whole book (25,000 words, against another printing) these fixes were 82% exactly right, 12% half right, 3% wrong and 2% on a sound word, and fixed 52% of the book's OCR errors; `--loose` (`loose: true`) puts in every first guess: 57% fixed, 81% right, 4% wrong. Keep the raw text, publish the result, send what is left to a model or an editor if you can. Then it fixes the spelling as the site's «درست‌کن» does, without the language-editing rules (a book's style is its own): the silent fixes (spaces around punctuation, «میخواستم» → «می‌خواستم», stray ZWNJs, Arabic «ي/ك») and every certain red one of دستور خط and فرهنگ املایی («اطاق» → «اتاق», «آنرا» → «آن را», «همینکه» → «همین‌که»), never a yellow or blue card or a card with two answers; and an old book's joined «ب» and «را» set apart («بدیوار» → «به دیوار», «اورا» → «او را»), except a word the rules write their own way or a verb («بچکانم»). On that book: 3,067 silent fixes, 592 certain ones, 93 «ب»/«را» set apart, all looked through kind by kind; the twenty or so wrong ones found were fixed in the rules themselves (they were wrong on the site too). A split the spelling step would join again («پس‌از») is not made, so the two steps never fight; a third run changes nothing. `--level auto` (`spelling: "auto"`) makes only the silent fixes; `--keep-spelling` (`spelling: false`) keeps the printing's spelling. `--keep-print` (`spelling: "print"`, 1.25.0) keeps an old book as it was printed, nothing a reader sees changed: only «می», «ها», «است», «بی», «تر» spacing where the look stays (a space made a ZWNJ or a ZWNJ a space: «می کند» → «می‌کند»; «میکند» stays), spaces next to punctuation (no mark itself changed) and Arabic «ي/ك/ى»; never a letter, hamza, ezafe, join or split of the print's, and no OCR split unless `--kinds` or `--loose` ask for one. On 55 fa.wikisource books (raw scan text against the proofread page, which follows the print) the default spelling took the text 16% further from the print; this leaves it about as near as the raw text. `--kinds` chooses the kinds (`letters` is less sure; `old` is the old books' spelling, not an error; both only with `--loose`). It all runs locally: no server, vajban.com included.

Options: `--fix`, `--stdout`, `--level certain|auto`, `--digits`, `--json`, `--plural <mode>`, `--colloquial`, `--register <r>`, `--no-editing`, `--editing-off <rules>`, `--ocr`, `--ocr --fix`, `--kinds <list>`, `--loose`, `--keep-spelling`, `--keep-print`, `--level auto` (with `--ocr --fix`), `--color`/`--no-color`, `--version`, `--help`. The exit status is 1 when an error (red) is found (after `--fix`: when one is left), 2 on a usage or file error, else 0. The output puts the position and severity first and each Persian part between left-to-right marks, so terminals with and without bidi support keep it in order.

### MCP server

`npx -y vajban mcp` runs a Model Context Protocol server on stdio, with four tools: `check_persian_text` (every issue,
with severity, explanation, source and replacements), `fix_persian_text` (the certain fixes, as the site's
«درست‌کن»), `find_ocr_errors` (for OCR text: only the suspect words, with the words around them) and `fix_ocr_text`
(1.25.0; OCR text fixed in a `mode` the model picks by what the text is for: `print` keeps an old book as printed,
nothing a reader sees changed; `certain`, the default, modern spelling as «درست‌کن»; `auto` only the silent typing fixes;
`ocr-only` no spelling fix. Every mode returns the suspects it left, such as misread letters, for the model to judge). Add it to Claude Desktop, Cursor or VS Code as
`{ "mcpServers": { "vajban": { "command": "npx", "args": ["-y", "vajban", "mcp"] } } }`, or in Claude Code with
`claude mcp add vajban -- npx -y vajban mcp`. Everything runs locally.

### Accuracy

The site's accuracy is measured on a locked test of real texts and published at [vajban.com/about#accuracy](https://vajban.com/about#accuracy). The package gives the same results: its parity test runs over 1,700 texts through both the site's page and the package and requires them to be identical.

### License

- Free for **noncommercial** use under the [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) (`LICENSE`).
- **Commercial** use requires a paid license: Berahmand@gmail.com, [berahmand.com](https://berahmand.com).
- The data files (`dist/data`) come from other sources and keep their own licenses (the Persian Academy's data: free noncommercial use with attribution; Wikipedia-derived data: CC BY-SA 4.0); see `THIRD_PARTY_NOTICES.md`.
