// Helpers shared by the jsdom bridge tests: find jsdom in the vajban-src
// workspace and report check results.
const path = require("path");
const { createRequire } = require("module");

// jsdom comes from the vajban-src workspace, wherever the repository is checked out
const repoRoot = process.argv[2] || path.resolve(__dirname, "../../vajban-src");
function loadJsdom() {
    let lastErr;
    for (const dir of [repoRoot, path.join(repoRoot, "vajban-src"), path.resolve(__dirname, "../../vajban-src")]) {
        try { return createRequire(path.join(dir, "package.json"))("jsdom"); }
        catch (e) { if (e.code !== "MODULE_NOT_FOUND") throw e; lastErr = e; }
    }
    throw lastErr;
}

function assert(cond, what) {
    if (!cond) { console.error("FAIL: " + what); process.exitCode = 1; }
    else console.log("ok: " + what);
}

module.exports = { JSDOM: loadJsdom().JSDOM, repoRoot, assert };
