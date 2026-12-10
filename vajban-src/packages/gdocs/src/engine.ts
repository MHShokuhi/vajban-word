/**
 * The engine of the Google Docs add-on: the npm package's pipeline (packages/vajban/src/page.ts, the site's own cards)
 * for the sidebar's browser. The sidebar (apps-script/Sidebar.html) loads this file and lexicon.js from vajban.com with
 * script tags; the text of the document is checked here, in the writer's browser, and is sent nowhere.
 */
import { checkText, loadSpellingLexicon, Issue } from "../../vajban/src/page";
// the card's chip, invisible letters made visible, and a change that looks the same said in words: as on the site
export { RULE_LABELS as labels, visible, explainChange } from "../../web/src/labels";

declare const VAJBAN_VERSION: string;
type Settings = Parameters<typeof checkText>[1];

let loaded = false;
function load() {
    if (loaded) return;
    const w = globalThis as unknown as { VAJBAN_LEXICON?: unknown };
    if (!w.VAJBAN_LEXICON) throw new Error("lexicon.js is not loaded");
    loadSpellingLexicon(w.VAJBAN_LEXICON as Parameters<typeof loadSpellingLexicon>[0]);
    delete w.VAJBAN_LEXICON;
    loaded = true;
}

// page.ts keeps module-wide state between its awaits: one check at a time
let queue: Promise<unknown> = Promise.resolve();
export function check(text: string, settings?: Partial<Settings>): Promise<Issue[]> {
    const run = queue.then(() => {
        load();
        return checkText(text, { register: "auto", pluralMode: "recommended", ...settings });
    });
    queue = run.catch(() => undefined);
    return run;
}

export const version = VAJBAN_VERSION;
