<#
.SYNOPSIS
    Downloads the Office PIAs (office.dll and Microsoft.Office.Interop.Word.dll) from NuGet.

.DESCRIPTION
    build.ps1 finds the PIAs in the GAC on a machine with Office installed. On CI
    (or a machine without Office) run this first and point VAJBAN_PIA_DIR at the
    output folder. The GitHub workflow does that automatically via GITHUB_ENV.

    The versions come from vajban-word\Vajban.WordAddin.csproj (Dependabot bumps
    them there); the sha256 of each nupkg stays pinned here per version, so a
    bumped version without a new hash fails instead of being used unverified.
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
$repo = Split-Path -Parent $here
if (-not $OutDir) { $OutDir = Join-Path $repo 'vajban-word\.build\pia' }
New-Item -ItemType Directory -Force $OutDir | Out-Null

$csproj = Join-Path $repo 'vajban-word\Vajban.WordAddin.csproj'
if (-not (Test-Path $csproj)) { throw "csproj not found: $csproj" }
$csprojText = [IO.File]::ReadAllText($csproj)
function Get-CsprojVersion([string]$packageId) {
    $m = [regex]::Match($csprojText, 'PackageReference\s+Include="' + [regex]::Escape($packageId) + '"\s+Version="([^"]+)"')
    if (-not $m.Success) { throw "PackageReference $packageId (with a Version) not found in $csproj" }
    return $m.Groups[1].Value
}

# The nupkg URL segment is the lowercase id. path is the exact assembly inside
# the package: a nupkg can hold several builds of the same DLL, and the net20/
# net35 ones are the .NET Framework references build.ps1 needs.
$packages = @(
    @{
        id       = 'microsoft.office.interop.word'
        csprojId = 'Microsoft.Office.Interop.Word'
        path     = 'lib\net20\Microsoft.Office.Interop.Word.dll'
        hashes   = @{ '15.0.4797.1004' = 'B3026AD69B9165086B016B145767F8C7688916FCDD4CC6A9BE301123051E66B4' }
    },
    @{
        id       = 'microsoftofficecore'
        csprojId = 'MicrosoftOfficeCore'
        path     = 'lib\net35\Office.dll'
        hashes   = @{ '15.0.0' = 'A57440C73CEDDD32AAFEF6F25979F35C7ABF82D23FC9D74C6DB033224F598478' }
    }
)
foreach ($p in $packages) {
    $version = Get-CsprojVersion $p.csprojId
    $sha256 = $p.hashes[$version]
    if (-not $sha256) {
        throw "no sha256 pinned for $($p.id) ${version} (Dependabot may have bumped it): check the package on nuget.org and add the hash to `$packages in scripts\get-pias.ps1"
    }
    # a GUID folder per run: concurrent runs must not share (and delete) each other's files
    $work = Join-Path $env:TEMP ('pia-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force $work | Out-Null
    try {
        $nupkg = Join-Path $work ($p.id + '.' + $version + '.nupkg')
        $zip = $nupkg + '.zip'
        Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/$($p.id)/$version/$($p.id).$version.nupkg" -OutFile $nupkg
        $actual = (Get-FileHash $nupkg -Algorithm SHA256).Hash
        if ($actual -ne $sha256) {
            throw "checksum mismatch for $($p.id) ${version}: expected $sha256, got $actual"
        }
        Copy-Item $nupkg $zip -Force
        Expand-Archive $zip -DestinationPath $work
        # exactly the expected assembly, never an arbitrary file with the same name
        $expected = Join-Path $work $p.path
        if (-not (Test-Path $expected)) { throw "$($p.path) not found inside $($p.id) $version (package layout changed?)" }
        Copy-Item $expected $OutDir -Force
    }
    finally {
        Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$OutDir = (Resolve-Path $OutDir).Path
if ($env:GITHUB_ENV) { "VAJBAN_PIA_DIR=$OutDir" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8 }
Write-Host "PIAs in $OutDir"
if (-not $env:VAJBAN_PIA_DIR) { Write-Host "Set VAJBAN_PIA_DIR=$OutDir before running build.ps1 (or install Office)." }

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
