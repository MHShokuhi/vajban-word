// textlint-scripts' Babel register only compiles files inside this package;
// these rules import shared code from ../textlint-rule-preset-farhangestan.
const path = require("path");
const Module = require("module");
const babelConfig = require("textlint-scripts/configs/babel.config");
require("@babel/register")({
    plugins: babelConfig.plugins,
    presets: babelConfig.presets,
    extensions: [".js", ".ts", ".json"],
    only: [path.resolve(__dirname, "..", "..")],
    ignore: [/node_modules/]
});
// 1.6.18: the presets import «textlint-rule-preset-farhangestan/util» by name. The tests take its sources (the
// "vajban-source" condition of that package's exports, as tsc and the page's build do), never a lib/ that may be stale
const FARHANGESTAN = path.resolve(__dirname, "..", "..", "textlint-rule-preset-farhangestan");
const SOURCES = {};
for (const [sub, target] of Object.entries(require(path.join(FARHANGESTAN, "package.json")).exports)) {
    if (target && target["vajban-source"]) SOURCES[path.posix.join("textlint-rule-preset-farhangestan", sub)] = path.join(FARHANGESTAN, target["vajban-source"]);
}
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
    return resolve.call(this, SOURCES[request] ?? request, ...rest);
};
