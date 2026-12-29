<#
.SYNOPSIS
    Installs the vajban-word add-in for Word for the current user (no admin rights).

.DESCRIPTION
    Copies the built files to %LOCALAPPDATA%\vajban and registers the COM add-in
    and its task pane control under HKEY_CURRENT_USER, in both registry views so
    32- and 64-bit Word both find them. Close Word first.
    Run .\build.ps1 before this the first time.
#>
param(
    [string]$Source,
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
$tmp = $null
trap {
    # an early throw (incomplete package, bad zip) must not leave the extraction behind
    if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host ''
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$target = Join-Path $env:LOCALAPPDATA 'vajban'

# Shared identifiers and helpers: next to this script in the repository, in
# app\ inside the release package.
$modulePath = Join-Path $here 'VajbanCommon.psm1'
if (-not (Test-Path $modulePath)) { $modulePath = Join-Path $here 'app\VajbanCommon.psm1' }
if (-not (Test-Path $modulePath)) { throw 'VajbanCommon.psm1 not found next to install.ps1 or in app\; the package is incomplete.' }
Import-Module $modulePath -Force

# Where the files to install come from: an explicit folder, the local build,
# or a release zip made locally by package.ps1 (release\vajban-word.zip).
if (-not $Source) {
    if (Test-Path (Join-Path $here 'dist\Vajban.WordAddin.dll')) { $Source = Join-Path $here 'dist' }
    elseif (Test-Path (Join-Path $here 'app\dist\Vajban.WordAddin.dll')) { $Source = Join-Path $here 'app\dist' }
    elseif (Test-Path (Join-Path $here 'release\vajban-word.zip')) {
        $tmp = Join-Path $env:TEMP ('vajban-install-' + [guid]::NewGuid().ToString('N'))
        Expand-Archive (Join-Path $here 'release\vajban-word.zip') -DestinationPath $tmp -Force
        # the package keeps the program files under app\; accept an older flat zip too
        if (Test-Path (Join-Path $tmp 'app\dist\Vajban.WordAddin.dll')) { $Source = Join-Path $tmp 'app\dist' }
        else { $Source = Join-Path $tmp 'dist' }
    }
}
# the DLL alone is not a package: without the UI Word opens an empty pane
if (-not $Source -or -not (Test-Path (Join-Path $Source 'Vajban.WordAddin.dll'))) {
    throw "Vajban.WordAddin.dll not found; run build.ps1 first, or download the release package from GitHub Releases, extract it and run its install.ps1."
}
if (-not (Test-Path (Join-Path $Source 'ui\index.html'))) {
    throw "ui\index.html not found in $Source; the package is incomplete (run build.ps1 again, or download the release package again)."
}
$Source = (Resolve-Path $Source).Path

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

# ---- Word bitness ----------------------------------------------------------
# The WebView2 host loader must match Word's bitness.
$wordInfo = Get-WordBitness
$is32Bit = $wordInfo.Is32Bit
$isArm64 = $wordInfo.IsArm64

# ---- files: copy to a staging folder, then swap with rollback ----------------
# The old files are never purged before the new ones exist: a failed copy or a
# crash leaves the previous install usable (the old purge-then-copy did not).
Write-Host "installing to $target ..."
New-Item -ItemType Directory -Force $target | Out-Null
$parent = Split-Path -Parent $target
# a killed run leaves a stage behind: it holds only copied files, purge it.
# A backup is never deleted here: it may hold the only copy of the profile.
Get-ChildItem $parent -Directory -Force -Filter '.vajban-stage-*' -ErrorAction SilentlyContinue |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem $parent -Directory -Force -Filter '.vajban-backup-*' -ErrorAction SilentlyContinue |
    ForEach-Object { Write-Warning "leftover backup from an earlier install: $($_.FullName) (it can contain WebView2 profile data; check it, then delete it yourself)" }
$stage = Join-Path $parent ('.vajban-stage-' + [guid]::NewGuid().ToString('N'))
$backup = Join-Path $parent ('.vajban-backup-' + [guid]::NewGuid().ToString('N'))
$keepBackup = $false
$swapped = $false
try {
    # the stage must exist first: Copy-Item src\* -Recurse flattens the tree
    # into a non-existent destination (Windows PowerShell 5.1)
    New-Item -ItemType Directory -Force $stage | Out-Null
    Copy-Item (Join-Path $Source '*') $stage -Recurse -Force
    if (-not (Test-Path (Join-Path $stage 'Vajban.WordAddin.dll')) -or -not (Test-Path (Join-Path $stage 'ui\index.html'))) {
        throw 'the copied package is incomplete'
    }
    # pick the loader for Word's bitness in the stage, before the swap: a wrong
    # loader must fail while the old install is still in place
    if ($is32Bit -eq $true) {
        if (Test-Path (Join-Path $stage 'WebView2Loader.x86.dll')) {
            Copy-Item (Join-Path $stage 'WebView2Loader.x86.dll') (Join-Path $stage 'WebView2Loader.dll') -Force
            Write-Host '32-bit Word: using the x86 WebView2 loader.'
        }
        else { throw '32-bit Word needs the x86 WebView2 loader, but this package has none (WebView2Loader.x86.dll). Rebuild it with build.ps1, or use 64-bit Office.' }
    }
    elseif ($isArm64) {
        # the x64 loader cannot load into an ARM64 Word process: never fall back to it silently
        if (-not (Test-Path (Join-Path $stage 'WebView2Loader.arm64.dll'))) {
            throw 'ARM64 Word needs the ARM64 WebView2 loader, but this package has none (WebView2Loader.arm64.dll). Rebuild it with build.ps1, or use 32/64-bit Office.'
        }
        Copy-Item (Join-Path $stage 'WebView2Loader.arm64.dll') (Join-Path $stage 'WebView2Loader.dll') -Force
        Write-Host 'ARM64 Word: using the ARM64 WebView2 loader.'
    }

    # swap: after this point a failure needs an explicit restore.
    # Directory.Move is one atomic rename (Move-Item can move half a directory
    # and then fail on a locked file): on failure nothing has moved.
    [IO.Directory]::Move($target, $backup)
    $swapped = $true
    New-Item -ItemType Directory -Force $target | Out-Null
    # the WebView2 profile stays across updates (logins, cache, local storage)
    if (Test-Path (Join-Path $backup 'webview2')) { [IO.Directory]::Move((Join-Path $backup 'webview2'), (Join-Path $target 'webview2')) }
    Get-ChildItem $stage -Force | Move-Item -Destination $target
}
catch {
    $reason = $_
    if (-not $swapped) {
        # the old install was never moved: it is untouched, nothing to restore
        throw "installing failed, the previous install was not touched ($reason)"
    }
    # restore the profile into the old install first, so it is whole again
    try {
        if (Test-Path (Join-Path $target 'webview2')) { [IO.Directory]::Move((Join-Path $target 'webview2'), (Join-Path $backup 'webview2')) }
    }
    catch {
        $keepBackup = $true
        throw "installing failed ($reason); the WebView2 profile could not be moved back into the old install (a WebView2 process still holds it - close Word). It stays in $target and the rest of the previous install is in $backup - do not delete either"
    }
    try {
        if (Test-Path $target) { Remove-Item $target -Recurse -Force }
        [IO.Directory]::Move($backup, $target)
    }
    catch {
        $keepBackup = $true
        throw "installing failed ($reason) and restoring the previous install failed too ($($_.Exception.Message)); the old files are in $backup - do not delete it, close Word and run install.ps1 again"
    }
    throw "installing the new files failed; the previous install was restored ($reason)"
}
finally {
    if ($stage -and (Test-Path $stage)) { Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue }
    if ($backup -and (Test-Path $backup) -and -not $keepBackup) { Remove-Item $backup -Recurse -Force -ErrorAction SilentlyContinue }
    if ($tmp -and (Test-Path $tmp)) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# ---- file integrity ----------------------------------------------------------
# Files expanded from a downloaded zip carry Mark-of-the-Web ("from the
# internet"). Removing it is only justified when Windows verified the file:
# a program file is unblocked only if its Authenticode signature is Valid.
# Nothing in this repository is code-signed, so normally the mark stays - the
# .NET assembly still loads - and the SHA-256 hashes printed below are what a
# user compares with the release notes instead.
$profilePrefix = (Join-Path $target 'webview2') + [IO.Path]::DirectorySeparatorChar
$programFiles = @(Get-ChildItem $target -Recurse -File |
    Where-Object { -not $_.FullName.StartsWith($profilePrefix, [StringComparison]::OrdinalIgnoreCase) })
$unblocked = 0
foreach ($file in $programFiles | Where-Object { $_.Extension -in '.dll', '.exe', '.ps1', '.psm1' }) {
    if ((Get-AuthenticodeSignature $file.FullName).Status -eq 'Valid') {
        Unblock-File $file.FullName -ErrorAction SilentlyContinue
        $unblocked++
    }
}
if ($unblocked -gt 0) { Write-Host "unblocked $unblocked program file(s) with a valid signature" }

Write-Host ''
Write-Host 'SHA-256 (compare with the release notes):'
$hashFiles = @()
$self = $MyInvocation.MyCommand.Path
if ($self -and (Test-Path $self)) { $hashFiles += Get-Item $self }
$uninstaller = Join-Path $here 'uninstall.ps1'
if (Test-Path $uninstaller) { $hashFiles += Get-Item $uninstaller }
$hashFiles += @($programFiles | Where-Object { $_.Extension -in '.dll', '.ini' })
foreach ($file in $hashFiles | Sort-Object FullName -Unique) {
    Write-Host ('  {0}  {1}' -f (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower(), $file.Name)
}

$dll = Join-Path $target 'Vajban.WordAddin.dll'
$asm = [Reflection.AssemblyName]::GetAssemblyName($dll)
$codeBase = ([Uri]$dll).AbsoluteUri

# ---- registry --------------------------------------------------------------
# A 32-bit Word (Office x86 on 64-bit Windows) reads COM registration from the
# 32-bit registry view (HKCU\Software\Classes\Wow6432Node), a 64-bit Word from
# the native view: both must be registered or the add-in only loads in one.
# Only the Classes subtree is redirected, so the Word\Addins key below is
# written once.
function Reg($path, $name, $value, $kind = 'String') {
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    if ($name -eq '') { Set-Item -Path $path -Value $value }
    else { New-ItemProperty -Path $path -Name $name -Value $value -PropertyType $kind -Force | Out-Null }
}

function RegClsid($classesRoot, $clsid, $progId, $className) {
    $root = "$classesRoot\CLSID\$clsid"
    Reg $root '' $progId
    Reg $root 'ProgID' $progId
    Reg "$root\InprocServer32" '' 'mscoree.dll'
    Reg "$root\InprocServer32" 'ThreadingModel' 'Both'
    Reg "$root\InprocServer32" 'Class' $className
    Reg "$root\InprocServer32" 'Assembly' $asm.FullName
    Reg "$root\InprocServer32" 'CodeBase' $codeBase
    Reg "$root\InprocServer32" 'RuntimeVersion' 'v4.0.30319'
    Reg "$classesRoot\$progId\CLSID" '' $clsid
}

Write-Host 'registering ...'
$addinClsid = Get-VajbanId Addin Clsid
$ctrlClsid = Get-VajbanId TaskPane Clsid
$addinProgId = Get-VajbanId Addin ProgId
$ctrlProgId = Get-VajbanId TaskPane ProgId
foreach ($classesRoot in 'HKCU:\Software\Classes', 'HKCU:\Software\Classes\Wow6432Node') {
    RegClsid $classesRoot $addinClsid $addinProgId 'Vajban.WordAddin.Connect'
    RegClsid $classesRoot $ctrlClsid $ctrlProgId 'Vajban.WordAddin.TaskPaneControl'

    $ctrlRoot = "$classesRoot\CLSID\$ctrlClsid"
    New-Item -Path "$ctrlRoot\Control" -Force | Out-Null
    # MiscStatus is a subkey whose default value holds the OLEMISC bits
    New-Item -Path "$ctrlRoot\MiscStatus" -Force | Out-Null
    Reg "$ctrlRoot\MiscStatus" '' '131473'
    New-Item -Path "$ctrlRoot\Implemented Categories\{40FC6ED4-2438-11CF-A3DB-080036F12502}" -Force | Out-Null
}

$addinKey = "HKCU:\Software\Microsoft\Office\Word\Addins\$addinProgId"
Reg $addinKey 'LoadBehavior' 3 'DWord'
Reg $addinKey 'FriendlyName' 'vajban'
Reg $addinKey 'Description' 'Persian proofreading for Microsoft Word'
Reg $addinKey 'CommandLineSafe' 0 'DWord'

# ---- Word's "disabled items" -----------------------------------------------
# A Word Resiliency entry survives a reinstall, so the add-in stays disabled
# until it is removed. The scan lives in VajbanCommon.psm1, shared with uninstall.
Remove-DisabledAddinEntries -Clsid @($addinClsid, $ctrlClsid) -Prompt -NoPause:$NoPause

Write-Host ''
Write-Host 'installed. Start Word: a new Farsi tab appears in the ribbon.'
Write-Host "settings and log: $env:APPDATA\vajban"
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
