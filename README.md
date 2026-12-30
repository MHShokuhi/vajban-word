# واج‌بان برای مایکروسافت ورد

A native Word add-in that embeds the offline vajban Persian proofreading engine
and UI in a task pane, with a bridge that reads text from and writes corrections
back into the document. `vajban-src/` is synced from
[MHShokuhi/vajban](https://github.com/MHShokuhi/vajban), a fork of
[NavidBerahmand/vajban](https://github.com/NavidBerahmand/vajban) that carries this
project's fixes; `vajban-word/` is the Word add-in around it, by
[Mohammad H. (Elwë)](https://github.com/MHShokuhi).

## Install

Download the installable package from the
[latest release](https://github.com/MHShokuhi/vajban-word/releases/latest)
(`vajban-word.zip`), extract it, then:

Go inside the extracted folder, right click on `install.ps1` file
and click `Run with PowerShell` to install (make sure Word is closed).

or

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

Start Word - a «واج‌بان» tab appears in the ribbon. No admin rights are needed.
To remove, run `uninstall.ps1`.

You might see this warning, untick as the picture and press Open.

![Open File - Security Warning](docs/open-file-security-warning.jpg)

## Use

Ribbon buttons: **فعال** (enable/disable), **پنل واج‌بان** (editor pane),
**بررسی انتخاب / بررسی سند** (pull selection or document text) and
**اعمال در ورد** (write back). Write-back is diff-based, so formatting outside
changed words is untouched, and one **Ctrl+Z** in Word reverts a whole
write-back. If the document changed after the pull, applying refuses instead of
overwriting unseen edits.

Requirements, every button, keyboard shortcuts and Word limitations are covered
in [`vajban-word/README.md`](vajban-word/README.md).

## Troubleshooting

- **No «واج‌بان» tab in Word** - check `%APPDATA%\vajban\vajban.log` (also where
  settings live in `settings.ini`), make sure Word was fully closed during
  install, and restart Word.
- **The pane is blank or says WebView2 is unavailable** - install the WebView2
  Evergreen runtime from Microsoft, then reopen the pane.
- **Windows shows "Open File - Security Warning"** for `install.ps1` or
  `uninstall.ps1` - click Open (or Run) to continue (see the image above).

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
  tab: it builds, tests, packages and publishes as `vajban-word <version>` with the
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

Tests: `build.ps1 -Test` covers diff engine, the Word bridge, the pane↔bridge
protocol contract, the release version comparison and the WebView origin rules.
`build.ps1 -WordTest` runs the live Word round trip (skipped when Word is
missing), and a Word run with `VAJBAN_SMOKE=1` runs the end-to-end self test.
`npm test -w packages/web` in `vajban-src` runs the upstream page suite.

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
