# واج‌بان برای مایکروسافت ورد

Offline Word add-in that embeds the real vajban web app (Persian proofreading
engine + UI) in a Word task pane, plus a thin bridge that moves text between
the document and the pane.

Works inside Microsoft Word on Windows (Microsoft 365 and Office LTSC 2024 are
the supported targets), fully offline after installation. The Kahroba font
falls back to the bundled Vazirmatn (the licensed font is not in the upstream
repository).

## Requirements

- Microsoft Word on Windows (32-bit, 64-bit or ARM64)
- .NET Framework 4.8 (ships with Windows 10/11 and Office)
- WebView2 runtime (present with current Office/Edge; otherwise install the
  Evergreen runtime from Microsoft)
- For building: the vajban source snapshot (`..\vajban-src`), Node.js/npm,
  and the .NET Framework compiler that ships with Windows

Microsoft 365 and Office LTSC 2024 are the supported targets; Office 2021
support ends in October 2026. Word 2016/2019 and Windows 10 are already past
support (October 2025): the add-in still runs there but gets no fixes.

## Build and install

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1      # web UI + C# add-in
powershell -ExecutionPolicy Bypass -File .\install.ps1    # current user, no admin
```

Start Word: a «واج‌بان» tab appears in the ribbon. To remove:

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1   # -KeepSettings to keep settings/log
```

`build.ps1` applies targeted patches to the web sources while bundling (hover
hit-test throttling, external-load handling, no auto-fix on external load, and
the RTL bracket guard: a `reversedBracket` filter in `lint()` that hides
punctuation reports about reversed bracket pairs) and restores every patched
file afterwards.
In CI a patch whose anchor is missing fails the build; locally it is skipped
with a warning and the build continues unpatched.

Files go to `%LOCALAPPDATA%\vajban`; settings and the log live in
`%APPDATA%\vajban`. `install.ps1` unblocks only downloaded files with a valid
signature and prints their SHA-256 checksums - compare them with the release
notes.

`package.ps1` builds the release zip. Its top level holds only `install.ps1`,
`uninstall.ps1`, `README.txt` and `open-file-security-warning.jpg`; `app\`
holds the built add-in (`dist\`), `VajbanCommon.psm1`, `LICENSE`, `NOTICE` and
`LICENSE-MITNC.txt`. It leaves out the licensed Kahroba font, the Google Docs
sidebar and the Word round-trip binary. The zip lands in `release\`, which is
gitignored and not committed: CI uploads it as a workflow artifact and the
manual Release workflow attaches it to the GitHub release.

`pages\` holds the Word-specific privacy and terms pages copied over the
upstream Google Docs ones. WebView2 messages are accepted only from
`https://vajban.local`, every other network request is blocked, and navigation
away from it is blocked (external web links open in the default browser).

## Using the add-in

- **فعال** (ribbon or pane switch): enables/disables the add-in. Disabled means
  the pane closes and the other buttons are off; re-enable from the ribbon.
- **پنل واج‌بان**: opens the task pane with the full vajban editor.
- **بررسی انتخاب / بررسی سند**: pull the selection or the main document text
  into the pane. Headers, footers, footnotes and text boxes are not supported
  (the pane warns when a header/footer has text); table cells, merged cells and
  nested tables are read and edited, including a selection that spans a whole
  table, and cell/row marks stay in place on apply. Pulling again while the pane
  has unsaved edits asks for confirmation first.
- Fix the text in the pane (per-suggestion accept, «درست‌کن», the other editor
  tools), then **اعمال در ورد** (or «به ورد بده» in the pane).
- Write-back is diff-based: only changed words are replaced, so formatting,
  headings, tables and styles elsewhere in the document are untouched.
- **⚙ in the pane**: tracked-changes mode (Word revisions), version, and a
  manual check for a newer GitHub release.
- **Navigating long documents**: the floating «قبلی/بعدی» pill under the text
  moves through the suggestions (it opens the review note and follows its
  order), with `Alt+ArrowDown` / `Alt+ArrowUp` as shortcuts. They only fire
  while the pane has focus, so no Word shortcut conflicts.
- One `Ctrl+Z` in Word reverts a whole write-back (a single custom undo record).

The licensed Kahroba font is used when present: put `Kahroba-VF.woff2` in
`ui\fonts\` (or `ui\`) before building; `build.ps1` keeps it across rebuilds as
`ui\kahroba.woff2`. Otherwise the page uses the bundled Vazirmatn. The font is
never included in the release package.

If the document changes after the text was pulled, applying refuses and asks
you to pull again - it never overwrites unseen edits.

### Word limitations (by design)

- Only the main document story is read. Headers, footers, footnotes, endnotes,
  comments and text boxes are never pulled; the pane warns when such stories
  carry text.
- Table structure is preserved, not created: word-level fixes inside cells
  (including merged and nested cells) apply, but adding/removing rows or columns
  from the pane is not supported. Field results and embedded objects are refused
  rather than overwritten; convert a field to plain text with `Ctrl+Shift+F9` if
  you need to edit its result. Locked content controls and protected cells are
  refused by Word itself and the whole write-back is rolled back.
- Protected documents are refused before any edit is attempted.
- Very large or heavily rewritten texts are refused (`approximate` diff) so
  formatting is never silently lost; pull a smaller selection instead.

Digits may *look* Persian in Word (۱۹۵۴) while the text is Latin (1954): Word's
own numeral display setting (File → Options → Advanced → Show document content →
Numeral) changes the glyphs on screen only. The add-in never converts Latin
digits on import; the underlying text stays `1954`.

Word stores a bracket pair inside right-to-left text in visual order, e.g.
`او همچنین ]در نامه‌ای به سال 1954[ گفته بود` (Word mirrors it on screen). The
add-in leaves such a reversed pair exactly as stored on import and export; no
fix, card or «درست‌کن» touches it. Ordered pairs keep their normal fixes.

## Checking for a new release (manual only)

Nothing checks by itself. Press «بررسی نسخهٔ تازه» (ribbon or pane settings) and
the add-in asks GitHub for the latest release of `MHShokuhi/vajban-word`,
compares it with the installed version, and - if it is newer - shows a button
that opens the release page with a short update note.

It never downloads or installs anything. To update: close Word, download the
new package from the release page, extract it and run `install.ps1` again;
settings and the log stay in `%APPDATA%\vajban`.

To update the source snapshot (synced from `MHShokuhi/vajban`, a fork of
`NavidBerahmand/vajban`), run `..\scripts\sync-upstream.ps1` and then
`.\build.ps1 -Test`.

## Layout

```
vajban-word/
  src\WordAddin\      C# COM add-in
    Connect.cs        ribbon, toggle, task pane lifecycle, Word <-> pane routing
    TaskPaneControl.cs WebView2 host + message bridge
    WordDocument.cs   read/apply text in Word (diff-based, tracked changes, undo)
    Diff.cs           word-level Myers diff
    ReleaseChecker.cs GitHub release check (never downloads anything)
    InstalledVersion.cs  upstream commit recorded in version.ini
    Smoke.cs          VAJBAN_SMOKE end-to-end self test
    Ribbon.xml        ribbon definition (embedded resource)
  ui\                 built offline vajban page + bridge.js/bridge.css
  lib\                WebView2 SDK assemblies + loaders
  keys\               strong-name key
  pia\                Extensibility.dll (Office PIA, build-time only)
  dist\               build output (what install.ps1 copies)
  tests\              diff, bridge, release version and Word round-trip tests
  build.ps1 install.ps1 uninstall.ps1 package.ps1
```

## Tests

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1 -Test   # diff, bridge, protocol contract, release version and WebView origin tests
```

Word round-trip (needs Word installed) - easiest via `.\build.ps1 -WordTest`, which
compiles and runs it and skips with a message when Word is unavailable; by hand:

```powershell
# from the repo root, with the built add-in in vajban-word\dist
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /out:vajban-word\dist\WordRoundTripTest.exe `
  /r:vajban-word\dist\Vajban.WordAddin.dll `
  /r:"$env:WINDIR\assembly\GAC_MSIL\Microsoft.Office.Interop.Word\15.0.0.0__71e9bce111e9429c\Microsoft.Office.Interop.Word.dll" `
  /r:"$env:WINDIR\assembly\GAC_MSIL\office\15.0.0.0__71e9bce111e9429c\office.dll" `
  vajban-word\tests\WordRoundTripTest.cs
vajban-word\dist\WordRoundTripTest.exe
```

End-to-end self test inside Word (opens a new temporary document - never the
active one - round-trips text through the pane, asserts the result and fails on
a timeout; logs to `%APPDATA%\vajban\vajban.log`):

```powershell
$env:VAJBAN_SMOKE = '1'
$word = New-Object -ComObject Word.Application
$word.Visible = $true
Start-Sleep -Seconds 25
$word.Quit()
Get-Content "$env:APPDATA\vajban\vajban.log"
```

## License and sources

The Word add-in is by [Mohammad H. (Elwë)](https://github.com/MHShokuhi) and
licensed under the
[MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc): see
[`LICENSE`](LICENSE). The vajban engine, rules and data come from
[github.com/NavidBerahmand/vajban](https://github.com/NavidBerahmand/vajban)
and keep its [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)
license (commercial use needs a license from the author). The Academy data is
used under its non-commercial terms; see the upstream README and
`THIRD_PARTY_NOTICES.md`, and the repository [`NOTICE`](../NOTICE) for the
copyright split. WebView2 SDK: Microsoft, BSD-style license.
