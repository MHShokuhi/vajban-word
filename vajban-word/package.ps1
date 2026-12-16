<#
.SYNOPSIS
    Packages the built add-in into vajban-word\release\vajban-word.zip.

.DESCRIPTION
    The zip is self-contained: dist\ (add-in, UI, version) plus install.ps1,
    uninstall.ps1, the licenses and a short README. CI uploads it as a workflow
    artifact; the manual Release workflow attaches it to the GitHub release.
    It is not committed to the repository.
#>
param([switch]$NoPause)

$ErrorActionPreference = 'Stop'
trap {
    Write-Host ''
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $here
$dist = Join-Path $here 'dist'
if (-not (Test-Path (Join-Path $dist 'Vajban.WordAddin.dll'))) { throw 'nothing built: run build.ps1 first.' }

# A stale dist must never be packaged: version.ini records the plugin version
# and the upstream commit the build was made from.
$versionIni = Join-Path $dist 'version.ini'
if (-not (Test-Path $versionIni)) { throw 'dist\version.ini is missing: run build.ps1 first.' }
$stamped = @{}
foreach ($line in Get-Content $versionIni) { if ($line -match '^(\w+)=(.*)$') { $stamped[$Matches[1]] = $Matches[2].Trim() } }
$pluginVersion = (Get-Content (Join-Path $here 'VERSION') -Raw).Trim()
if ($stamped['plugin'] -ne $pluginVersion) {
    throw "dist was built for plugin $($stamped['plugin']) but VERSION is ${pluginVersion}: run build.ps1 again."
}
$upstreamFile = Join-Path $repo 'vajban-src\UPSTREAM.txt'
if (Test-Path $upstreamFile) {
    $upstreamCommit = ((Get-Content $upstreamFile | Where-Object { $_ -match '^commit=' }) -replace '^commit=', '').Trim()
    if ($upstreamCommit -and $stamped['commit'] -ne $upstreamCommit) {
        throw "dist was built from upstream commit $($stamped['commit']) but vajban-src is at ${upstreamCommit}: run build.ps1 again."
    }
}

$release = Join-Path $here 'release'
$zip = Join-Path $release 'vajban-word.zip'
$stage = Join-Path $env:TEMP ('vajban-release-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $stage, $release | Out-Null
try {
    Copy-Item $dist (Join-Path $stage 'dist') -Recurse
    # build output that must not be redistributed or is not used by the Word pane
    Remove-Item (Join-Path $stage 'dist\WordRoundTripTest.exe') -Force -ErrorAction SilentlyContinue
    Remove-Item (Join-Path $stage 'dist\ui\kahroba.woff2') -Force -ErrorAction SilentlyContinue
    Remove-Item (Join-Path $stage 'dist\ui\gdocs') -Recurse -Force -ErrorAction SilentlyContinue

    # the packaged privacy/terms must be the Word versions, not the upstream Google Docs pages
    foreach ($page in 'privacy.html', 'terms.html') {
        $path = Join-Path $stage "dist\ui\$page"
        if (-not (Test-Path $path) -or (Get-Content $path -Raw) -notmatch 'مایکروسافت ورد') {
            throw "$page is not the Word-specific page; run build.ps1 first"
        }
    }

    Copy-Item (Join-Path $here 'install.ps1'), (Join-Path $here 'uninstall.ps1') $stage
    Copy-Item (Join-Path $repo 'LICENSE') $stage
    Copy-Item (Join-Path $repo 'NOTICE') $stage
    Copy-Item (Join-Path $here 'LICENSE') (Join-Path $stage 'LICENSE-MIT.txt')
    $warningImage = Join-Path $repo 'docs\open-file-security-warning.jpg'
    if (Test-Path $warningImage) { Copy-Item $warningImage $stage }
    else { Write-Warning "missing $warningImage; the package will not show the Windows security warning" }
    @'
vajban-word for Microsoft Word
==============================

Install (no admin rights needed):
  Right-click install.ps1 and choose "Run with PowerShell",
  or in a PowerShell window:
      powershell -ExecutionPolicy Bypass -File .\install.ps1

Close Word before installing or updating.

Windows security warning:
  install.ps1 and uninstall.ps1 were downloaded from the internet, so Windows
  may show an "Open File - Security Warning" dialog before running them.
  Untick "Always ask before opening this file" and click "Open" (or "Run").
  If you click "Cancel", or later choose not to open the file, the
  install/uninstall process does not run.
  The dialog is shown in open-file-security-warning.jpg in this package.

Then open Word: a "واج‌بان" tab appears in the ribbon.

Update: close Word, download the latest release from
  https://github.com/MHShokuhi/vajban-word/releases
extract it, and run install.ps1 again. Settings and the log stay in
%APPDATA%\vajban.

Uninstall:
      powershell -ExecutionPolicy Bypass -File .\uninstall.ps1

This package works completely offline.
Licenses: the Word add-in is MIT (LICENSE-MIT.txt); the bundled vajban
engine is PolyForm Noncommercial 1.0.0 (LICENSE). See NOTICE.
'@ | Set-Content (Join-Path $stage 'README.txt') -Encoding utf8

    if (Test-Path $zip) { Remove-Item $zip -Force }
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal

    # make sure a release never ships the licensed font, the test binary or the Google Docs UI
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $names = @($archive.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
        $bad = @($names | Where-Object {
            $_ -match '(^|/)kahroba\.woff2$' -or
            $_ -eq 'dist/WordRoundTripTest.exe' -or
            $_ -match '^dist/ui/gdocs/'
        })
        if ($bad.Count -gt 0) { throw ('unwanted files in the zip: ' + ($bad -join ', ')) }
        foreach ($required in @('LICENSE', 'NOTICE', 'LICENSE-MIT.txt', 'install.ps1', 'uninstall.ps1', 'dist/Vajban.WordAddin.dll', 'dist/version.ini', 'dist/WebView2Loader.dll', 'dist/WebView2Loader.x86.dll', 'dist/Microsoft.Web.WebView2.Core.dll', 'dist/Microsoft.Web.WebView2.WinForms.dll', 'dist/ui/index.html', 'dist/ui/app.js', 'dist/ui/bridge.js', 'dist/ui/bridge.css', 'dist/ui/privacy.html', 'dist/ui/terms.html', 'dist/ui/spelling-lexicon.json')) {
            if ($names -notcontains $required) { throw "missing from the zip: $required" }
        }
    }
    finally {
        $archive.Dispose()
    }

    $size = [Math]::Round((Get-Item $zip).Length / 1MB, 1)
    Write-Host "packaged: $zip ($size MB)"
}
finally {
    Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
}

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
