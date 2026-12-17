---
name: vajban
description: Check and fix Persian (Farsi) orthography by «دستور خطّ فارسی» of the Persian Academy (فرهنگستان), the rules behind vajban.com. Use whenever you write, translate, edit or review Persian text, or the user asks to check Persian spelling, half-spaces (نیم‌فاصله), «ها»، «می»، ezafe (کسرۀ اضافه), hamza or punctuation.
---

# واج‌بان: املای فارسی بر پایهٔ دستور خطّ فرهنگستان

Use this whenever Persian text is written, translated, edited or reviewed, before you give it to the user.

## 1. With a shell: use the real engine (preferred)

The `vajban` npm package is the same engine as vajban.com (Node.js 22+). It runs locally; the text goes nowhere.

- Fix the certain errors, as the site's «درست‌کن» does (never a guess):
  `printf '%s' "$TEXT" | npx -y vajban --fix --stdout`
- List every issue with its reason and source (error = certain, warning = maybe, suggestion):
  `printf '%s' "$TEXT" | npx -y vajban --json`
- For a file: `npx -y vajban --fix file.md` (in place), or `npx -y vajban file.md` to list.
- Options: `--colloquial` (the whole text is spoken Persian), `--register formal|spoken`,
  `--plural required-only|recommended|apart`, `--no-editing`.

Apply the fixes, then look at the warnings and suggestions yourself: take the ones that fit the context, and tell
the user about real doubts. If the `vajban` MCP tools (`fix_persian_text`, `check_persian_text`, and for OCR text `fix_ocr_text`,
`find_ocr_errors`) are available, use them instead of the shell.

### OCR text (a scanned book or page)

Never run the ordinary `--fix` on raw OCR text: the rules trust the words, and OCR's are wrong in other ways.
- Fix the sure OCR errors carefully (words run together or cut by a space, a space printed as a ZWNJ; only
  spacing, only a word's one guess, no joining letters set apart) and list the rest:
  `npx -y vajban --ocr --fix book.txt` (in place), or `--ocr --fix --stdout` for the text on stdout. In code:
  `const { text, skipped } = await ocrFix(page)`.
- Only list, with the words around each, to correct them yourself: `npx -y vajban --ocr --json book.txt`
  (MCP: `find_ocr_errors`). Judge each guess in context; `old` is the old books' spelling, not an error.
- On a whole book these fixes were 82% exactly right, 12% half right, 3% wrong. Keep the raw text; correct what
  is left (`skipped`) yourself when you can. `--loose` puts in every first guess (more fixed, less sure).
- Then it fixes the spelling as the site's «درست‌کن» does, without the language-editing rules: the automatic
  fixes (spaces around punctuation, «می», «ها», stray ZWNJs) and every certain red one («اطاق» → «اتاق»,
  «آنرا» → «آن را»), and an old book's joined «ب»/«را» («بدیوار» → «به دیوار»). No ordinary `--fix` needed after
  it. `--level auto` (`spelling: "auto"`) makes only the automatic fixes; `--keep-spelling` (`spelling: false`)
  keeps the printing's spelling. For an old book to be kept as printed, use `--keep-print` (`spelling: "print"`):
  only spacing that keeps each word's look («می کند» → «می‌کند»; «میکند»، «بموجب» stay), spaces by punctuation and
  Arabic «ي/ك»; no letter, hamza, ezafe, join or split changed.
- Which mode (MCP `fix_ocr_text` `mode`; CLI flag; `ocrFix` `spelling`):

  | The text is for | mode | CLI | `spelling` |
  |---|---|---|---|
  | an old book kept as printed (digital edition, archive, quotation) | `print` | `--keep-print` | `"print"` |
  | a modern reader (new edition, web page) | `certain` (default) | (none) | `"certain"` |
  | light cleanup, spelling mostly kept | `auto` | `--level auto` | `"auto"` |
  | only OCR's errors, spelling untouched | `ocr-only` | `--keep-spelling` | `false` |

  If the user did not say, ask whether the book should stay as printed; when unsure, `print` changes the least.
  No mode fixes misread letters («خسودم» → «خودم»): they are returned as `skipped`; judge each in context.

## 2. Without a shell: the main rules (follow them yourself)

These are the rules that matter most, from «دستور خطّ فارسی» (ویرایش جدید):

**Letters**
- Always Persian «ی» and «ک», never Arabic «ي» «ك»; Persian digits (۰–۹) in Persian text.

**Half-space (نیم‌فاصله، ZWNJ U+200C)**
- «می» and «نمی» before a verb: «می‌روم»، «نمی‌دانم»، «می‌شود».
- Plural «ها»: «کتاب‌ها»، «خانه‌ها» (after a final «ه» it is required).
- «ای»، «ام»، «اید» after a word ending in silent «ه»: «خانه‌ای»، «خسته‌ام».
- «تر»، «ترین»: «بزرگ‌تر»، «بهترین» (only «بهتر، بیشتر، کمتر، بهترین…» are written joined).
- Compound words: «به‌خصوص»، «تصمیم‌گیری»، «به‌کارگیری»، «فیلم‌برداری»، «دست‌نوشته».
- The verb itself stays apart: «تصمیم می‌گیرم»، «کار کرد».

**Ezafe after a silent «ه»**
- «خانهٔ ما» (or «خانۀ ما»), never «خانه ی ما» or «خانهء ما».

**Common certain errors**
- «بخصوص» → «به‌خصوص»؛ «تاثیر» → «تأثیر»؛ «سئوال» → «سؤال»؛ «مسئله» stays «مسئله»؛ «رئیس» stays «رئیس».
- «بارگزاری» → «بارگذاری»؛ «سپاسگذار» → «سپاسگزار»؛ «گزاشتم» → «گذاشتم».
- «راجب به» → «راجع به».
- Tanvin: «اصلا» → «اصلاً»، «حتما» → «حتماً».

**Punctuation**
- Persian marks: «،» «؛» «؟» «٪»; quotation marks «»; no space before a mark, one space after it.
- «…» for an ellipsis; no repeated marks («!!»، «؟؟»).
- Numbers (Persian Wikipedia): decimal «٫» (۳٫۵), thousands «٬» (۳۰۰٬۰۰۰); «/» only for dates (۱۴۰۳/۰۵/۱۲) and fractions.

**Spoken Persian**
- In dialogue or informal text keep the spoken forms («می‌خوام»، «خونه»), but write them correctly:
  «می‌خوام» not «میخام»، «بذار» not «بزار».

When unsure, prefer the book's form and say so. Full rules, with sources, at https://vajban.com/about
