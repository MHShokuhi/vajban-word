# واج‌بان برای مایکروسافت ورد

A native Word add-in that embeds the offline vajban Persian proofreading engine
and UI in a task pane, with a bridge that reads text from and writes corrections
back into the document. `vajban-src/` is synced from
[MHShokuhi/vajban](https://github.com/MHShokuhi/vajban), a fork of
[NavidBerahmand/vajban](https://github.com/NavidBerahmand/vajban) that carries this
project's fixes; `vajban-word/` is the Word add-in around it, by
[Mohammad H. (Elwë)](https://github.com/MHShokuhi).

## Install

Requirements: Word on Windows (32-bit, 64-bit or ARM64) - Microsoft 365 and
Office LTSC 2024 are the supported targets; Office 2021 works until its support
ends in October 2026. Word 2016/2019 still run the add-in but are past Microsoft
support (ended October 2025) and get no fixes, and Windows 10 is past support
too (October 2025). Needs .NET Framework 4.8 and the WebView2 runtime (present
with current Office/Edge).

Download the installable package from the
[latest release](https://github.com/MHShokuhi/vajban-word/releases/latest)
(`vajban-word.zip`), extract it, then:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

The zip's top level holds only `install.ps1`, `uninstall.ps1`, `README.txt` and
`open-file-security-warning.jpg`; the add-in and the license files are under
`app\`.

Start Word - a «واج‌بان» tab appears in the ribbon. No admin rights are needed:
files go to `%LOCALAPPDATA%\vajban`, registration is per user. To remove:

```powershell
powershell -ExecutionPolicy Bypass -File uninstall.ps1
```

From a repository checkout there is no ready-made package in the tree: run
`.\vajban-word\build.ps1` first (see Development below), then
`.\vajban-word\install.ps1` installs the local build from `vajban-word\dist`.

![Open File - Security Warning](docs/open-file-security-warning.jpg)

## Use

- **فعال** - enable/disable the add-in (ribbon or pane switch).
- **پنل واج‌بان** - open the editor pane; **بررسی انتخاب / بررسی سند** pull the
  selection or the main document text into it (headers, footers, footnotes and
  text boxes are not supported; if a header or footer has text, the pane warns
  that it is not included. Table cell text is included and cell breaks stay in
  place on apply).
- Fix the text in the pane (per-suggestion accept, «درست‌کن», the other editor
  tools), then **اعمال در ورد** or «به ورد بده» in the pane. Write-back is
  diff-based: only changed words are replaced, formatting outside them is
  untouched.
- **Alt+↓ / Alt+↑** - next/previous issue (pane focused), or the floating
  «قبلی/بعدی» pill.
- **⚙** - tracked-changes mode, version, and a check for a newer GitHub release.
- **Ctrl+Z** in Word reverts a whole write-back (one custom undo record).

If the document changes after the text was pulled, applying refuses instead of
overwriting unseen edits.

## Troubleshooting

- **No «واج‌بان» tab in Word** - check `%APPDATA%\vajban\vajban.log`, make sure Word
  was fully closed during install, and restart Word. The add-in's
  `LoadBehavior` must be `3` under
  `HKCU\Software\Microsoft\Office\Word\Addins\Vajban.WordAddin`.
- **The pane is blank or says WebView2 is unavailable** - install the WebView2
  Evergreen runtime from Microsoft, then reopen the pane.
- **Windows shows "Open File - Security Warning"** for `install.ps1` or
  `uninstall.ps1` - click Open (or Run) to continue (see the image above).
  `install.ps1` unblocks only files with a valid signature and prints their
  SHA-256 checksums; compare them with the release notes.
- **Applying refuses** - the document changed after the text was pulled, or the
  change set is too large to apply without losing formatting. Pull again, or
  select a smaller part of the document.
- **32-bit / ARM64 Word** - `install.ps1` picks the matching WebView2 loader
  automatically; if the pane still fails to load, check the log.
- The log is `%APPDATA%\vajban\vajban.log`; settings are in `settings.ini` next to
  it.

## How this repository is maintained

- `vajban-src/` is the vajban source **without its git history**;
  `vajban-src/UPSTREAM.txt` records the synced commit, date, the sync source
  (the fork) and the original upstream.
- A daily GitHub Action ([`sync-upstream.yml`](.github/workflows/sync-upstream.yml))
  checks `MHShokuhi/vajban` (a fork of `NavidBerahmand/vajban`) and, when it
  changed, replaces `vajban-src/` and opens a pull request for review.
- Merging that PR runs [`build.yml`](.github/workflows/build.yml): it builds the
  UI and the add-in, runs the tests, and packages `vajban-word.zip` as a workflow
  artifact. The zip is **not** committed to the repository (the folder is
  gitignored); the only published package is the one attached to a GitHub
  release.
- Locally, the same sync is `.\scripts\sync-upstream.ps1` (then
  `.\vajban-word\build.ps1 -Test`).
- **Releases are manual**: the add-in has its own version in `vajban-word/VERSION`,
  separate from the upstream engine version. Bump it, push,
  then run the [Release workflow](.github/workflows/release.yml) from the Actions
  tab: it builds, tests, packages and publishes `v<version>` with the
  installable zip attached.
  The release notes include the zip's SHA-256/SHA-1/MD5 and, when the
  `VT_API_KEY` repository secret is set, a VirusTotal scan result with a link to
  the report. Without the secret only the checksums are shown.
- Dependency noise is kept down by `.github/dependabot.yml`: GitHub Actions and
  NuGet updates are each grouped into at most one pull request per week.

Repository settings the workflows need: Actions allowed to create pull requests
(Settings → Actions → General → *Allow GitHub Actions to create and approve pull
requests*). CodeQL's *default setup* must stay disabled (Settings → Code security
→ Code scanning): [`.github/workflows/codeql.yml`](.github/workflows/codeql.yml)
uses advanced setup, and having both turned on breaks the CodeQL workflow. This
was disabled manually in the repository settings.

When the CodeQL languages or analysis category change, delete the old
configuration on `main` (Security and quality → Code scanning → an alert →
`main` under "Affected branches" → trash icon → *Save changes*), otherwise every
pull request shows a neutral CodeQL check: "1 configuration not found".

## Development

```powershell
.\vajban-word\build.ps1 -Test     # web UI from vajban-src + C# add-in + tests
.\vajban-word\install.ps1        # register for the current user
```

Building needs Node.js/npm (the web UI; CI pins Node 26), the .NET Framework compiler that ships
with Windows, and the Office PIAs - from the GAC when Office is installed, or
from NuGet via `.\scripts\get-pias.ps1` (CI does this); the small Extensibility PIA is vendored in `vajban-word\pia`. The WebView2 SDK is
downloaded once into `vajban-word\lib`.

Tests:

- `build.ps1 -Test` - diff engine, the Word bridge protocol, the pane↔bridge protocol contract, the release version comparison and the WebView origin rules.
- `npm test -w packages/web` in `vajban-src` - the upstream page suite.
- `build.ps1 -WordTest` (or `vajban-word\tests\WordRoundTripTest.cs`) - live Word round trip (needs Word; skipped with a message otherwise).
- `VAJBAN_SMOKE=1` Word run - end-to-end self test: it opens a new temporary
  document (never the active one), round-trips text through the pane, asserts the
  result and times out on failure; logged to `%APPDATA%\vajban\vajban.log`.

Details for the add-in itself: [`vajban-word/README.md`](vajban-word/README.md).

## Layout

```
.github/workflows/   sync-upstream.yml (daily PR), build.yml (build, test, package artifact), release.yml (manual release)
.github/dependabot.yml  grouped weekly GitHub Actions and NuGet updates
vajban-src/          vajban snapshot from MHShokuhi/vajban (no .git) + UPSTREAM.txt
vajban-word/         Word add-in: C# sources, bridge, build/install/package scripts
scripts/             sync-upstream.ps1, get-pias.ps1, scan-virustotal.ps1
```

## License

The Word add-in in `vajban-word/` is licensed under the
[MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc) - MIT
terms, but no license at all to Anthropic or its affiliates; see
[`vajban-word/LICENSE`](vajban-word/LICENSE). The vajban engine, rules and data
in `vajban-src/` keep their [PolyForm Noncommercial 1.0.0](LICENSE) license
(commercial use needs a license from the author). [`NOTICE`](NOTICE) records who
owns what. The Academy data and Wikipedia-derived models keep their own
non-commercial / CC BY-SA terms - see the upstream README and
`vajban-src/packages/textlint-rule-preset-farhangestan/THIRD_PARTY_NOTICES.md`.
The licensed Kahroba font is not part of this repository (the page falls back to
the bundled Vazirmatn), and it is excluded from the release package.
