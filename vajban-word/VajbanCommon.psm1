<#
.SYNOPSIS
    Helpers shared by the vajban-word install, uninstall and packaging scripts.

.DESCRIPTION
    The COM identifiers and the code that must behave identically in
    install.ps1 and uninstall.ps1 live here so the two scripts cannot drift
    apart: Word's Resiliency\DisabledItems scan, and reading Word's bitness.

    The repository keeps this file in vajban-word\; the release package ships
    it in app\ next to the add-in, and the scripts look in both places.
#>

$script:AddinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
$script:TaskPaneClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'
$script:AddinProgId = 'Vajban.WordAddin'
$script:TaskPaneProgId = 'Vajban.TaskPaneControl'

function Get-VajbanClsid {
    <#
    .SYNOPSIS
        Returns the COM CLSID of the add-in or of its task pane control.
    #>
    param([ValidateSet('Addin', 'TaskPane')][string]$Component = 'Addin')
    if ($Component -eq 'TaskPane') { return $script:TaskPaneClsid }
    return $script:AddinClsid
}

function Get-VajbanProgId {
    <#
    .SYNOPSIS
        Returns the COM ProgID of the add-in or of its task pane control.
    #>
    param([ValidateSet('Addin', 'TaskPane')][string]$Component = 'Addin')
    if ($Component -eq 'TaskPane') { return $script:TaskPaneProgId }
    return $script:AddinProgId
}

function Get-WordBitness {
    <#
    .SYNOPSIS
        Finds WINWORD.EXE and reads its bitness from the PE header.

    .DESCRIPTION
        Is32Bit stays $null when Word cannot be found and the ClickToRun
        configuration says nothing either; the caller then cannot choose a
        WebView2 loader. IsArm64 is only ever $true for an ARM64 Word.
    #>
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
    return [pscustomobject]@{ Path = $word; Is32Bit = $is32Bit; IsArm64 = $isArm64 }
}

function Get-DisabledAddinEntries {
    <#
    .SYNOPSIS
        Finds Word's Resiliency\DisabledItems entries that hold one of the CLSIDs.

    .DESCRIPTION
        When Word once disabled an add-in (a crash or a slow start), it records
        it under ...\Word\Resiliency\DisabledItems as a binary blob holding the
        CLSID. The entry survives a reinstall, so the add-in stays disabled
        until it is gone. Only exact CLSID matches are returned.
    #>
    param([string[]]$Clsid = @($script:AddinClsid, $script:TaskPaneClsid))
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
            foreach ($id in $Clsid) {
                if ($text.IndexOf($id, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    $hits += [pscustomobject]@{ Key = $disabledKey; Name = $name; Clsid = $id }
                    break
                }
            }
        }
    }
    return $hits
}

function Remove-DisabledAddinEntries {
    <#
    .SYNOPSIS
        Removes Word's DisabledItems entries for the add-in's CLSIDs.

    .PARAMETER Prompt
        Ask before removing each entry (skipped when -NoPause or when input is
        redirected).
    #>
    param(
        [string[]]$Clsid = @($script:AddinClsid, $script:TaskPaneClsid),
        [switch]$Prompt,
        [switch]$NoPause
    )
    foreach ($entry in Get-DisabledAddinEntries -Clsid $Clsid) {
        if ($Prompt -and -not $NoPause -and -not [Console]::IsInputRedirected) {
            $answer = Read-Host "Word disabled this add-in earlier (Resiliency entry '$($entry.Name)' for $($entry.Clsid)). Remove it? [Y/n]"
            if ($answer -match '^(n|no)$') { continue }
        }
        Remove-ItemProperty -Path $entry.Key -Name $entry.Name -Force
        Write-Host "removed Word's disabled-items entry '$($entry.Name)' ($($entry.Clsid))"
    }
}

Export-ModuleMember -Function Get-VajbanClsid, Get-VajbanProgId, Get-WordBitness, Get-DisabledAddinEntries, Remove-DisabledAddinEntries
