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
# the DLL alone is not a package: without the UI Word opens an empty pane
if (-not $Source -or -not (Test-Path (Join-Path $Source 'Vajban.WordAddin.dll'))) {
    throw "Vajban.WordAddin.dll not found; run build.ps1 first, or download the release package from GitHub Releases, extract it and run its install.ps1."
}
if (-not (Test-Path (Join-Path $Source 'ui\index.html'))) {
    throw "ui\index.html not found in $Source; the package is incomplete (run build.ps1 again, or download the release package again)."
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

# ---- Word bitness ----------------------------------------------------------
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
    try {
        # read only the header: e_lfanew at 0x3C, then the machine word of the PE header
        $fs = [IO.File]::OpenRead($word)
        try {
            $dos = New-Object byte[] 64
            if ($fs.Read($dos, 0, 64) -lt 64) { throw 'the file is too short' }
            $pe = [BitConverter]::ToInt32($dos, 0x3C)
            if ($pe -le 0 -or $pe -gt ($fs.Length - 6)) { throw "invalid PE offset $pe" }
            $fs.Position = $pe
            $header = New-Object byte[] 6
            if ($fs.Read($header, 0, 6) -lt 6) { throw 'the PE header is truncated' }
            $machine = [BitConverter]::ToUInt16($header, 4)
            $is32Bit = ($machine -eq 0x14c)
            $isArm64 = ($machine -eq 0xAA64)
        }
        finally { $fs.Dispose() }
    }
    catch {
        Write-Warning "could not read the header of ${word}: $($_.Exception.Message); asking the Office installer instead"
        $is32Bit = $null
        $isArm64 = $false
    }
}
if ($null -eq $is32Bit) {
    # no usable WINWORD.EXE: ask the ClickToRun installer (both registry views)
    foreach ($cfg in 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Office\ClickToRun\Configuration') {
        $platform = (Get-ItemProperty $cfg -ErrorAction SilentlyContinue).Platform
        if ($platform) { $is32Bit = ($platform -eq 'x86'); $isArm64 = ($platform -eq 'ARM64'); break }
    }
}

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
        else { Write-Warning '32-bit Word, but the package has no x86 WebView2 loader: the pane may not load.' }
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
    if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

# Files expanded from a downloaded zip carry Mark-of-the-Web ("from the internet");
# the CLR can then refuse to load the assembly. Unblock only the installed program
# files: the WebView2 profile is user data, not downloaded code.
$profilePrefix = (Join-Path $target 'webview2') + [IO.Path]::DirectorySeparatorChar
Get-ChildItem $target -Recurse -File |
    Where-Object { -not $_.FullName.StartsWith($profilePrefix, [StringComparison]::OrdinalIgnoreCase) } |
    Unblock-File -ErrorAction SilentlyContinue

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

# ---- Word's "disabled items" -----------------------------------------------
# When Word once disabled the add-in (a crash or a slow start), it records it
# under ...\Word\Resiliency\DisabledItems as a binary blob holding the CLSID.
# The entry survives a reinstall, so the add-in stays disabled until it is gone.
function Get-DisabledAddinEntries([string[]]$clsids) {
    $hits = @()
    $root = 'HKCU:\Software\Microsoft\Office'
    if (-not (Test-Path $root)) { return $hits }
    foreach ($officeKey in Get-ChildItem $root -ErrorAction SilentlyContinue) {
        $disabledKey = "HKCU:\Software\Microsoft\Office\$($officeKey.PSChildName)\Word\Resiliency\DisabledItems"
        if (-not (Test-Path $disabledKey)) { continue }
        $key = Get-Item $disabledKey
        foreach ($name in $key.GetValueNames()) {
            # the default value has the name '': Remove-ItemProperty cannot remove it
            if ([string]::IsNullOrEmpty($name)) { continue }
            $value = $key.GetValue($name)
            # the blob is UTF-16LE text; keep printable characters so the CLSID
            # comparison cannot match across binary garbage
            $text = if ($value -is [byte[]]) { [Text.Encoding]::Unicode.GetString($value) } else { [string]$value }
            $text = ($text -replace '[^\x20-\x7E]', ' ')
            foreach ($clsid in $clsids) {
                if ($text.IndexOf($clsid, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $hits += [pscustomobject]@{ Key = $disabledKey; Name = $name; Clsid = $clsid }
                    break
                }
            }
        }
    }
    return $hits
}

foreach ($entry in Get-DisabledAddinEntries @($addinClsid, $ctrlClsid)) {
    $remove = $true
    if (-not $NoPause -and -not [Console]::IsInputRedirected) {
        $answer = Read-Host "Word disabled this add-in earlier (Resiliency entry '$($entry.Name)' for $($entry.Clsid)). Remove it? [Y/n]"
        $remove = ($answer -notmatch '^(n|no)$')
    }
    if ($remove) {
        Remove-ItemProperty -Path $entry.Key -Name $entry.Name -Force
        Write-Host "removed the disabled-items entry '$($entry.Name)'"
    }
}

Write-Host ''
Write-Host 'installed. Start Word: a new Farsi tab appears in the ribbon.'
Write-Host "settings and log: $env:APPDATA\vajban"
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
