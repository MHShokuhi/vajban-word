<#
.SYNOPSIS
    Checks a file with VirusTotal and writes a markdown summary (hashes + scan result).

.DESCRIPTION
    Computes SHA-256/SHA-1/MD5, asks VirusTotal whether the file is already known,
    uploads it when it is not, waits for the analysis, and writes a short markdown
    block for the release notes. Without an API key (or if VirusTotal fails) it
    still writes the hashes, so a release never depends on the service.

    Free API key: sign up at virustotal.com, then put it in the repository secret
    VT_API_KEY (Settings -> Secrets and variables -> Actions).

.PARAMETER FilePath
    The file to scan (the release zip).

.PARAMETER ApiKey
    VirusTotal API key. Defaults to the VT_API_KEY environment variable.

.PARAMETER OutFile
    Markdown file to write. Printed when omitted.

.PARAMETER TimeoutSeconds
    How long to wait for the analysis (the free API allows 4 requests a minute).
#>
param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string]$ApiKey = $env:VT_API_KEY,
    [string]$OutFile,
    [int]$TimeoutSeconds = 300,
    [switch]$NoPause
)

$ErrorActionPreference = 'Stop'

function Get-HttpStatus($err) {
    try {
        $response = $err.Exception.Response
        if ($null -eq $response) { return 0 }
        return [int]$response.StatusCode
    }
    catch { return 0 }
}

function Invoke-VtGet([string]$Url, [string]$Key) {
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try {
            return Invoke-RestMethod -Uri $Url -Headers @{ 'x-apikey' = $Key } -Method Get
        }
        catch {
            $status = Get-HttpStatus $_
            if ($status -eq 429) { Start-Sleep -Seconds 62; continue }
            if ($status -eq 404) { return $null }
            throw
        }
    }
    throw 'VirusTotal kept answering «rate limit» (429).'
}

function Send-VtFile([System.IO.FileInfo]$File, [string]$Key) {
    Add-Type -AssemblyName System.Net.Http | Out-Null
    $client = New-Object System.Net.Http.HttpClient
    $multipart = New-Object System.Net.Http.MultipartFormDataContent
    try {
        $client.DefaultRequestHeaders.Add('x-apikey', $Key)
        $bytes = [IO.File]::ReadAllBytes($File.FullName)
        $content = New-Object System.Net.Http.ByteArrayContent -ArgumentList @(, $bytes)
        $content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('application/octet-stream')
        $multipart.Add($content, 'file', $File.Name)
        $response = $client.PostAsync('https://www.virustotal.com/api/v3/files', $multipart).GetAwaiter().GetResult()
        $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        if (-not $response.IsSuccessStatusCode) {
            throw ("upload failed: HTTP " + [int]$response.StatusCode + ' ' + $body)
        }
        return ($body | ConvertFrom-Json)
    }
    finally {
        $multipart.Dispose()
        $client.Dispose()
    }
}

function Invoke-VirusTotalScan([System.IO.FileInfo]$File, [string]$Key, [int]$TimeoutSeconds) {
    $sha256 = (Get-FileHash $File.FullName -Algorithm SHA256).Hash.ToLower()
    $gui = "https://www.virustotal.com/gui/file/$sha256"

    $report = Invoke-VtGet "https://www.virustotal.com/api/v3/files/$sha256" $Key
    if ($null -eq $report) {
        Write-Host 'VirusTotal does not know this file yet: uploading it ...'
        $upload = Send-VtFile $File $Key
        $analysisId = $upload.data.id
        Write-Host "analysis $analysisId started; waiting ..."

        $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
        $analysis = $null
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Seconds 20
            $analysis = Invoke-VtGet "https://www.virustotal.com/api/v3/analyses/$analysisId" $Key
            if ($analysis -and $analysis.data.attributes.status -eq 'completed') { break }
            $analysis = $null
        }
        if ($null -eq $analysis) { return 'VirusTotal: the analysis did not finish in time; see the report later.' }

        # the file report may lag a moment behind the analysis
        for ($i = 0; $i -lt 3 -and $null -eq $report; $i++) {
            Start-Sleep -Seconds 5
            $report = Invoke-VtGet "https://www.virustotal.com/api/v3/files/$sha256" $Key
        }
        if ($null -eq $report) { return "VirusTotal: analysis finished, report not ready yet - see $gui" }
    }

    $stats = $report.data.attributes.last_analysis_stats
    $flagged = [int]$stats.malicious + [int]$stats.suspicious
    $total = [int]$stats.harmless + [int]$stats.malicious + [int]$stats.suspicious + [int]$stats.undetected + [int]$stats.timeout + [int]$stats.failure

    $names = @()
    try {
        $names = $report.data.attributes.last_analysis_results.PSObject.Properties |
            Where-Object { $_.Value.category -in 'malicious', 'suspicious' } |
            ForEach-Object { $_.Name + ': ' + $_.Value.result } |
            Select-Object -First 6
    }
    catch { }

    if ($flagged -eq 0) {
        return "VirusTotal: ✅ No detections: 0/$total - [report]($gui)"
    }
    $extra = ''
    if ($names.Count -gt 0) { $extra = ' (' + ($names -join '; ') + ')' }
    return "VirusTotal: ⚠️ $flagged/$total Detection(s)$extra - [report]($gui)"
}

# ---- main ------------------------------------------------------------------

try {
    if (-not (Test-Path $FilePath)) { throw "file not found: $FilePath" }
    $file = Get-Item $FilePath
    $sha256 = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
    $sha1 = (Get-FileHash $file.FullName -Algorithm SHA1).Hash.ToLower()
    $md5 = (Get-FileHash $file.FullName -Algorithm MD5).Hash.ToLower()

    if (-not $ApiKey) {
        $vtLine = 'VirusTotal: not scanned (set the `VT_API_KEY` repository secret to add a scan result).'
    }
    else {
        try { $vtLine = Invoke-VirusTotalScan $file $ApiKey $TimeoutSeconds }
        catch { $vtLine = 'VirusTotal: scan unavailable (' + $_.Exception.Message + ').' }
    }

    $markdown = @(
        '### Checksums',
        '',
        "- SHA-256: ``$sha256``",
        "- SHA-1: ``$sha1``",
        "- MD5: ``$md5``",
        "- $vtLine"
    ) -join "`n"

    if ($OutFile) {
        $dir = Split-Path -Parent $OutFile
        if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
        $markdown | Set-Content $OutFile -Encoding utf8
        Write-Host "wrote $OutFile"
    }
    else {
        Write-Output $markdown
    }
}
catch {
    Write-Host ('Error: ' + $_) -ForegroundColor Red
    if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}

if (-not $NoPause -and -not [Console]::IsInputRedirected) { Read-Host 'Press Enter to close' | Out-Null }
exit 0
