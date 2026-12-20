<#
.SYNOPSIS
    Packages the built add-in into vajban-word\release\vajban-word.zip.

.DESCRIPTION
    The zip is self-contained: at the top level only install.ps1, uninstall.ps1,
    README.txt and the security-warning image; everything else - the add-in and
    UI (dist\), the licenses, NOTICE and the shared module - is in app\.
    CI uploads the zip as a workflow artifact; the manual Release workflow
    attaches it to the GitHub release. It is not committed to the repository.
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
    $app = Join-Path $stage 'app'
    New-Item -ItemType Directory -Force $app | Out-Null
    Copy-Item $dist (Join-Path $app 'dist') -Recurse
    # build output that must not be redistributed or is not used by the Word pane
    Remove-Item (Join-Path $app 'dist\WordRoundTripTest.exe') -Force -ErrorAction SilentlyContinue
    Remove-Item (Join-Path $app 'dist\ui\kahroba.woff2') -Force -ErrorAction SilentlyContinue
    Remove-Item (Join-Path $app 'dist\ui\gdocs') -Recurse -Force -ErrorAction SilentlyContinue

    # the packaged privacy/terms must be the Word versions, not the upstream Google Docs pages
    foreach ($page in 'privacy.html', 'terms.html') {
        $path = Join-Path $app "dist\ui\$page"
        if (-not (Test-Path $path) -or [IO.File]::ReadAllText($path) -notmatch 'مایکروسافت ورد') {
            throw "$page is not the Word-specific page; run build.ps1 first"
        }
    }

    Copy-Item (Join-Path $here 'install.ps1'), (Join-Path $here 'uninstall.ps1') $stage
    # install/uninstall import the module from app\ when it is not next to them
    Copy-Item (Join-Path $here 'VajbanCommon.psm1') $app
    # the upstream vajban engine's license and notice
    Copy-Item (Join-Path $repo 'LICENSE') $app
    Copy-Item (Join-Path $repo 'NOTICE') $app
    # the Word add-in's own license (MITNC-1.0), separate from the engine's
    Copy-Item (Join-Path $here 'LICENSE') (Join-Path $app 'LICENSE-MITNC.txt')
    $warningImage = Join-Path $repo 'docs\open-file-security-warning.jpg'
    if (-not (Test-Path $warningImage)) { throw "missing $warningImage; the package must show the Windows security warning" }
    Copy-Item $warningImage $stage

    $readme = @'
vajban-word for Microsoft Word
==============================

Install (no admin rights needed):
  Right-click install.ps1 and choose "Run with PowerShell",
  or in a PowerShell window:
      powershell -ExecutionPolicy Bypass -File .\install.ps1

Close Word before installing or updating.

The app\ folder holds the add-in, the UI and the licenses; install.ps1
copies it to %LOCALAPPDATA%\vajban. Keep the files together.

Windows security warning:
  install.ps1 and uninstall.ps1 were downloaded from the internet, so Windows
  may show an "Open File - Security Warning" dialog before running them.
  Untick "Always ask before opening this file" and click "Open" (or "Run").
  If you click "Cancel", or later choose not to open the file, the
  install/uninstall process does not run.
  The dialog is shown in open-file-security-warning.jpg in this package.

  Nothing in this package is code-signed. install.ps1 prints the SHA-256 of
  itself, of uninstall.ps1 and of the installed program files: compare them
  with the release notes before trusting the download.

Then open Word: a "واج‌بان" tab appears in the ribbon.

Update: close Word, download the latest release from
  https://github.com/MHShokuhi/vajban-word/releases
extract it, and run install.ps1 again. Settings and the log stay in
%APPDATA%\vajban.

Uninstall:
      powershell -ExecutionPolicy Bypass -File .\uninstall.ps1

This package works completely offline.
Licenses: the Word add-in is MITNC-1.0 (app\LICENSE-MITNC.txt); the bundled
vajban engine is PolyForm Noncommercial 1.0.0 (app\LICENSE). See app\NOTICE.
'@
    # explicit no-BOM UTF-8: Set-Content -Encoding utf8 writes a BOM on Windows PowerShell 5.1
    [IO.File]::WriteAllText((Join-Path $stage 'README.txt'), $readme, (New-Object Text.UTF8Encoding($false)))

    if (Test-Path $zip) { Remove-Item $zip -Force }
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal

    # make sure a release never ships the licensed font, the test binary or the Google Docs UI
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        $names = @($archive.Entries | ForEach-Object { $_.FullName.Replace('\', '/') })
        $bad = @($names | Where-Object {
            $_ -match '(^|/)kahroba\.woff2$' -or
            $_ -eq 'app/dist/WordRoundTripTest.exe' -or
            $_ -match '^app/dist/ui/gdocs/'
        })
        if ($bad.Count -gt 0) { throw ('unwanted files in the zip: ' + ($bad -join ', ')) }
        # the top level is the user-facing part only; everything else lives in app\
        $allowedTop = 'install.ps1', 'uninstall.ps1', 'README.txt', 'open-file-security-warning.jpg', 'app'
        foreach ($name in $names) {
            $top = ($name -split '/')[0]
            if ($top -and $allowedTop -notcontains $top) { throw "unexpected top-level entry in the zip: $name" }
        }
        foreach ($required in @(
            'install.ps1', 'uninstall.ps1', 'README.txt', 'open-file-security-warning.jpg',
            'app/VajbanCommon.psm1', 'app/LICENSE', 'app/NOTICE', 'app/LICENSE-MITNC.txt',
            'app/dist/Vajban.WordAddin.dll', 'app/dist/version.ini', 'app/dist/WebView2Loader.dll',
            'app/dist/WebView2Loader.x86.dll', 'app/dist/Microsoft.Web.WebView2.Core.dll',
            'app/dist/Microsoft.Web.WebView2.WinForms.dll', 'app/dist/ui/index.html',
            'app/dist/ui/app.js', 'app/dist/ui/bridge.js', 'app/dist/ui/bridge.css',
            'app/dist/ui/privacy.html', 'app/dist/ui/terms.html', 'app/dist/ui/spelling-lexicon.json'
        )) {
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
