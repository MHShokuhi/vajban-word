// src/page.ts holds functions of the site's page (packages/web/src/app.ts) word for word: they must not drift apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedCopy, currentCopy } from "../scripts/sync-page.mjs";

test("src/page.ts: the copy of app.ts's functions is up to date (else: node scripts/sync-page.mjs)", () => {
    assert.equal(currentCopy(), expectedCopy());
});
