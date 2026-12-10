# افزونهٔ واج‌بان برای گوگل داکس

- `apps-script/`: سه پرونده‌ای که در پروژهٔ `script.google.com` چسبانده می‌شود (`Code.gs`، `Sidebar.html`، `appsscript.json`).
- `src/engine.ts` و `build.mjs`: موتور ستون کنار سند. ساختن سایت (`npm run build:site -w packages/web`) آن را در
  `dist/gdocs/engine.js` و `dist/gdocs/lexicon.js` می‌گذارد و vajban.com آن را می‌دهد؛ پس افزونه با هر انتشار سایت
  به‌روز می‌شود و لازم نیست دوباره به بررسی گوگل برود.
- متن سند فقط در مرورگر نویسنده بررسی می‌شود. اجازه‌ها: فقط همین سند (`documents.currentonly`) و نشان دادن ستون
  (`script.container.ui`).
- آزمون: `npm test -w packages/gdocs` (موتور ساخته‌شده را مثل ستون بار می‌کند و چند متن را بررسی می‌کند).
