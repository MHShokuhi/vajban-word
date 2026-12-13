<#
.SYNOPSIS
    Installs the vajban-word add-in for Word for the current user (no admin rights).

.DESCRIPTION
    Copies the built files to %LOCALAPPDATA%\vajban and registers the COM add-in
    and its task pane control under HKEY_CURRENT_USER. Close Word first.
    Run .\build.ps1 before this the first time.
#>
param(
    [string]$Source,
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
trap {
    Write-Host ''
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$target = Join-Path $env:LOCALAPPDATA 'vajban'
$tmp = $null

# Where the files to install come from: an explicit folder, the local build,
# or a release zip made locally by package.ps1 (release\vajban-word.zip).
if (-not $Source) {
    if (Test-Path (Join-Path $here 'dist\Vajban.WordAddin.dll')) { $Source = Join-Path $here 'dist' }
    elseif (Test-Path (Join-Path $here 'release\vajban-word.zip')) {
        $tmp = Join-Path $env:TEMP ('vajban-install-' + [guid]::NewGuid().ToString('N'))
        Expand-Archive (Join-Path $here 'release\vajban-word.zip') -DestinationPath $tmp -Force
        $Source = Join-Path $tmp 'dist'
    }
}
if (-not $Source -or -not (Test-Path (Join-Path $Source 'Vajban.WordAddin.dll'))) {
    throw "Vajban.WordAddin.dll not found; run build.ps1 first, or download the release package from GitHub Releases, extract it and run its install.ps1."
}
$Source = (Resolve-Path $Source).Path

$addinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
$ctrlClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'
$addinProgId = 'Vajban.WordAddin'
$ctrlProgId = 'Vajban.TaskPaneControl'

if (Get-Process WINWORD -ErrorAction SilentlyContinue) {
    throw 'Word is running: close it and run install.ps1 again.'
}

# ---- prerequisites -----------------------------------------------------------
$netRelease = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -Name Release -ErrorAction SilentlyContinue).Release
if ($netRelease -and $netRelease -lt 528040) { throw ".NET Framework 4.8 is required (found release $netRelease). Install it and run again." }
if (-not $netRelease) { Write-Warning '.NET Framework 4.8 not detected; the add-in needs it.' }
$wv2Guid = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$wv2 = $null
# the runtime can be installed machine-wide (HKLM) or per-user (HKCU)
foreach ($cfg in "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wv2Guid", "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv2Guid", "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv2Guid", "HKCU:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wv2Guid") {
    $wv2 = (Get-ItemProperty $cfg -Name pv -ErrorAction SilentlyContinue).pv
    if ($wv2) { break }
}
if (-not $wv2) { Write-Warning 'WebView2 runtime not detected: the pane will tell you to install the Evergreen runtime from Microsoft.' }

# ---- files -----------------------------------------------------------------
Write-Host "installing to $target ..."
New-Item -ItemType Directory -Force $target | Out-Null
try {
    # purge the previous install except the WebView2 profile, so files removed
    # upstream do not linger and get served from the old folder
    Get-ChildItem $target -Force | Where-Object { $_.Name -ne 'webview2' } | Remove-Item -Recurse -Force
    Copy-Item (Join-Path $Source '*') $target -Recurse -Force
}
finally { if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue } }

# WebView2 host loader must match Word's bitness
$word = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Winword.exe' -ErrorAction SilentlyContinue).'(default)'
if (-not $word) {
    # 32-bit Office on 64-bit Windows registers under WOW6432Node
    $word = (Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Winword.exe' -ErrorAction SilentlyContinue).'(default)'
}
if (-not $word) {
    foreach ($candidate in 'C:\Program Files\Microsoft Office\Root\Office16\WINWORD.EXE', 'C:\Program Files (x86)\Microsoft Office\Root\Office16\WINWORD.EXE') {
        if (Test-Path $candidate) { $word = $candidate; break }
    }
}
$is32Bit = $null
$isArm64 = $false
if ($word -and (Test-Path $word)) {
    $bytes = [IO.File]::ReadAllBytes($word)
    $pe = [BitConverter]::ToInt32($bytes, 0x3C)
    $machine = [BitConverter]::ToUInt16($bytes, $pe + 4)
    $is32Bit = ($machine -eq 0x14c)
    $isArm64 = ($machine -eq 0xAA64)
}
if ($null -eq $is32Bit) {
    # no usable WINWORD.EXE: ask the ClickToRun installer (both registry views)
    foreach ($cfg in 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Office\ClickToRun\Configuration') {
        $platform = (Get-ItemProperty $cfg -ErrorAction SilentlyContinue).Platform
        if ($platform) { $is32Bit = ($platform -eq 'x86'); $isArm64 = ($platform -eq 'ARM64'); break }
    }
}
if ($is32Bit -eq $true -and (Test-Path (Join-Path $target 'WebView2Loader.x86.dll'))) {
    Copy-Item (Join-Path $target 'WebView2Loader.x86.dll') (Join-Path $target 'WebView2Loader.dll') -Force
    Write-Host '32-bit Word: using the x86 WebView2 loader.'
}
if ($isArm64 -and (Test-Path (Join-Path $target 'WebView2Loader.arm64.dll'))) {
    Copy-Item (Join-Path $target 'WebView2Loader.arm64.dll') (Join-Path $target 'WebView2Loader.dll') -Force
    Write-Host 'ARM64 Word: using the ARM64 WebView2 loader.'
}

$dll = Join-Path $target 'Vajban.WordAddin.dll'
$asm = [Reflection.AssemblyName]::GetAssemblyName($dll)
$codeBase = ([Uri]$dll).AbsoluteUri

# ---- registry --------------------------------------------------------------
function Reg($path, $name, $value, $kind = 'String') {
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    if ($name -eq '') { Set-Item -Path $path -Value $value }
    else { New-ItemProperty -Path $path -Name $name -Value $value -PropertyType $kind -Force | Out-Null }
}

function RegClsid($clsid, $progId, $className) {
    $root = "HKCU:\Software\Classes\CLSID\$clsid"
    Reg $root '' $progId
    Reg $root 'ProgID' $progId
    Reg "$root\InprocServer32" '' 'mscoree.dll'
    Reg "$root\InprocServer32" 'ThreadingModel' 'Both'
    Reg "$root\InprocServer32" 'Class' $className
    Reg "$root\InprocServer32" 'Assembly' $asm.FullName
    Reg "$root\InprocServer32" 'CodeBase' $codeBase
    Reg "$root\InprocServer32" 'RuntimeVersion' 'v4.0.30319'
    Reg "HKCU:\Software\Classes\$progId\CLSID" '' $clsid
}

Write-Host 'registering ...'
RegClsid $addinClsid $addinProgId 'Vajban.WordAddin.Connect'
RegClsid $ctrlClsid $ctrlProgId 'Vajban.WordAddin.TaskPaneControl'

$ctrlRoot = "HKCU:\Software\Classes\CLSID\$ctrlClsid"
New-Item -Path "$ctrlRoot\Control" -Force | Out-Null
Reg $ctrlRoot 'MiscStatus' '131473'
New-Item -Path "$ctrlRoot\Implemented Categories\{40FC6ED4-2438-11CF-A3DB-080036F12502}" -Force | Out-Null

$addinKey = "HKCU:\Software\Microsoft\Office\Word\Addins\$addinProgId"
Reg $addinKey 'LoadBehavior' 3 'DWord'
Reg $addinKey 'FriendlyName' 'vajban'
Reg $addinKey 'Description' 'Persian proofreading for Microsoft Word'
Reg $addinKey 'CommandLineSafe' 0 'DWord'

Write-Host ''
Write-Host 'installed. Start Word: a new Farsi tab appears in the ribbon.'
Write-Host "settings and log: $env:APPDATA\vajban"
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
