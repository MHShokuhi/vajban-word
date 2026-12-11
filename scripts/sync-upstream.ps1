<#
.SYNOPSIS
    Replaces vajban-src with the latest MHShokuhi/vajban snapshot (no upstream git history).

.DESCRIPTION
    MHShokuhi/vajban is a fork of NavidBerahmand/vajban that carries this
    project's fixes. The same thing the "Sync upstream" GitHub workflow does in
    a pull request: clone the fork's main, copy it over vajban-src, write
    UPSTREAM.txt (sync source, original upstream, commit, date).
    Run build.ps1 afterwards.
#>
param(
    [string]$RepoRoot,
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
trap {
    Write-Host ''
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}

if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$target = Join-Path $RepoRoot 'vajban-src'
$tmp = Join-Path $env:TEMP ('vajban-upstream-' + [guid]::NewGuid().ToString('N'))

try {
    git -c core.autocrlf=false -c core.eol=lf clone --depth 1 https://github.com/MHShokuhi/vajban.git $tmp
    if ($LASTEXITCODE -ne 0) { throw 'git clone failed' }
    $sha = (git -C $tmp rev-parse HEAD).Trim()
    $date = (git -C $tmp log -1 --format=%cI).Trim()

    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    New-Item -ItemType Directory $target | Out-Null
    Get-ChildItem $tmp -Force | Where-Object { $_.Name -ne '.git' } | Copy-Item -Destination $target -Recurse -Force
    @(
        'repo=https://github.com/MHShokuhi/vajban',
        'upstream=https://github.com/NavidBerahmand/vajban',
        "commit=$sha",
        "date=$date"
    ) | Set-Content (Join-Path $target 'UPSTREAM.txt') -Encoding ascii

    Write-Host "vajban-src now at MHShokuhi/vajban@$($sha.Substring(0,7)) ($date)"
    Write-Host 'next: .\vajban-word\build.ps1 -Test'
}
finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
