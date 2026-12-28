# Third-party notices / منابع و مجوز داده‌ها

The code and rules in this package are licensed under the PolyForm
Noncommercial License 1.0.0 (see `LICENSE`): noncommercial use is free;
commercial use needs a paid licence (Berahmand@gmail.com, https://berahmand.com).
Versions released before 1.6.19 were MIT-licensed. The data files below come
from other sources and keep their own terms. A build or package that includes
them is bound by those terms too: in particular, the Farhangestan data allows
**free, non-commercial use with attribution** only.

کد و قاعده‌های این بسته با مجوز PolyForm Noncommercial 1.0.0 است: استفادهٔ غیرتجاری آزاد است و
برای استفادهٔ تجاری باید مجوز خرید (Berahmand@gmail.com). نسخه‌های پیش از ۱.۶.۱۹ با مجوز MIT منتشر شده‌اند.
فایل‌های دادهٔ زیر از منابع دیگرند و شرایط خودشان را دارند؛
هر نسخه یا بسته‌ای که آن‌ها را در بر دارد تابع همین شرایط است. به‌ویژه دادهٔ فرهنگستان
فقط برای **استفادهٔ رایگان و غیرتجاری با ذکر منبع** است.

| فایل | منبع | شرایط |
| --- | --- | --- |
| `src/dict/farhang-emlaei.json`، `src/dict/farhang-v2-overrides.json` | [فرهنگ املایی خطّ فارسی](https://apll.ir/wp-content/uploads/2018/10/F-E-1394.pdf)، فرهنگستان زبان و ادب فارسی، ۱۳۹۴ | استفادهٔ رایگان و غیرتجاری با ذکر منبع، به اجازهٔ فرهنگستان |
| `src/dict/multi-spelling.json`، `book-joined.json`، `compounds.json`، `arabic.json`، `hamza.json`، و مثال‌ها و ارجاع‌های قاعده‌ها | [دستور خطّ فارسی (ویراست جدید)](https://apll.ir/wp-content/uploads/2023/07/Dastour-e-Khat-17.04.1402.pdf)، فرهنگستان زبان و ادب فارسی، ۱۴۰۱ | همان |
| `src/dict/spelling-lexicon.json` (بسامد واژه‌ها)، `src/dict/ezafe-model.json` و `src/dict/ra-model.json` (وزن‌های مدل)، `scripts/ezafe-model/hand-labels*.jsonl` (جمله‌های برچسب‌خورده) | ویکی‌پدیای فارسی (fa.wikipedia.org)، به قلم ویرایشگرانش | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)؛ این فایل‌ها با همین مجوز منتشر می‌شوند |
| `src/dict/spaced-compounds.json` | ترکیب‌های فرهنگ املایی (فرهنگستان) که با شمارش متن ویکی‌پدیای فارسی برگزیده شده‌اند؛ فقط واژه‌ها و شمارها، بی‌متن ویکی‌پدیا | شرایط دادهٔ فرهنگستان |
| `src/dict/spelling-lexicon.json` (فیلد `lilak`: فهرست واژه‌ها) | [Lilak](https://github.com/b00f/lilak)، © 2015 Mostafa Sedaghat Joo | Apache 2.0 |
| `src/dict/spelling-lexicon.json` (بخشی از فیلد `judged`: غلط‌ها با شکل درستشان) | [Ghalatyab](https://github.com/mallahyari/ghalatyab)، © 2026 Mehdi Allahyari، از روی شمارش ویکی‌پدیای فارسی | MIT؛ شمارش‌ها CC BY-SA 4.0 |
| `src/dict/spelling-lexicon.json` (بخش کوچکی از فیلد `judged`) | فهرست قلم [Dorost](https://artlesshand.github.io/dorost-font/) از Farzan Balkani، برگرفته از اصلاح‌های املایی ویکی‌پدیای فارسی (Phazel) | CC BY-SA 4.0 |
| `src/dict/hazm-*.json`، `src/dict/ezafe-pos.json` | [Hazm](https://github.com/roshan-research/hazm) | MIT (متن زیر) |
| `src/dict/names.json` (فهرست نام‌ها، تا غلط‌یاب نام‌ها را غلط نگیرد) | [persianwords](https://github.com/jadijadi/persianwords)؛ [persian-names](https://github.com/armanyazdi/persian-names) (آرمان یزدی)؛ [persian-names](https://github.com/nabidam/persian-names) (nabidam)؛ [persian-gender-by-name](https://github.com/farbodbj/persian-gender-by-name) | به‌ترتیب CC0 1.0؛ MIT، © 2022 Arman Yazdi؛ MIT، © 2024 nabidam؛ Apache 2.0 |
| قاعده‌های حالت گفت‌وگو (`textlint-rule-preset-shekaste`) | اصول شکسته‌نویسی، علی صلح‌جو | فقط ارجاع؛ متنی از کتاب در مخزن نیست |

Persian Wikipedia: text by Wikipedia contributors, https://fa.wikipedia.org,
licensed CC BY-SA 4.0. The lexicon holds word forms with their frequency
buckets; the models hold feature weights learnt from article text; the
hand-label files quote short sentences. Changes: text extracted from the dump,
tokenised and counted or used as training examples.

## Hazm

`src/dict/hazm-*.json` and `src/dict/ezafe-pos.json`
are derived from the data files of Hazm (https://github.com/roshan-research/hazm),
used under the following licence:

```
The MIT License (MIT)

Copyright (c) 2013 Alireza Nourian

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NON-INFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Lilak

The field `lilak` of `src/dict/spelling-lexicon.json` lists the words of Lilak's lexicon and
`dic_users` (https://github.com/b00f/lilak), Copyright 2015 Mostafa Sedaghat Joo, licensed under the Apache
License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0). Changes: words only, without part-of-speech
tags or ZWNJs, Arabic «ي/ك» written «ی/ک».

## Ghalatyab

2,718 pairs of the field `judged` of `src/dict/spelling-lexicon.json` (`scripts/spelling/judged-ghalatyab.tsv`) are
misspellings from the rule list of the Ghalatyab font (https://github.com/mallahyari/ghalatyab), Copyright (c) 2026
Mehdi Allahyari, under the MIT License (its text is the one above, under this copyright line). The list was made from
word counts of Persian Wikipedia (CC BY-SA 4.0). Changes: only the pairs judged right were taken, some with another
correction.

## Dorost

77 pairs of the field `judged` of `src/dict/spelling-lexicon.json` (`scripts/spelling/judged-dorost.tsv`) are misspellings
found with the lexical data of the Dorost font (https://artlesshand.github.io/dorost-font/), by Farzan Balkani, which
includes corrections from Persian Wikipedia contributors via Phazel's Persian Wikipedia spelling corrections
(https://huggingface.co/datasets/Phazel/persian-wikipedia-spelling-corrections), under CC BY-SA 4.0
(https://creativecommons.org/licenses/by-sa/4.0/). Changes: only forms seen in real text were taken, judged one by one,
with our own corrections.

## Kasra

`src/dict/kasra.json` is the neural network of the Kasra font (https://github.com/ramzxy/kasra, commit e0baa4c), by ramzxy,
used with the author's permission, given to the maintainer of Vajban on Twitter in December 2026. Changes: the numbers and word lists packed in another form, without the words our rule
never asks about; the code that reads them (`src/util/kasra.ts`) is our own.
