<#
.SYNOPSIS
    Builds the vajban-word add-in for Word: the offline web UI, then the C# assembly.

.DESCRIPTION
    Needs the vajban repository next to this folder (..\vajban-src by default),
    Node.js/npm for the web UI, and the .NET Framework 4.x compiler that ships
    with Windows. The WebView2 SDK is downloaded once from nuget.org.

.PARAMETER SkipWeb
    Reuse the ui folder as it is (only rebuild the C# assembly).

.PARAMETER RepoRoot
    Path to the vajban repository checkout.

.PARAMETER WordTest
    Also compile and run tests\WordRoundTripTest.cs against the built add-in.
    Needs Microsoft Word installed; skipped with a message otherwise.
#>
param(
    [switch]$SkipWeb,
    [switch]$Test,
    [switch]$WordTest,
    [switch]$NoPause,
    [string]$RepoRoot
)

$ErrorActionPreference = 'Stop'
trap {
    Write-Host ''
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $RepoRoot) { $RepoRoot = Join-Path (Split-Path -Parent $here) 'vajban-src' }

$uiDir = Join-Path $here 'ui'
$distDir = Join-Path $here 'dist'
$libDir = Join-Path $here 'lib'
$srcDir = Join-Path $here 'src\WordAddin'
$keysDir = Join-Path $here 'keys'
$buildDir = Join-Path $here '.build'
$snk = Join-Path $keysDir 'Vajban.snk'
$utf8 = New-Object Text.UTF8Encoding($false)

# The WebView2 SDK version has a single source: the csproj (Dependabot bumps it
# there), so this script can never download an SDK that differs from the
# analysis project. There is no version-specific hash to maintain: the files
# copied out of the SDK must carry a valid Microsoft signature instead.
$csproj = Join-Path $here 'Vajban.WordAddin.csproj'
$webView2Version = $null
if (Test-Path $csproj) {
    $csprojMatch = [regex]::Match([IO.File]::ReadAllText($csproj), 'Include="Microsoft\.Web\.WebView2"\s+Version="([^"]+)"')
    if ($csprojMatch.Success) { $webView2Version = $csprojMatch.Groups[1].Value }
}
if (-not $webView2Version) { throw "could not read the Microsoft.Web.WebView2 version from $csproj" }

# The add-in's own version (separate from the upstream vajban engine version):
# edit vajban-word\VERSION, then trigger the "Release" workflow on GitHub.
$versionFile = Join-Path $here 'VERSION'
$pluginVersion = if (Test-Path $versionFile) { (Get-Content $versionFile -Raw).Trim() } else { '0.0.0' }
if ($pluginVersion -notmatch '^\d+\.\d+\.\d+$') { throw "vajban-word\VERSION must look like 1.0.0 (got '$pluginVersion')" }
$versionParts = $pluginVersion.Split('.') + @('0')
$assemblyVersion = ($versionParts[0..3] -join '.')

$framework = if (Test-Path "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe") {
    "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
} else {
    "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319"
}
$csc = Join-Path $framework 'csc.exe'

New-Item -ItemType Directory -Force $uiDir, $libDir, $keysDir, $buildDir | Out-Null
# a concurrent build may still be writing dist: retry once instead of failing
try { if (Test-Path $distDir) { Remove-Item $distDir -Recurse -Force } }
catch {
    Write-Warning "could not clean dist ($($_.Exception.Message)); retrying once ..."
    Start-Sleep -Milliseconds 500
    if (Test-Path $distDir) { Remove-Item $distDir -Recurse -Force }
}
New-Item -ItemType Directory -Force $distDir | Out-Null

# ---- web UI ---------------------------------------------------------------
if (-not $SkipWeb) {
    if (-not (Test-Path (Join-Path $RepoRoot 'packages\web\package.json'))) {
        throw "vajban repo not found at $RepoRoot (use -RepoRoot)."
    }
    if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
        Write-Host 'npm ci ...'
        Push-Location $RepoRoot
        try { npm ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' } } finally { Pop-Location }
        # newer npm versions skip dependency install scripts; esbuild needs its binary
        if (Test-Path (Join-Path $RepoRoot 'node_modules\esbuild\install.js')) {
            Push-Location $RepoRoot
            try {
                node node_modules/esbuild/install.js
                if ($LASTEXITCODE -ne 0) { throw 'the esbuild install script failed' }
            }
            finally { Pop-Location }
        }
    }
    # the licensed Kahroba font may be dropped into ui\fonts: keep it across rebuilds
    $kahroba = Get-ChildItem $uiDir -Recurse -Filter 'kahroba*.woff2' -ErrorAction SilentlyContinue | Select-Object -First 1
    $kahrobaBytes = if ($kahroba) { [IO.File]::ReadAllBytes($kahroba.FullName) } else { $null }

    # Word pane: the page's hover hit test walks every marked span on every mousemove.
    # Several small source patches follow (hover test, Word's text load, RTL bracket
    # guard). They are applied to the vajban-src sources and the file is restored
    # afterwards: the sources are never left patched, not even on an exception.
    $appTs = Join-Path $RepoRoot 'packages\web\src\app.ts'
    $appBackup = Join-Path $buildDir 'app.ts.orig'
    # Every patch below inserts one of these markers. A killed build leaves app.ts
    # patched; the backup holds the clean text (it is written before the first
    # patch). Restore only when a marker proves the current file is our patched
    # output: a real edit made after the interrupted build must never be lost.
    $patchMarkers = @(
        '(Word pane: cheap, throttled)',
        'vjbExternal',
        'pendingAuto = external ? "none"',
        'function reversedBracket',
        '!reversedBracket(m, text)'
    )
    if (Test-Path $appBackup) {
        $backupText = [IO.File]::ReadAllText($appBackup)
        $currentText = [IO.File]::ReadAllText($appTs)
        $looksPatched = @($patchMarkers | Where-Object { $currentText.Contains($_) }).Count -gt 0
        if ($currentText -eq $backupText) {
            Remove-Item $appBackup -Force
        }
        elseif ($looksPatched) {
            [IO.File]::WriteAllText($appTs, $backupText, $utf8)
            Remove-Item $appBackup -Force
            Write-Host 'restored app.ts from an interrupted build'
        }
        else {
            Write-Warning "app.ts differs from the interrupted build's backup but has no patch marker (a real edit?); keeping the current file and dropping $appBackup"
            Remove-Item $appBackup -Force
        }
    }
    function Set-AppPatch([string]$patchAnchor, [string]$patchReplacement, [string]$what) {
        $text = [IO.File]::ReadAllText($appTs)
        $normalized = $text.Replace("`r`n", "`n")
        if (-not $normalized.Contains($patchAnchor)) {
            if ($env:VAJBAN_STRICT_PATCH -eq '1' -or $env:GITHUB_ACTIONS -eq 'true') {
                throw "$what patch anchor not found in vajban-src app.ts (upstream changed); update build.ps1 or upstream the fix"
            }
            Write-Warning "$what patch anchor not found (upstream changed); building unpatched"
            return
        }
        $patched = $normalized.Replace($patchAnchor, $patchReplacement)
        if ($text.Contains("`r`n")) { $patched = $patched.Replace("`n", "`r`n") }
        [IO.File]::WriteAllText($appTs, $patched, $utf8)
        Write-Host "patched: $what"
    }
    $originalApp = [IO.File]::ReadAllText($appTs)
    # from here on an exception must never leave the sources patched
    [IO.File]::WriteAllText($appBackup, $originalApp, $utf8)
    try {
    $normalizedApp = $originalApp.Replace("`r`n", "`n")
    $anchor = @(
        '// a pointer over a marked word says it can be clicked',
        'box.addEventListener("mousemove", (ev) => {',
        '    box.style.cursor = spanAt(ev.clientX, ev.clientY) >= 0 ? "pointer" : "";',
        '});'
    ) -join "`n"
    $replacement = @(
        '// a pointer over a marked word says it can be clicked (Word pane: cheap, throttled)',
        'let hoverAt = 0;',
        'function spanAtCursor(x: number, y: number): number {',
        '    const off = offsetAtPoint(x, y);',
        '    if (off === null) return spanAt(x, y);',
        '    for (let k = 0; k < spans.length; k++) {',
        '        const sp = spans[k];',
        '        if (sp.s - 2 > off || off > sp.e + 2) continue;',
        '        if (markRects(k).some((r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top && y <= r.bottom)) return k;',
        '    }',
        '    return -1;',
        '}',
        'box.addEventListener("mousemove", (ev) => {',
        '    const now = performance.now();',
        '    if (now - hoverAt < 120) return;',
        '    hoverAt = now;',
        '    box.style.cursor = spanAtCursor(ev.clientX, ev.clientY) >= 0 ? "pointer" : "";',
        '});'
    ) -join "`n"
    if ($normalizedApp.Contains($anchor)) {
        $patched = $normalizedApp.Replace($anchor, $replacement)
        if ($originalApp.Contains("`r`n")) { $patched = $patched.Replace("`n", "`r`n") }
        [IO.File]::WriteAllText($appBackup, $originalApp, $utf8)
        [IO.File]::WriteAllText($appTs, $patched, $utf8)
        Write-Host 'patched: hover hit test'
    } else {
        # an unpatched build is silently slow in the pane: fail CI loudly instead
        if ($env:VAJBAN_STRICT_PATCH -eq '1' -or $env:GITHUB_ACTIONS -eq 'true') {
            throw 'hover patch anchor not found in vajban-src app.ts (upstream changed); update the patch anchor in build.ps1 or upstream the fix'
        }
        Write-Warning 'hover patch anchor not found (upstream changed); building unpatched'
    }

    # Word pane: a text pulled from Word is a load, not typing, so the page must
    # not run its automatic fixes over it. Patching keeps vajban-src syncable;
    # restored below.
    $typeAnchor = '    const type = (ev as InputEvent).inputType ?? "";'
    $typeReplacement = @(
        '    const external = (ev as InputEvent & { vjbExternal?: boolean }).vjbExternal === true;',
        '    const type = (ev as InputEvent).inputType ?? "";'
    ) -join "`n"
    Set-AppPatch $typeAnchor $typeReplacement 'external Word load'
    $autoAnchor = '        pendingAuto = pasted || pendingAuto === "all" ? "all" : "typing";'
    $autoReplacement = '        pendingAuto = external ? "none" : pasted || pendingAuto === "all" ? "all" : "typing";'
    Set-AppPatch $autoAnchor $autoReplacement 'no auto-fix on external Word load'
    # Word stores an RTL bracket pair in logical order as «]متن[» (the display
    # mirrors it). The punctuation rule reads that as a lone close then a lone
    # open and wants to move the spaces outside, turning «او همچنین ]در ... سال
    # 1954[ گفته بود» into «او همچنین] در ... [گفته بود». Hide its reports for
    # such reversed pairs.
    $lintAnchor = 'function lint(text: string, autoOnly = false): Promise<Msg[]> {'
    $lintReplacement = @(
        '/**',
        ' * A punctuation report on a reversed bracket pair: RTL text can store «]متن[»',
        ' * (the display mirrors it), so the rule reads a lone close then a lone open and',
        ' * moving a space puts it on the wrong side. A bracket is part of a reversed',
        ' * pair when it pairs up in the opposite direction and not in the normal one; a',
        ' * bracket that pairs normally, or has no partner of its type, keeps its report.',
        ' */',
        'function reversedBracket(m: Msg, text: string): boolean {',
        '    if (m.ruleId !== "punctuation") return false;',
        '    if (!/^(?:[\u2062-\u2064]*)(?:داخل پرانتز و گیومه|«[()[\]{}]» (?:باز شده و بسته نشده است|بسته شده ولی باز نشده است))/.test(m.message)) return false;',
        '    const r = m.range;',
        '    const at = text.slice(r[0], r[1]).search(/[[\](){}]/);',
        '    if (at < 0) return false;',
        '    const i = r[0] + at;',
        '    const pair: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{" };',
        '    const paired = (flipped: boolean): boolean => {',
        '        const stack: number[] = [];',
        '        for (let k = 0; k < text.length; k++) {',
        '            const c = text[k];',
        '            if (!pair[c]) continue;',
        '            if ((flipped ? ")]}" : "([{").includes(c)) { stack.push(k); continue; }',
        '            const o = stack.pop();',
        '            if (o !== undefined && pair[text[o]] === c && (o === i || k === i)) return true;',
        '        }',
        '        return false;',
        '    };',
        '    return !paired(false) && paired(true);',
        '}',
        'function lint(text: string, autoOnly = false): Promise<Msg[]> {'
    ) -join "`n"
    Set-AppPatch $lintAnchor $lintReplacement 'reversed RTL bracket guard'
    $lintBodyAnchor = '    return lintText(kernel, text, settings(), false, autoOnly);'
    $lintBodyReplacement = @(
        '    return lintText(kernel, text, settings(), false, autoOnly).then((msgs) => msgs.filter((m) => !reversedBracket(m, text)));'
    ) -join "`n"
    Set-AppPatch $lintBodyAnchor $lintBodyReplacement 'hide reversed RTL bracket reports'

        Write-Host 'building the web UI ...'
        Push-Location $RepoRoot
        try {
            npm run build:site -w packages/web
            if ($LASTEXITCODE -ne 0) { throw 'the web build failed' }
        }
        finally { Pop-Location }
    }
    finally {
        # restore, then drop the backup only when the restore actually worked
        try {
            [IO.File]::WriteAllText($appTs, $originalApp, $utf8)
            if ([IO.File]::ReadAllText($appTs) -eq $originalApp -and (Test-Path $appBackup)) { Remove-Item $appBackup -Force }
        }
        catch {
            Write-Warning "could not restore $appTs ($($_.Exception.Message)); the original text is in $appBackup - run scripts\sync-upstream.ps1 before committing"
        }
    }

    Get-ChildItem $uiDir -Force | Where-Object { $_.Name -notin 'bridge.js', 'bridge.css' } | Remove-Item -Recurse -Force
    # the Google Docs sidebar is not used by the Word add-in
    Get-ChildItem (Join-Path $RepoRoot 'packages\web\dist') -Force |
        Where-Object { $_.Name -notin '_headers', 'gdocs' } |
        Copy-Item -Destination $uiDir -Recurse -Force
    if ($kahrobaBytes) {
        [IO.File]::WriteAllBytes((Join-Path $uiDir 'kahroba.woff2'), $kahrobaBytes)
        Write-Host 'kept the Kahroba font'
    }

    $indexPath = Join-Path $uiDir 'index.html'
    $html = [IO.File]::ReadAllText($indexPath)
    if ($html -notmatch 'bridge\.js') {
        $tags = "`n<link rel=`"stylesheet`" href=`"bridge.css`">`n<script src=`"bridge.js`" defer></script>"
        $anchor = '<style>html,body{margin:0}</style>'
        if ($html.Contains($anchor)) { $html = $html.Replace($anchor, $anchor + $tags) }
        else { $html = $html.Replace('</html>', $tags + "`n</html>") }
        if ($html -notmatch 'bridge\.js') { throw 'could not inject the bridge into index.html' }
        [IO.File]::WriteAllText($indexPath, $html, (New-Object Text.UTF8Encoding($false)))
    }

    # contract checks: the bridge hangs off upstream hooks; fail the build loudly
    # instead of shipping a pane whose bar or navigator silently does nothing
    foreach ($id in 'id="text"', 'id="review"', 'id="popover"') {
        if ($html -notmatch [regex]::Escape($id)) { throw "ui\index.html is missing $id (bridge hook gone?)" }
    }
    if (Test-Path (Join-Path $uiDir 'gdocs')) { throw 'the Google Docs sidebar leaked into ui\' }
    foreach ($required in 'bridge.js', 'bridge.css', 'app.js', 'spelling-lexicon.json') {
        if (-not (Test-Path (Join-Path $uiDir $required))) { throw "ui\$required missing after web build" }
    }
    # keep in sync with MARK_NAMES in ui\bridge.js (vb-zwnj is decorative upstream, excluded there too)
    $appJs = [IO.File]::ReadAllText((Join-Path $uiDir 'app.js'))
    foreach ($mark in 'vb-red', 'vb-yellow', 'vb-blue', 'vb-red-open', 'vb-yellow-open', 'vb-blue-open', 'vb-sentence', 'vb-sentence-open') {
        if (-not $appJs.Contains($mark)) { throw "built app.js is missing highlight '$mark' (bridge nav list out of sync)" }
    }
    Write-Host "ui ready: $uiDir"
} elseif (-not (Test-Path (Join-Path $uiDir 'index.html'))) {
    throw "no ui\index.html; run without -SkipWeb first."
}

# ---- content security policy -----------------------------------------------
# Defense in depth: the WebView only loads the page's own files (the native
# side separately blocks all non-local network traffic). The policy is
#   default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
#   img-src 'self' data:; font-src 'self' data:; connect-src 'self';
#   object-src 'none'; base-uri 'none'; form-action 'none'
# (since 1.25.5 the page loads app.js in parts and runs them as one Blob; when the
# HTML does that, script-src also allows blob:, which only the page itself can make)
# form-action does not fall back to default-src: without it a form or a
# navigation could replace the pane with a remote page.
# 'unsafe-inline' for styles is needed: the page ships its CSS in <style>
# blocks and sets style attributes. The inline <script> blocks (theme choice,
# loading veil) are essential - the veil script defines window.vajbanLoad,
# which app.js calls - so instead of allowing 'unsafe-inline' scripts, each
# inline block's exact SHA-256 is allowed. The hashes are computed from the
# final HTML on every build, so an upstream change cannot silently break them.
# the HTML parser normalizes CRLF to LF before hashing inline scripts: hash the
# same text, or a CRLF checkout (-SkipWeb) would silently break the CSP hashes
function Normalize-HtmlNewlines([string]$text) {
    return $text.Replace("`r`n", "`n").Replace("`r", "`n")
}

function Get-InlineScriptHashes([string]$text) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        foreach ($m in [regex]::Matches($text, '(?s)<script\b(?![^>]*\bsrc=)[^>]*>(.*?)</script>')) {
            'sha256-' + [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($m.Groups[1].Value)))
        }
    }
    finally { $sha.Dispose() }
}

$indexPath = Join-Path $uiDir 'index.html'
$html = Normalize-HtmlNewlines ([IO.File]::ReadAllText($indexPath))
$markup = [regex]::Replace($html, '(?s)<(script|style)\b.*?</\1>', '')
$inlineHandlers = [regex]::Matches($markup, '<[^>]*\son[a-z]+\s*=')
if ($inlineHandlers.Count -gt 0) {
    throw ('index.html has inline event handler(s) the CSP would block: ' + (($inlineHandlers | ForEach-Object Value) -join ', '))
}
if ($markup -match '<script[^>]*\ssrc\s*=\s*"data:') { throw 'index.html loads a data: script; the CSP would block it' }

$scriptSrc = "'self'"
if ($html -match 'createObjectURL\s*\(\s*new\s+Blob') { $scriptSrc += ' blob:' }
foreach ($h in Get-InlineScriptHashes $html) { $scriptSrc += " '$h'" }
$csp = "default-src 'self'; script-src $scriptSrc; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"

# An existing meta is not trusted: it must carry exactly the policy computed
# from this HTML (hashes included), otherwise it is replaced. Accepting it
# silently would let a stale or weakened policy ship.
$existingMeta = [regex]::Match($html, '(?is)<meta\b[^>]*\bhttp-equiv\s*=\s*["'']Content-Security-Policy["''][^>]*>')
if ($existingMeta.Success) {
    $existingContent = [regex]::Match($existingMeta.Value, '(?is)\bcontent\s*=\s*(?<q>["''])(?<v>.*?)\k<q>')
    if (-not $existingContent.Success) { throw "the Content-Security-Policy meta in index.html has no content attribute: $($existingMeta.Value)" }
    if ($existingContent.Groups['v'].Value -ne $csp) {
        $html = $html.Replace($existingMeta.Value, "<meta http-equiv=`"Content-Security-Policy`" content=`"$csp`">")
        [IO.File]::WriteAllText($indexPath, $html, $utf8)
        Write-Host 'replaced: Content-Security-Policy (the existing meta did not match the policy build.ps1 computes)'
        Write-Host "  was: $($existingContent.Groups['v'].Value)"
        Write-Host "  now: $csp"
    }
    else {
        Write-Host 'verified: Content-Security-Policy'
    }
}
else {
    $cspMeta = "<meta http-equiv=`"Content-Security-Policy`" content=`"$csp`">"
    $charset = '<meta charset="utf-8">'
    if ($html.Contains($charset)) { $html = $html.Replace($charset, $charset + "`n" + $cspMeta) }
    else { $html = $cspMeta + "`n" + $html }
    [IO.File]::WriteAllText($indexPath, $html, $utf8)
    Write-Host 'injected: Content-Security-Policy'
}

# Word-specific privacy/terms pages replace the upstream Google Docs ones
$pagesDir = Join-Path $here 'pages'
if (Test-Path $pagesDir) { Copy-Item (Join-Path $pagesDir '*') $uiDir -Force }

# ---- WebView2 SDK ----------------------------------------------------------
# nuget.org is trusted for the download, but a bad mirror or a tampered cache
# could still serve something else: every file copied out of the SDK must be
# validly signed by Microsoft. Unlike a hash pin this needs no update when
# Dependabot bumps the version.
function Copy-SignedFile([string]$source, [string]$destination) {
    $sig = Get-AuthenticodeSignature $source
    if ($sig.Status -ne 'Valid' -or -not $sig.SignerCertificate -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
        throw "WebView2 SDK file is not validly signed by Microsoft: $source ($($sig.Status)) (bad download?)"
    }
    Copy-Item $source $destination -Force
}

# The marker is "<version>" plus " arm64" when the SDK had an ARM64 loader:
# that file is copied only if the SDK ships it, so its presence cannot be
# inferred from the version alone.
$wv2Marker = Join-Path $libDir 'webview2.version'
$wv2MarkerFields = if (Test-Path $wv2Marker) { @((Get-Content $wv2Marker -Raw).Trim() -split '\s+' | Where-Object { $_ }) } else { @() }
$wv2Installed = if ($wv2MarkerFields.Count -gt 0) { $wv2MarkerFields[0] } else { '' }
$wv2Files = @(
    (Join-Path $libDir 'Microsoft.Web.WebView2.Core.dll'),
    (Join-Path $libDir 'Microsoft.Web.WebView2.WinForms.dll'),
    (Join-Path $libDir 'WebView2Loader.dll'),
    (Join-Path $libDir 'WebView2Loader.x86.dll')
)
if ($wv2MarkerFields -contains 'arm64') { $wv2Files += Join-Path $libDir 'WebView2Loader.arm64.dll' }
$wv2Missing = @($wv2Files | Where-Object { -not (Test-Path $_) })
if ($wv2Missing.Count -gt 0 -or $wv2Installed -ne $webView2Version) {
    Write-Host "downloading the WebView2 SDK $webView2Version ..."
    $nupkg = Join-Path $env:TEMP "microsoft.web.webview2.$webView2Version.nupkg"
    $zip = Join-Path $env:TEMP "microsoft.web.webview2.$webView2Version.zip"
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$webView2Version/microsoft.web.webview2.$webView2Version.nupkg" -OutFile $nupkg
    Copy-Item $nupkg $zip -Force
    $sdk = Join-Path $env:TEMP "webview2sdk-$webView2Version"
    if (Test-Path $sdk) { Remove-Item $sdk -Recurse -Force }
    Expand-Archive $zip -DestinationPath $sdk
    Copy-SignedFile (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll') $libDir
    Copy-SignedFile (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll') $libDir
    Copy-SignedFile (Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll') (Join-Path $libDir 'WebView2Loader.dll')
    Copy-SignedFile (Join-Path $sdk 'runtimes\win-x86\native\WebView2Loader.dll') (Join-Path $libDir 'WebView2Loader.x86.dll')
    $arm64Loader = Join-Path $sdk 'runtimes\win-arm64\native\WebView2Loader.dll'
    $arm64Target = Join-Path $libDir 'WebView2Loader.arm64.dll'
    if (Test-Path $arm64Loader) { Copy-SignedFile $arm64Loader $arm64Target }
    else { Write-Warning 'this WebView2 SDK has no win-arm64 loader; install.ps1 will refuse to install on ARM64 Word (the package would have no WebView2Loader.arm64.dll)' }
    Set-Content $wv2Marker ($webView2Version + $(if (Test-Path $arm64Target) { ' arm64' } else { '' })) -Encoding ascii
}

# ---- signing key -----------------------------------------------------------
# csc signs with the key file directly: no key container, no machine key store,
# so building does not need admin rights.
if (-not (Test-Path $snk)) {
    $rsa = New-Object System.Security.Cryptography.RSACryptoServiceProvider 1024
    [IO.File]::WriteAllBytes($snk, $rsa.ExportCspBlob($true))
}
# PowerShell 7 / .NET Core tags the generated key as key exchange (CALG_RSA_KEYX)
# and csc then refuses to sign (CS1548, invalid assembly public key). The RSA key
# material is the same; only the algorithm tag must say signature key.
$snkBytes = [IO.File]::ReadAllBytes($snk)
if ($snkBytes.Length -ge 12 -and
    $snkBytes[0] -eq 7 -and
    [Text.Encoding]::ASCII.GetString($snkBytes, 8, 4) -eq 'RSA2' -and
    [BitConverter]::ToUInt32($snkBytes, 4) -ne 0x2400) {
    $snkBytes[4] = 0; $snkBytes[5] = 0x24; $snkBytes[6] = 0; $snkBytes[7] = 0
    [IO.File]::WriteAllBytes($snk, $snkBytes)
}

# ---- compile ---------------------------------------------------------------
function Get-GacAssembly([string]$name, [string]$file) {
    $hit = Get-ChildItem (Join-Path $env:WINDIR "assembly\GAC_MSIL\$name") -Recurse -Filter $file -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $hit) { throw "GAC assembly not found: $name\$file (is the Office PIA installed?)" }
    return $hit.FullName
}

# The Office PIAs come from the GAC on a machine with Office, or from a folder
# (CI restores Word/Office from NuGet and sets VAJBAN_PIA_DIR).
function Resolve-Pia([string]$file, [string]$gacName) {
    if ($env:VAJBAN_PIA_DIR) {
        $p = Join-Path $env:VAJBAN_PIA_DIR $file
        if (Test-Path $p) { return $p }
    }
    return Get-GacAssembly $gacName $file
}

# Extensibility.dll (IDTExtensibility2) is not on NuGet: the GAC has it with Office,
# otherwise the copy in vajban-word\pia is used. It is a build-time reference only.
$extensibility = Join-Path $env:WINDIR 'assembly\GAC\Extensibility\7.0.3300.0__b03f5f7f11d50a3a\Extensibility.dll'
if (-not (Test-Path $extensibility)) { $extensibility = Join-Path $here 'pia\Extensibility.dll' }

$refs = @(
    (Resolve-Pia 'office.dll' 'office'),
    (Resolve-Pia 'Microsoft.Office.Interop.Word.dll' 'Microsoft.Office.Interop.Word'),
    $extensibility,
    (Join-Path $framework 'System.Web.Extensions.dll'),
    (Join-Path $framework 'System.Windows.Forms.dll'),
    (Join-Path $framework 'System.Drawing.dll'),
    (Join-Path $framework 'System.Core.dll'),
    (Join-Path $libDir 'Microsoft.Web.WebView2.Core.dll'),
    (Join-Path $libDir 'Microsoft.Web.WebView2.WinForms.dll')
)
foreach ($r in $refs) { if (-not (Test-Path $r)) { throw "missing reference: $r" } }

$outDll = Join-Path $distDir 'Vajban.WordAddin.dll'
$versionCs = Join-Path $buildDir 'PluginVersion.cs'
@(
    'using System.Reflection;',
    "[assembly: AssemblyVersion(`"$assemblyVersion`")]",
    "[assembly: AssemblyFileVersion(`"$assemblyVersion`")]"
) | Set-Content $versionCs -Encoding ascii
$cscArgs = @(
    '/nologo', '/target:library', '/platform:anycpu', '/optimize+', "/out:$outDll",
    "/keyfile:$snk",
    "/resource:$(Join-Path $srcDir 'Ribbon.xml'),Vajban.WordAddin.Ribbon.xml"
)
# in CI a new compiler warning fails the build instead of scrolling by.
# CS0467 (a method/event name clash inside the Office PIA types) is interop
# noise, not a problem in our code, so it stays a warning.
if ($env:GITHUB_ACTIONS -eq 'true') { $cscArgs += '/warnaserror+', '/warnaserror-:467' }
foreach ($r in $refs) { $cscArgs += "/r:$r" }
$cscArgs += (Get-ChildItem (Join-Path $srcDir '*.cs') | ForEach-Object FullName)
$cscArgs += $versionCs

Write-Host 'compiling ...'
$output = & $csc $cscArgs 2>&1
$output | Where-Object { $_ -match 'error|warning CS' } | Out-Host
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $outDll)) { throw 'the C# build failed' }

Copy-Item (Join-Path $libDir '*') $distDir -Force

$distUi = Join-Path $distDir 'ui'
if (Test-Path $distUi) { Remove-Item $distUi -Recurse -Force }
Copy-Item $uiDir $distUi -Recurse -Force

# ---- version stamp ---------------------------------------------------------
$sha = ''
$upstream = Join-Path $RepoRoot 'UPSTREAM.txt'
if (Test-Path $upstream) {
    foreach ($line in Get-Content $upstream) { if ($line -match '^commit=(.*)$') { $sha = $Matches[1].Trim() } }
}
if (-not $sha) { try { $sha = (git -C $RepoRoot rev-parse HEAD 2>$null) } catch { } }
@(
    "commit=$sha",
    "date=$((Get-Date).ToString('o'))",
    "plugin=$pluginVersion"
) | Set-Content (Join-Path $distDir 'version.ini') -Encoding ASCII

# ---- protocol contract -----------------------------------------------------
# The pane (C#) and the bridge (JS) talk over postMessage. protocol.json is the
# single table of that protocol: every message type with its direction
# (js->pane / pane->js) and the payload fields it carries. This check extracts
# the same information from the sources and fails on any drift:
#   - a type used in either source but not declared in protocol.json;
#   - a declared type with no handler branch on the side that receives it;
#   - a declared field the receiving side never reads or the sending side never
#     writes (a typo in a field name would silently do nothing at runtime).
# Extraction is pattern based, so a source that changes shape fails loudly
# instead of passing an empty check.
function Test-ProtocolContract {
    $protocolPath = Join-Path $here 'protocol.json'
    if (-not (Test-Path $protocolPath)) { throw "protocol.json is missing: $protocolPath" }
    try { $protocol = (Get-Content $protocolPath -Raw) | ConvertFrom-Json }
    catch { throw "could not parse protocol.json: $($_.Exception.Message)" }
    if (-not $protocol.messages) { throw 'protocol.json has no "messages" array' }

    function Read-ProtocolSource([string]$path) { return ([IO.File]::ReadAllText($path)).Replace("`r`n", "`n") }
    $paneCs = Read-ProtocolSource (Join-Path $srcDir 'TaskPaneControl.cs')
    $bridgeJs = Read-ProtocolSource (Join-Path $uiDir 'bridge.js')
    $allCs = ((Get-ChildItem (Join-Path $srcDir '*.cs') | ForEach-Object { Read-ProtocolSource $_.FullName }) -join "`n")

    # case name -> body (a case runs to the next case), from one switch body
    function Get-CaseBodies([string]$switchBody, [string]$label) {
        $cases = @{}
        $caseMatches = [regex]::Matches($switchBody, '(?m)^\s*case\s+"([^"]+)"\s*:')
        if ($caseMatches.Count -eq 0) {
            throw "the protocol check found no case branches in $label (the source changed shape; update Test-ProtocolContract in build.ps1)"
        }
        for ($i = 0; $i -lt $caseMatches.Count; $i++) {
            $name = $caseMatches[$i].Groups[1].Value
            $start = $caseMatches[$i].Index + $caseMatches[$i].Length
            $end = if ($i + 1 -lt $caseMatches.Count) { $caseMatches[$i + 1].Index } else { $switchBody.Length }
            $body = $switchBody.Substring($start, $end - $start)
            if ($cases.ContainsKey($name)) { $cases[$name] = $cases[$name] + "`n" + $body } else { $cases[$name] = $body }
        }
        return $cases
    }

    # js->pane: handled by the C# switch in OnWebMessage
    $onWeb = [regex]::Match($paneCs, '(?s)void OnWebMessage\([^)]*\)\s*\{(.*?)\n        \}')
    if (-not $onWeb.Success) {
        throw 'could not find OnWebMessage in TaskPaneControl.cs: the js->pane protocol check cannot run (update Test-ProtocolContract in build.ps1)'
    }
    $paneIn = Get-CaseBodies $onWeb.Groups[1].Value 'TaskPaneControl.OnWebMessage'

    # pane->js: handled by the bridge's switch (msg.type)
    $bridgeSwitch = [regex]::Match($bridgeJs, '(?s)switch \(msg\.type\)\s*\{(.*?)\n        \}')
    if (-not $bridgeSwitch.Success) {
        throw 'could not find switch (msg.type) in bridge.js: the pane->js protocol check cannot run (update Test-ProtocolContract in build.ps1)'
    }
    $bridgeIn = Get-CaseBodies $bridgeSwitch.Groups[1].Value 'bridge.js handle()'

    # js->pane senders: the fields of every post({ type: "...", ... }) literal
    $postCalls = [regex]::Matches($bridgeJs, 'post\(\s*\{')
    $postMatches = [regex]::Matches($bridgeJs, 'post\(\s*\{\s*type:\s*"([^"]+)"([^}]*)\}\)')
    if ($postCalls.Count -eq 0) {
        throw 'the protocol check found no post({ ... }) calls in bridge.js (update Test-ProtocolContract in build.ps1)'
    }
    if ($postMatches.Count -ne $postCalls.Count) {
        throw 'could not parse every post() payload in bridge.js (keep "type" as the first key); update Test-ProtocolContract in build.ps1'
    }
    $jsOut = @{}
    foreach ($m in $postMatches) {
        $t = $m.Groups[1].Value
        if (-not $jsOut.ContainsKey($t)) { $jsOut[$t] = @{} }
        foreach ($f in [regex]::Matches($m.Groups[2].Value, '([A-Za-z_$][\w$]*)\s*:')) { $jsOut[$t][$f.Groups[1].Value] = $true }
    }

    # pane->js senders: the msg["..."] writes of each Json.Msg("...") builder,
    # from the builder to the end of its method
    $msgCalls = [regex]::Matches($allCs, 'Json\.Msg\(\s*"([^"]+)"\s*\)')
    if ($msgCalls.Count -eq 0) {
        throw 'the protocol check found no Json.Msg("...") builders in the C# sources (update Test-ProtocolContract in build.ps1)'
    }
    $csOut = @{}
    for ($i = 0; $i -lt $msgCalls.Count; $i++) {
        $t = $msgCalls[$i].Groups[1].Value
        $start = $msgCalls[$i].Index
        $nextCall = if ($i + 1 -lt $msgCalls.Count) { $msgCalls[$i + 1].Index } else { $allCs.Length }
        $methodEnd = $allCs.IndexOf("`n        }", $start)
        $end = if ($methodEnd -ge 0 -and $methodEnd -lt $nextCall) { $methodEnd } else { $nextCall }
        $builder = $allCs.Substring($start, $end - $start)
        if (-not $csOut.ContainsKey($t)) { $csOut[$t] = @{} }
        foreach ($f in [regex]::Matches($builder, 'msg\[\s*"([^"]+)"\s*\]')) { $csOut[$t][$f.Groups[1].Value] = $true }
    }

    $declared = @{}
    foreach ($m in @($protocol.messages)) {
        if (-not $m.type) { throw 'protocol.json: a message entry has no "type"' }
        if ($declared.ContainsKey($m.type)) { throw "protocol.json declares '$($m.type)' twice" }
        if (@('js->pane', 'pane->js') -notcontains $m.direction) {
            throw "protocol.json: '$($m.type)' has direction '$($m.direction)' (expected js->pane or pane->js)"
        }
        foreach ($f in @($m.fields)) {
            if (-not $f.name -or -not $f.type) { throw "protocol.json: '$($m.type)' has a field without a name or type" }
            if ($f.required -isnot [bool]) { throw "protocol.json: field '$($f.name)' of '$($m.type)' needs a boolean `"required`"" }
        }
        $declared[$m.type] = $m
    }

    $problems = @()
    $found = @{}
    foreach ($set in @($paneIn, $bridgeIn, $jsOut, $csOut)) { foreach ($t in $set.Keys) { $found[$t] = $true } }
    foreach ($t in $found.Keys) {
        if ($declared.ContainsKey($t)) { continue }
        $where = @()
        if ($paneIn.ContainsKey($t)) { $where += 'handled in TaskPaneControl.cs' }
        if ($bridgeIn.ContainsKey($t)) { $where += 'handled in bridge.js' }
        if ($jsOut.ContainsKey($t)) { $where += 'sent by bridge.js' }
        if ($csOut.ContainsKey($t)) { $where += 'sent by the pane' }
        $problems += "'$t' ($($where -join ', ')) is not declared in protocol.json"
    }

    $unused = @()
    foreach ($t in $declared.Keys) {
        $m = $declared[$t]
        $jsToPane = $m.direction -eq 'js->pane'
        $inHandler = if ($jsToPane) { $paneIn } else { $bridgeIn }
        $outHandler = if ($jsToPane) { $jsOut } else { $csOut }
        $receiver = if ($jsToPane) { 'TaskPaneControl.cs' } else { 'bridge.js' }
        $sender = if ($jsToPane) { 'bridge.js' } else { 'the pane (C#)' }
        if (-not $inHandler.ContainsKey($t)) {
            $problems += "'$t' is declared $($m.direction) but $receiver has no handler branch for it"
            continue
        }
        if (-not $outHandler.ContainsKey($t)) { $unused += "$t ($sender)"; continue }
        $body = $inHandler[$t]
        foreach ($f in @($m.fields)) {
            if (-not $f) { continue }
            $name = [regex]::Escape($f.name)
            $read = if ($jsToPane) {
                [regex]::IsMatch($body, 'Json\.(?:Str|Bool|Int)\(\s*msg\s*,\s*"' + $name + '"') -or
                [regex]::IsMatch($body, 'msg\[\s*"' + $name + '"\s*\]')
            } else {
                [regex]::IsMatch($body, 'msg\.' + $name + '\b')
            }
            if (-not $read) { $problems += "field '$($f.name)' of '$t' is declared but $receiver never reads it" }
            if (-not $outHandler[$t].ContainsKey($f.name)) { $problems += "field '$($f.name)' of '$t' is declared but $sender never sends it" }
        }
    }
    if ($problems.Count -gt 0) {
        throw ("protocol contract broken (protocol.json vs TaskPaneControl.cs / Connect.cs / bridge.js):`n  " + ($problems -join "`n  "))
    }
    # handlers nobody sends to are dead code, not a failure
    if ($unused.Count -gt 0) { Write-Host ("note: handled but never sent: " + (($unused | Sort-Object -Unique) -join ', ')) }
    Write-Host ("protocol ok: js->pane " + ((@($declared.Keys | Where-Object { $declared[$_].direction -eq 'js->pane' } | Sort-Object)) -join ', '))
    Write-Host ("             pane->js " + ((@($declared.Keys | Where-Object { $declared[$_].direction -eq 'pane->js' } | Sort-Object)) -join ', '))
}

# ---- tests -----------------------------------------------------------------
if ($Test) {
    Write-Host 'testing the pane <-> bridge protocol contract ...'
    Test-ProtocolContract

    Write-Host 'testing the diff engine ...'
    & $csc /nologo /out:"$env:TEMP\VajbanDiffTest.exe" (Join-Path $here 'tests\DiffTest.cs') (Join-Path $srcDir 'Diff.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the diff test did not compile' }
    & "$env:TEMP\VajbanDiffTest.exe"
    if ($LASTEXITCODE -ne 0) { throw 'the diff test failed' }

    Write-Host 'testing the edit planner ...'
    $plannerTest = Join-Path $env:TEMP 'VajbanEditPlannerTest.exe'
    & $csc /nologo /out:$plannerTest `
        (Join-Path $here 'tests\EditPlannerTest.cs') `
        (Join-Path $srcDir 'EditPlanner.cs') `
        (Join-Path $srcDir 'Diff.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the edit planner test did not compile' }
    & $plannerTest
    if ($LASTEXITCODE -ne 0) { throw 'the edit planner test failed' }

    Write-Host 'testing the JSON helpers ...'
    $jsonTest = Join-Path $env:TEMP 'VajbanJsonTest.exe'
    & $csc /nologo /out:$jsonTest /r:"$(Join-Path $framework 'System.Web.Extensions.dll')" `
        (Join-Path $here 'tests\JsonTest.cs') `
        (Join-Path $srcDir 'Json.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the JSON test did not compile' }
    & $jsonTest
    if ($LASTEXITCODE -ne 0) { throw 'the JSON test failed' }

    Write-Host 'testing the settings file ...'
    $settingsTest = Join-Path $env:TEMP 'VajbanSettingsTest.exe'
    & $csc /nologo /out:$settingsTest `
        (Join-Path $here 'tests\SettingsTest.cs') `
        (Join-Path $srcDir 'Settings.cs') `
        (Join-Path $srcDir 'Paths.cs') `
        (Join-Path $srcDir 'Log.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the settings test did not compile' }
    & $settingsTest
    if ($LASTEXITCODE -ne 0) { throw 'the settings test failed' }

    Write-Host 'testing the installed version ...'
    $installedVersionTest = Join-Path $env:TEMP 'VajbanInstalledVersionTest.exe'
    & $csc /nologo /out:$installedVersionTest `
        (Join-Path $here 'tests\InstalledVersionTest.cs') `
        (Join-Path $srcDir 'InstalledVersion.cs') `
        (Join-Path $srcDir 'Paths.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the installed version test did not compile' }
    & $installedVersionTest
    if ($LASTEXITCODE -ne 0) { throw 'the installed version test failed' }

    Write-Host 'testing the Word bridge ...'
    if (Test-Path (Join-Path $RepoRoot 'node_modules\jsdom')) {
        node (Join-Path $here 'tests\bridge-test.cjs') $RepoRoot
        if ($LASTEXITCODE -ne 0) { throw 'the bridge test failed' }
    }
    else {
        # a skip is only acceptable on a developer machine: CI must run the test
        if ($env:GITHUB_ACTIONS -eq 'true') { throw 'the bridge test cannot run: vajban-src\node_modules\jsdom is missing (run npm ci in vajban-src)' }
        Write-Warning 'skipping the bridge test: vajban-src\node_modules is missing (run npm ci there)'
    }

    Write-Host 'testing the Word import (no auto-fix on a pull) ...'
    if (Test-Path (Join-Path $RepoRoot 'node_modules\jsdom')) {
        node (Join-Path $here 'tests\import-test.cjs') $RepoRoot
        if ($LASTEXITCODE -ne 0) { throw 'the import test failed' }
    }
    else {
        if ($env:GITHUB_ACTIONS -eq 'true') { throw 'the import test cannot run: vajban-src\node_modules\jsdom is missing (run npm ci in vajban-src)' }
        Write-Warning 'skipping the import test: vajban-src\node_modules is missing (run npm ci there)'
    }

    Write-Host 'testing the release version comparison ...'
    $releaseTest = Join-Path $env:TEMP 'VajbanReleaseTest.exe'
    & $csc /nologo /out:$releaseTest /r:"$(Join-Path $framework 'System.Web.Extensions.dll')" `
        (Join-Path $here 'tests\ReleaseTest.cs') `
        (Join-Path $srcDir 'ReleaseChecker.cs') `
        (Join-Path $srcDir 'Json.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the release test did not compile' }
    & $releaseTest
    if ($LASTEXITCODE -ne 0) { throw 'the release test failed' }

    Write-Host 'testing the WebView origin rules ...'
    $originTest = Join-Path $env:TEMP 'VajbanWebOriginTest.exe'
    & $csc /nologo /out:$originTest `
        (Join-Path $here 'tests\WebOriginTest.cs') `
        (Join-Path $srcDir 'WebOrigin.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the WebView origin test did not compile' }
    & $originTest
    if ($LASTEXITCODE -ne 0) { throw 'the WebView origin test failed' }

    # the CSP hashes are computed from the HTML the browser sees: the browser
    # normalizes CRLF to LF, so a CRLF checkout must produce the same hashes
    Write-Host 'testing the CSP hashes ...'
    $cspHtml = [IO.File]::ReadAllText((Join-Path $uiDir 'index.html'))
    $cspMeta = [regex]::Match($cspHtml, '(?is)<meta\b[^>]*\bhttp-equiv\s*=\s*["'']Content-Security-Policy["''][^>]*>')
    if (-not $cspMeta.Success) { throw 'index.html has no Content-Security-Policy meta' }
    $lfHashes = @(Get-InlineScriptHashes (Normalize-HtmlNewlines $cspHtml))
    $crlfHashes = @(Get-InlineScriptHashes (Normalize-HtmlNewlines ($cspHtml.Replace("`n", "`r`n"))))
    if ($lfHashes.Count -eq 0) { throw 'index.html has no inline scripts to hash' }
    if (($lfHashes -join ' ') -ne ($crlfHashes -join ' ')) { throw 'the CSP hashes change on a CRLF checkout: normalize the HTML before hashing' }
    foreach ($h in $lfHashes) { if ($cspMeta.Value.IndexOf($h) -lt 0) { throw "the CSP meta does not allow the inline script hash $h" } }
    if ($cspHtml -match 'createObjectURL\s*\(\s*new\s+Blob' -and $cspMeta.Value -notmatch "\bscript-src[^;]*\bblob:") { throw 'index.html runs a Blob script; the CSP meta script-src must allow blob:' }

    Write-Host 'testing the shared PowerShell helpers ...'
    $pester = Get-Module -ListAvailable -Name Pester | Sort-Object Version -Descending | Select-Object -First 1
    if ($pester) {
        # Pester 5 dropped -Script and changed the result object; keep both APIs
        if ($pester.Version.Major -ge 5) {
            $pesterConfig = New-PesterConfiguration
            $pesterConfig.Run.Path = (Join-Path $here 'tests\VajbanCommon.Tests.ps1')
            $pesterConfig.Run.PassThru = $true
            $pesterConfig.Output.Verbosity = 'Normal'
            $pesterResult = Invoke-Pester -Configuration $pesterConfig
        }
        else {
            $pesterResult = Invoke-Pester -Script (Join-Path $here 'tests\VajbanCommon.Tests.ps1') -PassThru
        }
        if ($pesterResult.FailedCount -gt 0) { throw "the VajbanCommon tests failed ($($pesterResult.FailedCount) of $($pesterResult.TotalCount))" }
    }
    else {
        # a skip is only acceptable on a developer machine: CI must run the tests
        if ($env:GITHUB_ACTIONS -eq 'true') { throw 'the VajbanCommon tests cannot run: Pester is not installed' }
        Write-Warning 'skipping the VajbanCommon tests: Pester is not installed (Install-Module Pester -RequiredVersion 3.4.0)'
    }
    Write-Host 'ALL OK'
}

# Word round trip: opens Word invisibly and edits a scratch document.
# CI runners have no Word, so this is a separate opt-in switch.
if ($WordTest) {
    $wordProgId = $null
    try { $wordProgId = [Type]::GetTypeFromProgID('Word.Application') } catch { }
    if (-not $wordProgId) {
        Write-Warning 'Microsoft Word is not installed: skipping the Word round-trip test.'
    }
    else {
        Write-Host 'testing the Word round trip ...'
        $wordTestExe = Join-Path $distDir 'WordRoundTripTest.exe'
        & $csc /nologo /out:$wordTestExe `
            "/r:$outDll" `
            "/r:$(Resolve-Pia 'Microsoft.Office.Interop.Word.dll' 'Microsoft.Office.Interop.Word')" `
            "/r:$(Resolve-Pia 'office.dll' 'office')" `
            (Join-Path $here 'tests\WordRoundTripTest.cs')
        if ($LASTEXITCODE -ne 0) { throw 'the Word round-trip test did not compile' }
        & $wordTestExe
        if ($LASTEXITCODE -ne 0) { throw 'the Word round-trip test failed' }
    }
}

Write-Host ''
Write-Host "built: $outDll"
Write-Host "ui:    $uiDir"
Write-Host 'next:  .\install.ps1'
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
exit 0
