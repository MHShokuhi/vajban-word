// The site for Cloudflare Pages (vajban.com): the page build, plus
// - the Kahroba font, which the repository holds only encrypted (assets/kahroba.woff2.enc,
//   AES-256-GCM): the key is the Pages secret FONT_KEY, so the licensed file is never public
//   in the repository but is served on the licensed site;
// - a full HTML document around index.html (claude.ai adds that wrapper itself);
// - cache headers.
import { createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from "node:fs";

await import("./build.mjs");
const here = (p) => new URL(p, import.meta.url);

const key = process.env.FONT_KEY;
if (key && existsSync(here("./assets/kahroba.woff2.enc"))) {
    const blob = readFileSync(here("./assets/kahroba.woff2.enc"));
    const d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), blob.subarray(0, 12));
    d.setAuthTag(blob.subarray(12, 28));
    writeFileSync(here("./dist/kahroba.woff2"), Buffer.concat([d.update(blob.subarray(28)), d.final()]));
    console.log("kahroba.woff2 decrypted");
} else if (!existsSync(here("./dist/kahroba.woff2"))) {
    console.warn("FONT_KEY not set: the page falls back to Vazirmatn");
}

// the engine of the Google Docs add-on (packages/gdocs): dist/gdocs/, loaded by its sidebar; after the font, which its
// fonts.js carries when the build has it
await import("../gdocs/build.mjs");

// a new name for app.js on every build, so a cached old script never runs with a new page; the same for the lexicon
// (1.6.16: served immutable, so a repeat visit never downloads it again)
const { createHash } = await import("node:crypto");
const appBytes = readFileSync(here("./dist/app.js"));
const lexBytes = readFileSync(here("./dist/spelling-lexicon.json"));
const hash = createHash("sha256").update(appBytes).digest("hex").slice(0, 10);
const lexHash = createHash("sha256").update(lexBytes).digest("hex").slice(0, 10);
const kasraHash = createHash("sha256").update(readFileSync(here("./dist/kasra.json"))).digest("hex").slice(0, 10);
// 1.25.5: app.js in parts of 250,000 letters (≈400 KB raw, ≈100 KB over the wire), app/<hash>-<n>.js, served immutable: one
// long download that stalls or is cut (seen from Iran) only costs the part it was on. Cut between letters, never inside
// one (a UTF-16 pair stays whole), so every part is valid UTF-8 and the parts joined are app.js byte for byte.
const appText = appBytes.toString("utf8");
const PART = 250_000;
const appParts = [];
mkdirSync(here("./dist/app/"), { recursive: true });
for (let at = 0, n = 0; at < appText.length; n++) {
    let end = Math.min(appText.length, at + PART);
    if (end < appText.length && /[\uDC00-\uDFFF]/.test(appText[end])) end++;
    const bytes = Buffer.from(appText.slice(at, end), "utf8");
    const name = `app/${hash}-${n}.js`;
    writeFileSync(here(`./dist/${name}`), bytes);
    appParts.push({ name, size: bytes.length });
    at = end;
}
if (!Buffer.concat(appParts.map((p) => readFileSync(here(`./dist/${p.name}`)))).equals(appBytes)) throw new Error("app.js parts do not join to app.js");
console.log(`app.js in ${appParts.length} parts`);
// the version shown at the foot of every page (package.json), in Persian digits
const pkg = JSON.parse(readFileSync(here("./package.json"), "utf8"));
const version = pkg.version.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);

// the measured accuracy (1.6.11): the locked 100-text test, its last row; the harmonic mean of the two numbers
const acc = JSON.parse(readFileSync(here("./accuracy.json"), "utf8"));
const faDigits = (n) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
const fa = (n) => faDigits(n).replace(".", "٫");
const f1 = (d, c) => Math.round((2 * d * c) / (d + c) * 10) / 10;
const [, lastD, lastC] = acc.history[acc.history.length - 1];
const accuracyRows = acc.history
    .map(([v, d, c]) => `<tr><td>${faDigits(v)}</td><td><strong>${fa(f1(d, c))}٪</strong></td><td>${fa(d)}٪</td><td>${fa(c)}٪</td></tr>`)
    .join("\n          ");
const ACC = {
    "{{ACCURACY}}": fa(f1(lastD, lastC)),
    "{{DETECTION}}": fa(Math.round(lastD)),
    "{{CORRECTNESS}}": fa(Math.round(lastC)),
    "{{ACC_TEXTS}}": fa(acc.texts),
    "{{ACC_WORDS}}": fa(acc.words.toLocaleString("en-US")).replaceAll(",", "٬"),
    "{{ACC_ERRORS}}": fa(acc.errors.toLocaleString("en-US")).replaceAll(",", "٬"),
    "{{ACC_VERSION}}": faDigits(acc.history[acc.history.length - 1][0]),
    "{{ACC_ROWS}}": accuracyRows,
    // 1.6.17: what the site still misses, each a share of all the errors of the test (accuracy.json → missed, from
    // results/<version>.json: spans − detected per category over the gold spans)
    "{{ACC_MISSED}}": [
        ["کسرۀ اضافۀ جاافتاده («خانه ما» ← «خانۀ ما»)", acc.missed.ezafe],
        ["فاصلۀ اضافه یا جاافتاده («دیروزصبح» ← «دیروز صبح»)", acc.missed.spacing],
        ["نیم‌فاصلۀ جاافتاده («دست نوشته» ← «دست‌نوشته»)", acc.missed.zwnj],
        ["سایر", acc.missed.other]
    ]
        .map(([what, p]) => `<li>${what}: ${fa(p.toFixed(1))}٪</li>`)
        .join("\n        ")
};

/** A page as a full HTML document (claude.ai used to add this wrapper itself). */
function writePage(src, out, { description, url }) {
    let page = readFileSync(here(src), "utf8").replaceAll("{{VERSION}}", version);
    for (const [k, v] of Object.entries(ACC)) page = page.replaceAll(k, v);
    if (src === "./index.html") {
        // 1.25.5: the loader of index.html fetches app.js in parts (below), app.js itself only without fetch
        const cfg = JSON.stringify({ app: `app.js?v=${hash}`, parts: appParts.map((p) => p.name), sizes: appParts.map((p) => p.size) });
        page = page.replace("var cfg = window.vajbanParts;", `var cfg = ${cfg};`);
        if (!page.includes(`var cfg = ${cfg};`)) throw new Error("index.html: the loader's parts were not found");
        // the lexicon's versioned name, for app.ts
        page = page.replace("window.vajbanLoad = { done: false }", `window.vajbanLoad = { done: false, lex: "spelling-lexicon.json?v=${lexHash}", kasra: "kasra.json?v=${kasraHash}" }`);
        if (!page.includes(`spelling-lexicon.json?v=${lexHash}`)) throw new Error("index.html: the loader was not found");
    }
    if (/\{\{[A-Z_]+\}\}/.test(page)) throw new Error(`${src}: a placeholder was left: ${page.match(/\{\{[A-Z_]+\}\}/)[0]}`);
    const title = page.match(/<title>([^<]*)<\/title>/)?.[1] ?? "واج‌بان";
    const head = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="description" content="${description}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="fa_IR">
<meta property="og:type" content="website">
<meta property="og:site_name" content="واج‌بان">
<meta property="og:image" content="https://vajban.com/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="واج‌بان، نگهبان سخن">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f5f2e8" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1a1c15" media="(prefers-color-scheme: dark)">
<meta name="apple-mobile-web-app-title" content="واج‌بان">
<meta name="application-name" content="واج‌بان">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>html,body{margin:0}</style>
`;
    writeFileSync(here(out), head + page + "\n</html>\n");
    console.log(`${out} written (version ${pkg.version})`);
}
writePage("./index.html", "./dist/index.html", {
    description: "واج‌بان، نگهبان سخن: املا و نگارش فارسی را طبق دستور خط فرهنگستان بررسی و درست می‌کند.",
    url: "https://vajban.com/"
});
writePage("./about.html", "./dist/about.html", {
    description: "واج‌بان چیست، رنگ‌ها یعنی چه، متن شما کجا می‌رود، و منابع و مجوزها.",
    url: "https://vajban.com/about"
});
writePage("./privacy.html", "./dist/privacy.html", {
    description: "حریم خصوصی واج‌بان و افزونۀ آن برای گوگل داکس™: متن شما در مرورگر خودتان بررسی می‌شود و به جایی فرستاده نمی‌شود.",
    url: "https://vajban.com/privacy"
});
writePage("./terms.html", "./dist/terms.html", {
    description: "شرایط استفاده از واج‌بان و افزونۀ آن برای گوگل داکس™.",
    url: "https://vajban.com/terms"
});
writePage("./support.html", "./dist/support.html", {
    description: "پشتیبانی واج‌بان: تماس، گزارش ایراد و راهنمای افزونۀ گوگل داکس™.",
    url: "https://vajban.com/support"
});
// the home-screen app (1.5.2): its name is «واج‌بان», not the page title; icons rendered from
// «و» in Vazirmatn (OFL) on the site's colours (assets/*.png); since 1.24.2 the owner's icon.svg (favicon, home-screen icons) and logo (og-image.png)
for (const f of ["apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "favicon.ico", "favicon.svg", "og-image.png"]) copyFileSync(here(`./assets/${f}`), here(`./dist/${f}`));
writeFileSync(
    here("./dist/manifest.webmanifest"),
    JSON.stringify(
        {
            name: "واج‌بان",
            short_name: "واج‌بان",
            description: "املا و نگارش فارسی طبق دستور خط فرهنگستان",
            lang: "fa",
            dir: "rtl",
            start_url: "/",
            scope: "/",
            display: "standalone",
            theme_color: "#484c36",
            background_color: "#f5f2e8",
            icons: [
                { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
                { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
                { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
                { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }
            ]
        },
        null,
        1
    )
);
writeFileSync(here("./dist/_headers"), `/manifest.webmanifest
  Content-Type: application/manifest+json; charset=utf-8
  Cache-Control: public, max-age=86400
/*.png
  Cache-Control: public, max-age=604800
/app.js
  Cache-Control: public, max-age=31536000, immutable
/app/*
  Cache-Control: public, max-age=31536000, immutable
/spelling-lexicon.json
  Cache-Control: public, max-age=31536000, immutable
/kasra.json
  Cache-Control: public, max-age=31536000, immutable
/kahroba.woff2
  Cache-Control: public, max-age=31536000, immutable
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/gdocs/*
  Cache-Control: public, max-age=3600
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`);
