/**
 * واج‌بان (vajban): a Persian orthography checker. The engine of https://vajban.com, run locally: the same rules,
 * severities, merging and conflict handling as the site, and the same Persian messages.
 *
 * @packageDocumentation
 */

/**
 * How sure the finding is, as the colour of its card on the site:
 * - `"error"` (red): the book (دستور خطّ فارسی, فرهنگ املایی, or an editing book) says it is wrong;
 * - `"warning"` (yellow): it may be wrong; the writer judges (a model's guess, a possible typo, a reading);
 * - `"suggestion"` (blue): a recommendation, not an error.
 */
export type Severity = "error" | "warning" | "suggestion";

/** One finding: one card on the site. */
export interface Issue {
    /** Start of the flagged span in the text (UTF-16 offset, inclusive). */
    start: number;
    /** End of the flagged span (UTF-16 offset, exclusive). */
    end: number;
    /** The flagged span, `text.slice(start, end)`: the word or words the finding is about. */
    text: string;
    /** red, yellow or blue on the site. */
    severity: Severity;
    /** The explanation, in Persian, as the site shows it. */
    message: string;
    /** The rule that reported it, e.g. `"normalize-characters"`, `"plural-ha"`, `"spelling"`, `"phrases"`. */
    rule: string;
    /**
     * The citation, in Persian: the book and page the rule follows (e.g. «دستور خط، ص ۲۷»), or a note that it is a
     * convention the book does not have. Several sources are joined with `" | "`. Empty if none.
     */
    source: string;
    /**
     * What the span can be replaced with: each is a complete replacement for `text` (one button each on the site).
     * Empty for a finding without a fix. A red finding with several replacements is a choice (the site's «درست‌کن»
     * never makes it).
     */
    replacements: string[];
    /**
     * True if the site makes this fix silently while typing or on paste («اصلاح خودکار ایرادهای تایپی»: wrong
     * spaces and half-spaces, Arabic «ي/ك», invisible characters, Latin punctuation, and errors that are wrong in
     * every context, such as «بخصوص» → «به‌خصوص»).
     */
    auto: boolean;
    /** A statistical model's confidence in percent, when the finding is a model's guess (the site's meter). */
    confidence?: number;
}

/** «ها»ی جمع, the site's menu: */
export type PluralMode =
    /** only where the book requires «‌ها» apart: «خانهها» → «خانه‌ها» («کتابها» and «کتاب‌ها» are both left alone). */
    | "required-only"
    /** the default: as above, and joined «کتابها» gets a blue recommendation «کتاب‌ها». */
    | "recommended"
    /** always apart: joined «ها» is fixed, as a typing fix. */
    | "apart";

/** The language-editing rules (ویرایش زبانی), as the site lists them. */
export type EditingRule =
    /** فعل زائد: «می‌باشد»، «مورد بررسی قرار گرفت» */
    | "redundant-verbs"
    /** جمع عربی: «اساتید»، «مسئولین»، «اقشار» */
    | "arabic-plurals"
    /** حرف اضافه: «جهت اطلاع»، «توسط» در مجهول */
    | "prepositions"
    /** ترجمه‌زدگی: «در رابطه با»، «به چالش کشیدن» */
    | "calques"
    /** حشو: «بازگشت مجدد»، «سایر … دیگر» */
    | "redundancy"
    /** تکرار: «را را»، «و و» */
    | "repeated-words"
    /** جملۀ بلند: more than 40 words, chains of «که» */
    | "long-sentences"
    /** جای «را»: «کتابی که خواندی را» ← «کتابی را که خواندی» */
    | "ra-placement"
    /** ویرگول پیش از «و» */
    | "comma-before-va"
    /** واژه‌گزینی: «جنگ اول جهانی»، «درب»، «ضمناً» */
    | "word-choice"
    /** تعبیر نادرست: «با این وجود»، «آنچه که»، «غیرقابل انکار» */
    | "phrases";

/** The settings of the site. Every option defaults to the site's default. */
export interface CheckOptions {
    /** «ها»ی جمع. Default `"recommended"`. */
    plural?: PluralMode;
    /**
     * «کل متن محاوره‌ای است» (the site's «محاوره‌ای» toggle): spoken words are correct everywhere, so no card asks to
     * write them out and words of the colloquial bank get no spelling or ezafe guess. Default `false`.
     */
    colloquial?: boolean;
    /**
     * ویرایش زبانی (language editing, applied to written sentences only): `true` for every rule (the default), `false`
     * for none, or an object to turn single rules off, e.g. `{ "long-sentences": false }` (rules not named stay on).
     */
    editing?: boolean | Partial<Record<EditingRule, boolean>>;
    /**
     * The register. `"auto"` (the default, and what the site always does) finds it per sentence and quotation: a spoken
     * sentence gets the rules of colloquial writing (اصول شکسته‌نویسی), a written one the rest. `"formal"` or `"spoken"`
     * takes the whole text as one register.
     */
    register?: "auto" | "formal" | "spoken";
}

/** Options of {@link fix}: the settings, and what to fix. */
export interface FixOptions extends CheckOptions {
    /**
     * What to fix:
     * - `"certain"` (the default): what the site's «درست‌کن» makes after a paste: the silent typing fixes, then every
     *   certain red fix, never a card with two answers, never a yellow or blue one;
     * - `"auto"`: only the silent typing fixes.
     */
    level?: "auto" | "certain";
    /**
     * Also write every number in Persian digits, as the site's «همۀ عددها» → «بله» (versions, addresses, times and
     * codes stay as they are). Default `false`: the site only recommends it.
     */
    digits?: boolean;
}

/** The result of {@link fix}. */
export interface FixResult {
    /** The fixed text. */
    text: string;
    /**
     * The fixes made, in the order they were made. Each issue's `start`/`end` refer to the text as it was just before
     * that fix (the input with the earlier fixes made), so applying them one after another, replacing
     * `text.slice(start, end)` with `replacements[0]`, gives `text`.
     */
    applied: Issue[];
}

/**
 * Check Persian text. Everything runs locally; nothing is sent anywhere.
 *
 * Text is checked as given: the site sees only `"\n"` line breaks, so convert `"\r\n"` first for identical results.
 *
 * @param text The text to check.
 * @param options The site's settings; each defaults to the site's default.
 * @returns The findings, in text order: every card the site shows (with «اصلاح خودکار» on, the site makes the ones
 *   marked `auto` silently instead of showing them).
 * @throws {TypeError} If `text` is not a string or an option is not valid.
 *
 * @example
 * ```js
 * const issues = await check("او ميرود و کتاب ها را مي خواند.");
 * // [{ start: 3, end: 8, text: "ميرود", severity: "error", replacements: ["میرود"], auto: true, ... }, ...]
 * ```
 */
export declare function check(text: string, options?: CheckOptions): Promise<Issue[]>;

/**
 * Fix Persian text as the site's «درست‌کن» does: the certain fixes only (or, with `level: "auto"`, the silent typing
 * fixes only). Runs locally.
 *
 * @param text The text to fix.
 * @param options The site's settings, and what to fix.
 * @throws {TypeError} If `text` is not a string or an option is not valid.
 *
 * @example
 * ```js
 * const { text } = await fix("او ميرود و کتاب ها را مي خواند.");
 * // "او می‌رود و کتاب‌ها را می‌خواند."
 * ```
 */
export declare function fix(text: string, options?: FixOptions): Promise<FixResult>;

/**
 * What a suspect word of an OCR text may be:
 * - `"broken"`: a word a space cut in two («شرو ع» ← «شروع»، «جلور فتم» ← «جلو رفتم»);
 * - `"joined"`: words run together («ازارتباط» ← «از ارتباط»، «راکه» ← «را که»), or a space printed as a ZWNJ
 *   («حمامی‌که» ← «حمامی که»);
 * - `"letters"`: letters OCR takes one for another, an «س» too many, a last letter lost («جادوثی» ← «جادویی»،
 *   «خسودم» ← «خودم»، «ترسنا» ← «ترسناک»);
 * - `"old"`: «ب» joined to a word, or words run together, as books printed before the 1970s did («بدیوار» ← «به دیوار»،
 *   «یکنفر» ← «یک نفر»): likely the text as written, not an OCR error;
 * - `"unknown"`: nothing found: a rare word, a name, or a word OCR broke beyond guessing.
 */
export type OcrKind = "broken" | "joined" | "letters" | "old" | "unknown";

/** One suspect word (or two, for `"broken"`) of an OCR text. */
export interface OcrSuspect {
    /** Start of the word in the text (UTF-16 offset, inclusive). */
    start: number;
    /** End of the word (UTF-16 offset, exclusive). */
    end: number;
    /** `text.slice(start, end)`. */
    text: string;
    kind: OcrKind;
    /**
     * What it may be, likeliest first: guesses to judge in context, by a model or a reader, never fixes to make
     * blindly. Empty when nothing was found.
     */
    suggestions: string[];
}

/**
 * The OCR mode: the words of a scanned text that no part of the checker accounts for, each with what it may be.
 *
 * Correcting a whole OCR text with {@link fix} makes it worse: the rules trust the words, and OCR's words are wrong in
 * ways no writer's are. Most of an OCR text is right; this lists only what is not, so only that needs a strong model
 * (send each suspect with a few words around it). Runs locally; nothing is changed.
 *
 * @param text The OCR text.
 * @returns The suspects, in text order.
 * @throws {TypeError} If `text` is not a string.
 *
 * @example
 * ```js
 * await ocr("من شرو ع کردم ازارتباط وجسود");
 * // [{ start: 3, end: 8, text: "شرو ع", kind: "broken", suggestions: ["شروع"] },
 * //  { start: 14, end: 22, text: "ازارتباط", kind: "joined", suggestions: ["از ارتباط"] },
 * //  { start: 23, end: 28, text: "وجسود", kind: "letters", suggestions: ["وجود"] }]
 * ```
 */
export declare function ocr(text: string): Promise<OcrSuspect[]>;

/** Options for {@link ocrFix}. */
export interface OcrFixOptions {
    /**
     * Put in every first suggestion of the kinds. Default `false`, the careful fix: only a suspect with one guess,
     * whose guess moves only spaces and ZWNJs (no letter added, removed or changed) and sets no two joining letters
     * apart («ازارتباط» → «از ارتباط» yes; «منکه» → «من که», «بهمین» → «به مین» no: likelier the printed spelling or a
     * wrong guess than OCR's). With the careful fix `letters` and `old` change nothing.
     */
    loose?: boolean;
    /**
     * After the OCR fixes, the spelling:
     * - `"certain"` (the default; `true` is the same, 1.14.0): what the site's «درست‌کن» makes, as
     *   `fix(text, { editing: false })`: the silent typing fixes, then every certain red fix of the orthography rules
     *   («اطاق» → «اتاق»، «همینکه» → «همین‌که»، «بی اختیار» → «بی‌اختیار»), never a choice or a yellow one, never the
     *   language-editing rules (a book's style is its own). And the old books' joined «ب» and «را» set apart
     *   («بدیوار» → «به دیوار»، «اورا» → «او را»), where the rules do not write the word their own way;
     * - `"auto"`: only the silent typing fixes, as `fix(text, { level: "auto" })` (1.13.0): spaces around punctuation,
     *   «می»، «ها»، ZWNJs, Arabic «ي/ك», errors wrong in every context («بخصوص» → «به‌خصوص»);
     * - `false`: none; the printing's spelling kept, only OCR's errors fixed;
     * - `"print"` (1.25.0): an old book kept as it was printed, nothing a reader sees changed: only the spacing of
     *   «می»، «ها»، «است»، «بی»، «تر» where the look stays (a space made a ZWNJ or a ZWNJ a space: «می کند» →
     *   «می‌کند»; «میکند»، «و‌معلوم» stay), spaces next to punctuation moved («است .» → «است.»; no mark itself changed)
     *   and Arabic «ي/ك/ى» written «ی/ک»; never a letter, a hamza, an ezafe, a join or a split of the print's. Each
     *   fix is judged piece by piece: from «رفت ،میکند» only the comma's spaces («رفت، میکند»). No OCR split either,
     *   unless `kinds` or `loose` are given (`loose` alone: the default kinds, every first guess). On 55 fa.wikisource books (raw scan text against the
     *   proofread page, which follows the print) the default spelling took the text 16% further from the print; this
     *   leaves it about as near as the raw text.
     */
    spelling?: boolean | "auto" | "certain" | "print";
    /**
     * The kinds to fix. Default `["joined", "broken"]`: on a whole book the careful fixes were 82% exactly right, 12%
     * half right, 3% wrong, 2% on a sound word (loose: 81%, 13%, 4%, 2%). `letters` is less sure, `old` is the old
     * books' spelling, not OCR's; both change something only with `loose`.
     */
    kinds?: OcrKind[];
}

/** What {@link ocrFix} did. */
export interface OcrFixResult {
    /** The text with the suggestions put in. */
    text: string;
    /** The suspects whose suggestion was put in (offsets into the text given, not the result). */
    applied: OcrSuspect[];
    /** The other suspects, to judge by a model or a reader (offsets into the text given). */
    skipped: OcrSuspect[];
    /**
     * The spelling fixes made after the OCR fixes (see {@link OcrFixOptions.spelling}), as {@link FixResult.applied}:
     * offsets into the text as it was just before each. Empty with `spelling: false`.
     */
    spelling: Issue[];
}

/**
 * The OCR mode, fixing: {@link ocr}'s suggestions for the sure kinds put in the text, carefully (see
 * {@link OcrFixOptions.loose}), the rest returned to judge. For a pipeline that OCRs books and publishes them: run it
 * after the OCR, keep the raw text, publish the result, and send `skipped` (with the words around each) to a strong
 * model or a reader if you can. Then it fixes the spelling (see {@link OcrFixOptions.spelling}): run it on the raw
 * OCR, not {@link fix}, whose guesses are for a writer's text, not OCR's.
 * Runs locally, no server.
 *
 * @param text The OCR text (a page or a chapter at a time is best).
 * @throws {TypeError} If `text` is not a string, a kind is unknown or an option has a wrong value.
 *
 * @example
 * ```js
 * const { text } = await ocrFix("من شرو ع کردم ازارتباط و آنچه راکه دیدم.");
 * // "من شروع کردم از ارتباط و آنچه را که دیدم."
 * ```
 */
export declare function ocrFix(text: string, options?: OcrFixOptions): Promise<OcrFixResult>;

/**
 * Load the rules and the spelling lexicon now. Optional: {@link check} and {@link fix} wait for it themselves; call it
 * early to take the loading time (under a second) out of the first check.
 */
export declare function ready(): Promise<void>;

/** The language-editing rules, in the site's order (the keys of {@link CheckOptions.editing}). */
export declare const editingRules: readonly EditingRule[];

/** The version of this package, which is the version of vajban.com whose results it gives. */
export declare const version: string;
