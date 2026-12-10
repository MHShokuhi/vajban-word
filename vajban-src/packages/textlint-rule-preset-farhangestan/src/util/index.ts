/**
 * The helpers the other presets of واج‌بان build on (textlint-rule-preset-shekaste, textlint-rule-preset-virayesh), as
 * `textlint-rule-preset-farhangestan/util` (1.6.18). Before, they imported these files by a relative path into this
 * package's sources, which an installed package does not have (MODULE_NOT_FOUND after `npm pack`).
 *
 * The package.json export maps it to lib/util/index.js; the "vajban-source" condition (the tests, tsc and the page's
 * esbuild build) to this file, so that the presets share one copy of each module (the lexicon the page loads, the text
 * being checked).
 */
export { createPatternRule } from "./pattern-rule";
export type { PatternCheck, PatternResult } from "./pattern-rule";
export { START, END, LETTER, ZWNJ, WORD } from "./persian";
export { KNOWN, isKnown, endsWithSilentHe } from "./words";
export { spoken, knownish, writtenForm } from "./colloquial";
export { corpusBucket } from "./speller";
export { toJoined } from "./to-joined";
export { tail } from "./tail";
export { verbForm, isParticiple, afterLoneMi } from "../rules/mi-prefix";
export { default as commonNouns } from "../dict/hazm-common-nouns.json";
