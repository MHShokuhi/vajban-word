<#
.SYNOPSIS
    Removes the vajban-word add-in for Word from the current user.

.PARAMETER KeepSettings
    Keep %APPDATA%\vajban (settings and log).
#>
param(
    [switch]$KeepSettings,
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

# Shared identifiers and helpers: next to this script in the repository, in
# app\ inside the release package.
$modulePath = Join-Path $here 'VajbanCommon.psm1'
if (-not (Test-Path $modulePath)) { $modulePath = Join-Path $here 'app\VajbanCommon.psm1' }
if (-not (Test-Path $modulePath)) { throw 'VajbanCommon.psm1 not found next to uninstall.ps1 or in app\; the package is incomplete.' }
Import-Module $modulePath -Force

$addinClsid = Get-VajbanId Addin Clsid
$ctrlClsid = Get-VajbanId TaskPane Clsid

if (Get-Process WINWORD -ErrorAction SilentlyContinue) {
    throw 'Word is running: close it and run uninstall.ps1 again.'
}

# Both registry views: install.ps1 registers the COM classes in the native and
# the 32-bit (Wow6432Node) view so 32- and 64-bit Word both load the add-in.
foreach ($classesRoot in 'HKCU:\Software\Classes', 'HKCU:\Software\Classes\Wow6432Node') {
    foreach ($key in @(
        "$classesRoot\CLSID\$addinClsid",
        "$classesRoot\CLSID\$ctrlClsid",
        "$classesRoot\Vajban.WordAddin",
        "$classesRoot\Vajban.TaskPaneControl"
    )) {
        if (Test-Path $key) { Remove-Item $key -Recurse -Force }
    }
}
$addinKey = 'HKCU:\Software\Microsoft\Office\Word\Addins\Vajban.WordAddin'
if (Test-Path $addinKey) { Remove-Item $addinKey -Recurse -Force }

# Word's "disabled items" entries (Resiliency\DisabledItems) hold the add-in's
# CLSID in a binary blob and survive a reinstall; remove only exact CLSID matches.
Remove-DisabledAddinEntries -Clsid @($addinClsid, $ctrlClsid)

if (Test-Path $target) { Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue }
if (-not $KeepSettings -and (Test-Path "$env:APPDATA\vajban")) {
    Remove-Item "$env:APPDATA\vajban" -Recurse -Force -ErrorAction SilentlyContinue
}
$left = @()
if (Test-Path $target) { $left += $target }
if (-not $KeepSettings -and (Test-Path "$env:APPDATA\vajban")) { $left += "$env:APPDATA\vajban" }
if ($left.Count -gt 0) {
    Write-Warning ("some files could not be removed (a WebView2/Word process may still hold them); delete manually: " + ($left -join ', '))
}
# A failed install or update can leave these next to the install folder; a
# backup may hold the only copy of the WebView2 profile, so never delete them here.
$leftovers = @(Get-ChildItem (Split-Path -Parent $target) -Directory -Force -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like '.vajban-backup-*' -or $_.Name -like '.vajban-stage-*' } |
    ForEach-Object FullName)
if ($leftovers.Count -gt 0) {
    Write-Warning ("leftover install folders found (a backup can hold WebView2 profile data); check them, then delete: " + ($leftovers -join ', '))
}
Write-Host 'uninstalled.'
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
