<#
.SYNOPSIS
    Downloads the Office PIAs (office.dll and Microsoft.Office.Interop.Word.dll) from NuGet.

.DESCRIPTION
    build.ps1 finds the PIAs in the GAC on a machine with Office installed. On CI
    (or a machine without Office) run this first and point VAJBAN_PIA_DIR at the
    output folder. The GitHub workflow does that automatically via GITHUB_ENV.
#>
param(
    [string]$OutDir,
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
if (-not $OutDir) { $OutDir = Join-Path (Split-Path -Parent $here) 'vajban-word\.build\pia' }
New-Item -ItemType Directory -Force $OutDir | Out-Null

# sha256 pins the exact nupkg downloaded from nuget.org: a changed package
# (or a bumped version without a new hash) fails here instead of being used.
$packages = @(
    @{ id = 'microsoft.office.interop.word'; version = '15.0.4797.1004'; dll = 'Microsoft.Office.Interop.Word.dll'; sha256 = 'B3026AD69B9165086B016B145767F8C7688916FCDD4CC6A9BE301123051E66B4' },
    @{ id = 'microsoftofficecore'; version = '15.0.0'; dll = 'Office.dll'; sha256 = 'A57440C73CEDDD32AAFEF6F25979F35C7ABF82D23FC9D74C6DB033224F598478' }
)
foreach ($p in $packages) {
    $nupkg = Join-Path $env:TEMP ($p.id + '.' + $p.version + '.nupkg')
    $zip = $nupkg + '.zip'
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/$($p.id)/$($p.version)/$($p.id).$($p.version).nupkg" -OutFile $nupkg
    $actual = (Get-FileHash $nupkg -Algorithm SHA256).Hash
    if ($actual -ne $p.sha256) {
        Remove-Item $nupkg -Force -ErrorAction SilentlyContinue
        throw "checksum mismatch for $($p.id) $($p.version): expected $($p.sha256), got $actual"
    }
    Copy-Item $nupkg $zip -Force
    $dir = Join-Path $env:TEMP ('pia-' + $p.id)
    if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
    Expand-Archive $zip -DestinationPath $dir
    $hit = Get-ChildItem $dir -Recurse -Filter $p.dll | Select-Object -First 1
    if (-not $hit) { throw "no $($p.dll) inside $($p.id)" }
    Copy-Item $hit.FullName $OutDir -Force
}

$OutDir = (Resolve-Path $OutDir).Path
if ($env:GITHUB_ENV) { "VAJBAN_PIA_DIR=$OutDir" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8 }
Write-Host "PIAs in $OutDir"
if (-not $env:VAJBAN_PIA_DIR) { Write-Host "Set VAJBAN_PIA_DIR=$OutDir before running build.ps1 (or install Office)." }

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
