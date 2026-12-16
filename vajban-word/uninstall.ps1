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
$target = Join-Path $env:LOCALAPPDATA 'vajban'
$addinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
$ctrlClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'

if (Get-Process WINWORD -ErrorAction SilentlyContinue) {
    throw 'Word is running: close it and run uninstall.ps1 again.'
}

foreach ($key in @(
    "HKCU:\Software\Microsoft\Office\Word\Addins\Vajban.WordAddin",
    "HKCU:\Software\Classes\CLSID\$addinClsid",
    "HKCU:\Software\Classes\CLSID\$ctrlClsid",
    'HKCU:\Software\Classes\Vajban.WordAddin',
    'HKCU:\Software\Classes\Vajban.TaskPaneControl'
)) {
    if (Test-Path $key) { Remove-Item $key -Recurse -Force }
}

# Word's "disabled items" entries (Resiliency\DisabledItems) hold the add-in's
# CLSID in a binary blob and survive a reinstall; remove only exact CLSID matches.
$officeRoot = 'HKCU:\Software\Microsoft\Office'
if (Test-Path $officeRoot) {
    foreach ($officeKey in Get-ChildItem $officeRoot -ErrorAction SilentlyContinue) {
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
            foreach ($clsid in @($addinClsid, $ctrlClsid)) {
                if ($text.IndexOf($clsid, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    Remove-ItemProperty -Path $disabledKey -Name $name -Force
                    Write-Host "removed Word's disabled-items entry '$name' ($clsid)"
                    break
                }
            }
        }
    }
}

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
Write-Host 'uninstalled.'
if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
