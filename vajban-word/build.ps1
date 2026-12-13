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
#>
param(
    [switch]$SkipWeb,
    [switch]$Test,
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
$snk = Join-Path $keysDir 'Vajban.snk'
$webView2Version = '1.0.4370.26'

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

New-Item -ItemType Directory -Force $uiDir, $libDir, $keysDir | Out-Null
if (Test-Path $distDir) { Remove-Item $distDir -Recurse -Force }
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
            try { node node_modules/esbuild/install.js } finally { Pop-Location }
        }
    }
    # the licensed Kahroba font may be dropped into ui\fonts: keep it across rebuilds
    $kahroba = Get-ChildItem $uiDir -Recurse -Filter 'kahroba*.woff2' -ErrorAction SilentlyContinue | Select-Object -First 1
    $kahrobaBytes = if ($kahroba) { [IO.File]::ReadAllBytes($kahroba.FullName) } else { $null }

    # Word pane: the page's hover hit test walks every marked span on every mousemove.
    # Patch it to a cheap, throttled test in the sources, and restore the file afterwards.
    $appTs = Join-Path $RepoRoot 'packages\web\src\app.ts'
    $originalApp = [IO.File]::ReadAllText($appTs)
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
    $utf8 = New-Object Text.UTF8Encoding($false)
    if ($normalizedApp.Contains($anchor)) {
        $patched = $normalizedApp.Replace($anchor, $replacement)
        if ($originalApp.Contains("`r`n")) { $patched = $patched.Replace("`n", "`r`n") }
        [IO.File]::WriteAllText($appTs, $patched, $utf8)
        Write-Host 'patched: hover hit test'
    } else {
        # an unpatched build is silently slow in the pane: fail CI loudly instead
        if ($env:VAJBAN_STRICT_PATCH -eq '1' -or $env:GITHUB_ACTIONS -eq 'true') {
            throw 'hover patch anchor not found in vajban-src app.ts (upstream changed); update the patch anchor in build.ps1 or upstream the fix'
        }
        Write-Warning 'hover patch anchor not found (upstream changed); building unpatched'
    }

    Write-Host 'building the web UI ...'
    Push-Location $RepoRoot
    try {
        npm run build:site -w packages/web
        if ($LASTEXITCODE -ne 0) { throw 'the web build failed' }
    } finally {
        [IO.File]::WriteAllText($appTs, $originalApp, $utf8)
        if ([IO.File]::ReadAllText($appTs) -ne $originalApp) {
            Write-Warning "could not restore $appTs; run scripts\sync-upstream.ps1 before committing"
        }
        Pop-Location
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

# Word-specific privacy/terms pages replace the upstream Google Docs ones
$pagesDir = Join-Path $here 'pages'
if (Test-Path $pagesDir) { Copy-Item (Join-Path $pagesDir '*') $uiDir -Force }

# ---- WebView2 SDK ----------------------------------------------------------
$wv2Core = Join-Path $libDir 'Microsoft.Web.WebView2.Core.dll'
$x86Loader = Join-Path $libDir 'WebView2Loader.x86.dll'
$wv2Marker = Join-Path $libDir 'webview2.version'
$wv2Installed = if (Test-Path $wv2Marker) { (Get-Content $wv2Marker -Raw).Trim() } else { '' }
if (-not (Test-Path $wv2Core) -or -not (Test-Path $x86Loader) -or $wv2Installed -ne $webView2Version) {
    Write-Host "downloading the WebView2 SDK $webView2Version ..."
    $nupkg = Join-Path $env:TEMP "microsoft.web.webview2.$webView2Version.nupkg"
    $zip = Join-Path $env:TEMP "microsoft.web.webview2.$webView2Version.zip"
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$webView2Version/microsoft.web.webview2.$webView2Version.nupkg" -OutFile $nupkg
    Copy-Item $nupkg $zip -Force
    $sdk = Join-Path $env:TEMP "webview2sdk-$webView2Version"
    if (Test-Path $sdk) { Remove-Item $sdk -Recurse -Force }
    Expand-Archive $zip -DestinationPath $sdk
    Copy-Item (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll') $libDir -Force
    Copy-Item (Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll') $libDir -Force
    Copy-Item (Join-Path $sdk 'runtimes\win-x64\native\WebView2Loader.dll') (Join-Path $libDir 'WebView2Loader.dll') -Force
    Copy-Item (Join-Path $sdk 'runtimes\win-x86\native\WebView2Loader.dll') (Join-Path $libDir 'WebView2Loader.x86.dll') -Force
    $arm64Loader = Join-Path $sdk 'runtimes\win-arm64\native\WebView2Loader.dll'
    if (Test-Path $arm64Loader) { Copy-Item $arm64Loader (Join-Path $libDir 'WebView2Loader.arm64.dll') -Force }
    else { Write-Warning 'this WebView2 SDK has no win-arm64 loader; ARM64 Word falls back to the x64 loader' }
    Set-Content $wv2Marker $webView2Version -Encoding ascii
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
$buildDir = Join-Path $here '.build'
New-Item -ItemType Directory -Force $buildDir | Out-Null
$versionCs = Join-Path $buildDir 'PluginVersion.cs'
@(
    'using System.Reflection;',
    "[assembly: AssemblyVersion(`"$assemblyVersion`")]",
    "[assembly: AssemblyFileVersion(`"$assemblyVersion`")]"
) | Set-Content $versionCs -Encoding ascii
$cscArgs = @(
    '/nologo', '/target:library', '/platform:anycpu', "/out:$outDll",
    "/keyfile:$snk",
    "/resource:$(Join-Path $srcDir 'Ribbon.xml'),Vajban.WordAddin.Ribbon.xml"
)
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

# ---- tests -----------------------------------------------------------------
if ($Test) {
    Write-Host 'testing the diff engine ...'
    & $csc /nologo /out:"$env:TEMP\VajbanDiffTest.exe" (Join-Path $here 'tests\DiffTest.cs') (Join-Path $srcDir 'Diff.cs')
    if ($LASTEXITCODE -ne 0) { throw 'the diff test did not compile' }
    & "$env:TEMP\VajbanDiffTest.exe"
    if ($LASTEXITCODE -ne 0) { throw 'the diff test failed' }

    Write-Host 'testing the Word bridge ...'
    if (Test-Path (Join-Path $RepoRoot 'node_modules\jsdom')) {
        node (Join-Path $here 'tests\bridge-test.cjs')
        if ($LASTEXITCODE -ne 0) { throw 'the bridge test failed' }
    }
    else {
        Write-Warning 'skipping the bridge test: vajban-src\node_modules is missing (run npm ci there)'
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
}

Write-Host ''
Write-Host "built: $outDll"
Write-Host "ui:    $uiDir"
Write-Host 'next:  .\install.ps1'
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
exit 0
