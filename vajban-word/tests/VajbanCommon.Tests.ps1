# Pester 3.4 tests for VajbanCommon.psm1
# Run: Invoke-Pester -Script vajban-word\tests\VajbanCommon.Tests.ps1
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$modulePath = Join-Path (Split-Path -Parent $here) 'VajbanCommon.psm1'
Import-Module $modulePath -Force

$addinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
$taskPaneClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'

# Word stores a disabled add-in's CLSID as UTF-16LE text inside a binary blob:
# pad it with non-printable bytes like the real entry.
function New-Blob([string]$text) {
    $bytes = [Text.Encoding]::Unicode.GetBytes($text)
    return [byte[]](@(1, 0, 2, 0) + $bytes + @(255, 255))
}

# A minimal PE file: e_lfanew at 0x3C, "PE\0\0" and the machine word at the offset.
function New-PeFile([string]$path, [int]$machine, [int]$peOffset = 0x80, [int]$size = 0x100) {
    $bytes = New-Object byte[] $size
    [BitConverter]::GetBytes($peOffset).CopyTo($bytes, 0x3C)
    [Text.Encoding]::ASCII.GetBytes('PE').CopyTo($bytes, $peOffset)
    [BitConverter]::GetBytes([uint16]$machine).CopyTo($bytes, $peOffset + 4)
    [IO.File]::WriteAllBytes($path, $bytes)
}

Describe 'Get-VajbanClsid' {
    It 'returns the add-in CLSID by default' {
        Get-VajbanClsid | Should Be $addinClsid
    }
    It 'returns the task pane CLSID' {
        Get-VajbanClsid -Component TaskPane | Should Be $taskPaneClsid
    }
    It 'rejects an unknown component' {
        { Get-VajbanClsid -Component Nope } | Should Throw
    }
}

Describe 'Get-VajbanProgId' {
    It 'returns the add-in ProgID by default' {
        Get-VajbanProgId | Should Be 'Vajban.WordAddin'
    }
    It 'returns the task pane ProgID' {
        Get-VajbanProgId -Component TaskPane | Should Be 'Vajban.TaskPaneControl'
    }
    It 'rejects an unknown component' {
        { Get-VajbanProgId -Component Nope } | Should Throw
    }
}

Describe 'Get-DisabledAddinEntries' {
    $root = 'HKCU:\Software\Microsoft\Office\VajbanTestFixture\Word\Resiliency\DisabledItems'

    BeforeEach {
        if (Test-Path $root) { Remove-Item $root -Recurse -Force }
        New-Item $root -Force | Out-Null
        New-ItemProperty $root -Name 'hit' -PropertyType Binary -Value (New-Blob ('junk ' + $addinClsid.ToLowerInvariant() + ' junk')) -Force | Out-Null
        New-ItemProperty $root -Name 'taskpane' -PropertyType Binary -Value (New-Blob $taskPaneClsid) -Force | Out-Null
        New-ItemProperty $root -Name 'miss' -PropertyType Binary -Value (New-Blob '{11111111-2222-3333-4444-555555555555}') -Force | Out-Null
        New-ItemProperty $root -Name 'stringhit' -PropertyType String -Value ('prefix ' + $addinClsid) -Force | Out-Null
        New-ItemProperty $root -Name '(default)' -PropertyType Binary -Value (New-Blob $addinClsid) -Force | Out-Null
    }
    AfterEach {
        if (Test-Path $root) { Remove-Item $root -Recurse -Force }
    }

    function FixtureHits($hits) {
        return @($hits | Where-Object { $_.Key -like '*VajbanTestFixture*' })
    }

    It 'matches a CLSID inside a UTF-16LE binary blob, case-insensitively' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        @($hits | Where-Object { $_.Name -eq 'hit' }).Count | Should Be 1
        ($hits | Where-Object { $_.Name -eq 'hit' }).Clsid | Should Be $addinClsid
    }
    It 'matches a CLSID in a plain string value' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        @($hits | Where-Object { $_.Name -eq 'stringhit' }).Count | Should Be 1
    }
    It 'ignores a blob holding another CLSID' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        @($hits | Where-Object { $_.Name -eq 'miss' }).Count | Should Be 0
    }
    It 'skips the unnamed default value' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        @($hits | Where-Object { $_.Name -eq '' }).Count | Should Be 0
    }
    It 'returns only the requested CLSIDs' {
        $hits = FixtureHits (Get-DisabledAddinEntries -Clsid @($addinClsid))
        @($hits | Where-Object { $_.Name -eq 'hit' }).Count | Should Be 1
        @($hits | Where-Object { $_.Name -eq 'taskpane' }).Count | Should Be 0
    }
    It 'finds both CLSIDs by default' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        @($hits | Where-Object { $_.Name -eq 'taskpane' }).Count | Should Be 1
    }
}

Describe 'Get-WordBitness' {
    $exe = Join-Path $env:TEMP 'VajbanFakeWord.exe'
    $global:VajbanTestWordPath = $exe
    $global:VajbanTestPlatform = ''

    BeforeEach {
        Mock Get-ItemProperty -ModuleName VajbanCommon -ParameterFilter { $Path -like '*App Paths*' } `
            -MockWith { [pscustomobject]@{ '(default)' = $global:VajbanTestWordPath } }
        Mock Get-ItemProperty -ModuleName VajbanCommon -ParameterFilter { $Path -like '*ClickToRun*' } `
            -MockWith { [pscustomobject]@{ Platform = $global:VajbanTestPlatform } }
    }
    AfterEach {
        if (Test-Path $exe) { Remove-Item $exe -Force }
    }

    It 'reads a 32-bit PE header as x86' {
        New-PeFile $exe 0x14C
        $r = Get-WordBitness
        $r.Path | Should Be $exe
        $r.Is32Bit | Should Be $true
        $r.IsArm64 | Should Be $false
    }
    It 'reads a 64-bit PE header as x64' {
        New-PeFile $exe 0x8664
        $r = Get-WordBitness
        $r.Is32Bit | Should Be $false
        $r.IsArm64 | Should Be $false
    }
    It 'reads an ARM64 PE header' {
        New-PeFile $exe 0xAA64
        $r = Get-WordBitness
        $r.Is32Bit | Should Be $false
        $r.IsArm64 | Should Be $true
    }
    It 'falls back to the ClickToRun platform for a truncated file' {
        [IO.File]::WriteAllBytes($exe, (New-Object byte[] 10))
        $global:VajbanTestPlatform = 'x86'
        $r = Get-WordBitness 3>$null
        $r.Is32Bit | Should Be $true
        $r.IsArm64 | Should Be $false
    }
    It 'falls back to the ClickToRun platform for a bad PE offset' {
        $bytes = New-Object byte[] 0x40
        [BitConverter]::GetBytes(0x1000).CopyTo($bytes, 0x3C)
        [IO.File]::WriteAllBytes($exe, $bytes)
        $global:VajbanTestPlatform = 'ARM64'
        $r = Get-WordBitness 3>$null
        $r.Is32Bit | Should Be $false
        $r.IsArm64 | Should Be $true
    }
    It 'leaves bitness unknown without a platform' {
        [IO.File]::WriteAllBytes($exe, (New-Object byte[] 10))
        $global:VajbanTestPlatform = ''
        $r = Get-WordBitness 3>$null
        $r.Is32Bit | Should Be $null
        $r.IsArm64 | Should Be $false
    }
}
