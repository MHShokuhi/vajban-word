# Tests for VajbanCommon.psm1 - compatible with Pester 3.4 (Windows PowerShell) and Pester 5 (pwsh/CI).
# Run: Invoke-Pester -Script vajban-word\tests\VajbanCommon.Tests.ps1   (Pester 3.4/4)
#      Invoke-Pester -Path   vajban-word\tests\VajbanCommon.Tests.ps1   (Pester 5)
# Pester 5 does not share variables or functions defined in a Describe body with
# It/BeforeEach/AfterEach, and Pester 3.4 accepts only `Should Be` while Pester 5
# accepts only `Should -Be`: runtime state lives in BeforeAll and assertions go
# through the two helpers below.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$modulePath = Join-Path (Split-Path -Parent $here) 'VajbanCommon.psm1'
Import-Module $modulePath -Force

function global:AssertEqual($actual, $expected, [string]$what = 'value') {
    if ($actual -ne $expected) { throw "$what - expected [$expected], got [$actual]" }
}
function global:AssertThrows([scriptblock]$block, [string]$what = 'call') {
    $threw = $false
    try { & $block | Out-Null } catch { $threw = $true }
    if (-not $threw) { throw "$what - expected an exception, none was thrown" }
}

Describe 'Get-VajbanClsid' {
    BeforeAll {
        $addinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
        $taskPaneClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'
    }
    It 'returns the add-in CLSID by default' {
        AssertEqual (Get-VajbanClsid) $addinClsid 'default CLSID'
    }
    It 'returns the task pane CLSID' {
        AssertEqual (Get-VajbanClsid -Component TaskPane) $taskPaneClsid 'task pane CLSID'
    }
    It 'rejects an unknown component' {
        AssertThrows { Get-VajbanClsid -Component Nope } 'unknown component'
    }
}

Describe 'Get-VajbanProgId' {
    It 'returns the add-in ProgID by default' {
        AssertEqual (Get-VajbanProgId) 'Vajban.WordAddin' 'default ProgID'
    }
    It 'returns the task pane ProgID' {
        AssertEqual (Get-VajbanProgId -Component TaskPane) 'Vajban.TaskPaneControl' 'task pane ProgID'
    }
    It 'rejects an unknown component' {
        AssertThrows { Get-VajbanProgId -Component Nope } 'unknown component'
    }
}

Describe 'Get-DisabledAddinEntries' {
    BeforeAll {
        $root = 'HKCU:\Software\Microsoft\Office\VajbanTestFixture\Word\Resiliency\DisabledItems'
        $addinClsid = '{7B0E2A1C-5D3F-4C8A-9E2B-1F4A6C8D0E31}'
        $taskPaneClsid = '{9A4D3F27-8B1E-4E6D-8C5A-2D7F0B3E6C92}'
        # Word stores a disabled add-in's CLSID as UTF-16LE text inside a binary
        # blob: pad it with non-printable bytes like the real entry.
        function New-Blob([string]$text) {
            $bytes = [Text.Encoding]::Unicode.GetBytes($text)
            return [byte[]](@(1, 0, 2, 0) + $bytes + @(255, 255))
        }
        function FixtureHits($hits) {
            return @($hits | Where-Object { $_.Key -like '*VajbanTestFixture*' })
        }
    }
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

    It 'matches a CLSID inside a UTF-16LE binary blob, case-insensitively' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'hit' }).Count) 1 'blob hit count'
        AssertEqual ($hits | Where-Object { $_.Name -eq 'hit' } | Select-Object -ExpandProperty Clsid) $addinClsid 'blob hit CLSID'
    }
    It 'matches a CLSID in a plain string value' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'stringhit' }).Count) 1 'string hit count'
    }
    It 'ignores a blob holding another CLSID' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'miss' }).Count) 0 'unrelated CLSID count'
    }
    It 'skips the unnamed default value' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        AssertEqual (@($hits | Where-Object { $_.Name -eq '' }).Count) 0 'default value count'
    }
    It 'returns only the requested CLSIDs' {
        $hits = FixtureHits (Get-DisabledAddinEntries -Clsid @($addinClsid))
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'hit' }).Count) 1 'requested CLSID found'
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'taskpane' }).Count) 0 'other CLSID filtered'
    }
    It 'finds both CLSIDs by default' {
        $hits = FixtureHits (Get-DisabledAddinEntries)
        AssertEqual (@($hits | Where-Object { $_.Name -eq 'taskpane' }).Count) 1 'second CLSID found'
    }
}

Describe 'Get-WordBitness' {
    BeforeAll {
        $exe = Join-Path $env:TEMP 'VajbanFakeWord.exe'
        $global:VajbanTestWordPath = $exe
        $global:VajbanTestPlatform = ''
        # A minimal PE file: e_lfanew at 0x3C, "PE\0\0" and the machine word at the offset.
        function New-PeFile([string]$path, [int]$machine, [int]$peOffset = 0x80, [int]$size = 0x100) {
            $bytes = New-Object byte[] $size
            [BitConverter]::GetBytes($peOffset).CopyTo($bytes, 0x3C)
            [Text.Encoding]::ASCII.GetBytes('PE').CopyTo($bytes, $peOffset)
            [BitConverter]::GetBytes([uint16]$machine).CopyTo($bytes, $peOffset + 4)
            [IO.File]::WriteAllBytes($path, $bytes)
        }
    }
    BeforeEach {
        Mock Get-ItemProperty -ModuleName VajbanCommon -ParameterFilter { $Path -like '*App Paths*' } `
            -MockWith { [pscustomobject]@{ '(default)' = $global:VajbanTestWordPath } }
        Mock Get-ItemProperty -ModuleName VajbanCommon -ParameterFilter { $Path -like '*ClickToRun*' } `
            -MockWith { [pscustomobject]@{ Platform = $global:VajbanTestPlatform } }
    }
    AfterEach {
        if ($exe -and (Test-Path $exe)) { Remove-Item $exe -Force }
    }

    It 'reads a 32-bit PE header as x86' {
        New-PeFile $exe 0x14C
        $r = Get-WordBitness
        AssertEqual $r.Path $exe 'path'
        AssertEqual $r.Is32Bit $true 'Is32Bit'
        AssertEqual $r.IsArm64 $false 'IsArm64'
    }
    It 'reads a 64-bit PE header as x64' {
        New-PeFile $exe 0x8664
        $r = Get-WordBitness
        AssertEqual $r.Is32Bit $false 'Is32Bit'
        AssertEqual $r.IsArm64 $false 'IsArm64'
    }
    It 'reads an ARM64 PE header' {
        New-PeFile $exe 0xAA64
        $r = Get-WordBitness
        AssertEqual $r.Is32Bit $false 'Is32Bit'
        AssertEqual $r.IsArm64 $true 'IsArm64'
    }
    It 'falls back to the ClickToRun platform for a truncated file' {
        [IO.File]::WriteAllBytes($exe, (New-Object byte[] 10))
        $global:VajbanTestPlatform = 'x86'
        $r = Get-WordBitness 3>$null
        AssertEqual $r.Is32Bit $true 'Is32Bit'
        AssertEqual $r.IsArm64 $false 'IsArm64'
    }
    It 'falls back to the ClickToRun platform for a bad PE offset' {
        $bytes = New-Object byte[] 0x40
        [BitConverter]::GetBytes(0x1000).CopyTo($bytes, 0x3C)
        [IO.File]::WriteAllBytes($exe, $bytes)
        $global:VajbanTestPlatform = 'ARM64'
        $r = Get-WordBitness 3>$null
        AssertEqual $r.Is32Bit $false 'Is32Bit'
        AssertEqual $r.IsArm64 $true 'IsArm64'
    }
    It 'leaves bitness unknown without a platform' {
        [IO.File]::WriteAllBytes($exe, (New-Object byte[] 10))
        $global:VajbanTestPlatform = ''
        $r = Get-WordBitness 3>$null
        AssertEqual $r.Is32Bit $null 'Is32Bit'
        AssertEqual $r.IsArm64 $false 'IsArm64'
    }
}
