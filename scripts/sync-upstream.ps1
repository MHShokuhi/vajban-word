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
    if ($LASTEXITCODE -ne 0 -or -not $sha) { throw 'git rev-parse failed in the cloned upstream repository' }
    $date = (git -C $tmp log -1 --format=%cI).Trim()
    if ($LASTEXITCODE -ne 0 -or -not $date) { throw 'git log failed in the cloned upstream repository' }

    # stage beside the target, then swap: a failed copy must not leave a half vajban-src
    $rootDir = Split-Path -Parent $target
    $stage = Join-Path $rootDir ('.vajban-src-stage-' + [guid]::NewGuid().ToString('N'))
    $backup = Join-Path $rootDir ('.vajban-src-old-' + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory $stage | Out-Null
        Get-ChildItem $tmp -Force | Where-Object { $_.Name -ne '.git' } | Copy-Item -Destination $stage -Recurse -Force
        @(
            'repo=https://github.com/MHShokuhi/vajban',
            'upstream=https://github.com/NavidBerahmand/vajban',
            "commit=$sha",
            "date=$date"
        ) | Set-Content (Join-Path $stage 'UPSTREAM.txt') -Encoding ascii
        if (Test-Path $target) { Move-Item $target $backup }
        try { Move-Item $stage $target }
        catch { if (Test-Path $backup) { Move-Item $backup $target }; throw }
        if (Test-Path $backup) { Remove-Item $backup -Recurse -Force }
    }
    finally {
        if (Test-Path $stage) { Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue }
    }

    Write-Host "vajban-src now at MHShokuhi/vajban@$($sha.Substring(0,7)) ($date)"
    Write-Host 'next: .\vajban-word\build.ps1 -Test'
}
finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
