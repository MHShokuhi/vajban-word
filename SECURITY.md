# Security Policy

This is a hobby project, but security reports are taken seriously and answered
as soon as possible. The add-in runs locally in Word, so the interesting areas
are the installer scripts, the WebView2 message bridge and file handling.

## Supported versions

Only the latest release gets fixes. Check `vajban-word/VERSION` (or the About
dialog in Word) for your version.

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | No - update first |

## Reporting a vulnerability

Please do **not** open a public issue with exploit details.

1. Preferred: use GitHub's private reporting - go to the
   [Security tab](https://github.com/MHShokuhi/vajban-word/security) and click
   *Report a vulnerability*. That opens a private advisory visible only to the
   maintainer.
2. If that is not available, open a normal issue that only asks for a private
   contact channel, without details.

A useful report includes:

- the add-in version (`vajban-word/VERSION` or the About dialog) and where you
  got it (release zip or a build),
- Word and Windows versions,
- what an attacker can do, and the steps or a small file that reproduces it,
- whether the issue is in the add-in, the bridge, the installer, or the upstream
  engine in `vajban-src/`.

You will usually get an answer within a couple of weeks. If the fix ships in a
release, you are credited in the release notes unless you ask not to be.

## Scope

In scope:

- the Word add-in code in `vajban-word/` (C#, `bridge.js`, PowerShell scripts),
- the WebView2 origin checks, message handling and file paths,
- the release archive and its install/uninstall scripts.

Out of scope / handled upstream:

- the vajban engine and web app in `vajban-src/` - report those at
  [MHShokuhi/vajban](https://github.com/MHShokuhi/vajban) (the fork carrying this
  project's fixes) or [NavidBerahmand/vajban](https://github.com/NavidBerahmand/vajban),
- issues that need an already-compromised machine, physical access, or a
  malicious Word document macro,
- the Windows "Open File - Security Warning" dialog: it is expected for
  downloaded scripts; see the README.

## What the add-in does with data

The add-in works offline. The pane blocks every network request except its
local `https://vajban.local` origin, so nothing in it - including the upstream
report-suggestion feature - reaches the internet. The add-in itself only
contacts `api.github.com` when you press *بررسی نسخهٔ تازه* (check for a new
release), and it never downloads or installs anything by itself.

Document text stays in Word and the local WebView2 pane; no document text is
sent over the network. The pane keeps an editor draft in page storage
(`localStorage`, key `vajban:draft`); the bridge clears it when text is pulled,
after an apply and when the page exits, but the WebView2 profile
(`%LOCALAPPDATA%\vajban\webview2`) may retain cache and other page storage
across sessions until you uninstall or delete it. `%APPDATA%\vajban\vajban.log`
records events and errors, not document text. There is no telemetry. The privacy
page in the pane has the details.
