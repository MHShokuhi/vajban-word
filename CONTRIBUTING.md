# Contributing

Thanks for taking a look. This repository has two parts and they are maintained
differently:

| Folder | What it is | License |
| --- | --- | --- |
| `vajban-word/` | The Microsoft Word add-in: C# COM add-in, WebView2 pane, bridge, build/install scripts, tests | MITNC-1.0 |
| `vajban-src/` | A snapshot of the vajban web app and Persian proofreading engine, synced from `MHShokuhi/vajban` | PolyForm Noncommercial 1.0.0 |

## Please do not edit `vajban-src/`

`vajban-src/` is replaced automatically (daily workflow or
`scripts/sync-upstream.ps1`) with the latest snapshot of
[MHShokuhi/vajban](https://github.com/MHShokuhi/vajban), which is a fork of
[NavidBerahmand/vajban](https://github.com/NavidBerahmand/vajban). Any local edit
there will be overwritten.

Send engine, rule or web-page changes to the upstream fork instead:
<https://github.com/MHShokuhi/vajban>. The Word-specific pages
(`vajban-word/pages/`) and the bridge (`vajban-word/ui/bridge.js`) do live here.

## Setup

Requirements: Windows with Microsoft Word, .NET Framework 4.8, Node.js/npm.
Building with Office installed finds the Office PIAs in the GAC; without Office,
run `.\scripts\get-pias.ps1` and set `VAJBAN_PIA_DIR` as it prints.

```powershell
.\vajban-word\build.ps1 -Test     # web UI + C# add-in + tests
.\vajban-word\install.ps1        # register for the current user
.\vajban-word\uninstall.ps1      # remove it
```

Other useful commands:

- `npm test -w packages/web` in `vajban-src` - the upstream page suite.
- `vajban-word\tests\WordRoundTripTest.cs` - live Word round trip (needs Word).
- `VAJBAN_SMOKE=1` Word run - end-to-end pane + bridge smoke test, logged to
  `%APPDATA%\vajban\vajban.log`.

See [README.md](README.md) and [vajban-word/README.md](vajban-word/README.md) for
the full details.

## Making a change

1. Fork the repository and open an issue first for anything larger than a small
   fix, so we can agree on the direction before you spend time on it.
2. Branch from `main`, keep the change focused, and match the style around you
   (C# in `vajban-word/src`, PowerShell in the scripts, plain JS in `bridge.js`).
3. Add or update a test when it makes sense:
   - `vajban-word/tests/DiffTest.cs` for the diff engine,
   - `vajban-word/tests/bridge-test.cjs` for the pane bridge,
   - `vajban-word/tests/ReleaseTest.cs` / `WebOriginTest.cs` for the small helpers.
4. Run `.\vajban-word\build.ps1 -Test` before opening the pull request. If your
   change touches the web side, also run `npm test -w packages/web`.
5. If you changed behavior that users see, update the README that documents it.

Do not commit build output (`dist/`, `ui/*`, `lib/`, `.build/`) or the generated
release package (`vajban-word/release/` is gitignored). CI rebuilds the package
as a workflow artifact; the manual Release workflow attaches it to the GitHub
release. Bump `vajban-word/VERSION` only when a release is being prepared.

## Pull requests

Use the pull request template. Small, explained diffs are merged fastest. CI
builds, tests and runs CodeQL on every pull request; a red check should be fixed
before review. Maintainer questions are normal, not a rejection.

## Commit messages

Short, imperative, sentence case, for example:

```
Fix the apply button staying enabled after a write-back
```

```
Document the release workflow
```

Group unrelated changes into separate commits.

## Licensing

By contributing to the add-in you agree that your changes are licensed under the
MIT + NO CLAUDE License (MITNC-1.0) used by `vajban-word/` (see
`vajban-word/LICENSE`). Do not copy code, fonts or data with an incompatible
license into the repository. The upstream engine keeps its PolyForm
Noncommercial terms - see `NOTICE`.

## Questions

Open an issue or use [GitHub Discussions](https://github.com/MHShokuhi/vajban-word/discussions)
if it is enabled. For security problems read [SECURITY.md](SECURITY.md) first.
