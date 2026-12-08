#!/usr/bin/env pwsh
<#
.SYNOPSIS
X02: run the packaged desktop app with `--smoke` and verify its verdict.

.DESCRIPTION
Shared by `.github/workflows/ci.yml` and `.github/workflows/release.yml` so the
smoke code exists once. A Windows GUI process has no console (W03), so
`apps/desktop/src/main.ts` also writes the verdict to the file named by
`SIQRAFT_SMOKE_OUT`; this script polls that file instead of stdout.

The script uses only portable paths and probes, so it runs unchanged against the
Linux unpacked build (`dist/linux-unpacked/siqraft-desktop`) when `pwsh` is
available.

.PARAMETER Exe
Path to the packaged executable (`Siqraft.exe` on Windows).

.PARAMETER Siq
Path to the `.siq` fixture opened by the smoke run.

.PARAMETER TimeoutSeconds
How long to wait for the `SMOKE OK` verdict before killing the app. Default 120.

.EXAMPLE
pwsh -File scripts/win-smoke.ps1 -Exe dist/win-unpacked/Siqraft.exe `
  -Siq fixtures/si/test.siq
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Exe,

    [Parameter(Mandatory = $true)]
    [string]$Siq,

    [ValidateRange(1, 3600)]
    [int]$TimeoutSeconds = 120
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$okPattern = 'SMOKE OK http://127\.0\.0\.1:\d+'
$failPattern = 'SMOKE FAIL'
# Poll interval while waiting for the verdict, and how long the app gets to exit
# on its own once the verdict is known.
$pollMilliseconds = 500
$exitGraceMilliseconds = 5000

function Write-VerdictFile {
    param([Parameter(Mandatory = $true)][string]$Path)

    if (Test-Path -LiteralPath $Path) {
        Write-Host "win-smoke: verdict file $Path"
        Get-Content -LiteralPath $Path
    }
}

foreach ($entry in @(@{ Name = 'exe'; Path = $Exe }, @{ Name = 'siq'; Path = $Siq })) {
    if (-not (Test-Path -LiteralPath $entry.Path -PathType Leaf)) {
        Write-Host "win-smoke: FAIL: $($entry.Name) not found: $($entry.Path)"
        exit 1
    }
}

$exePath = (Resolve-Path -LiteralPath $Exe).Path
$siqPath = (Resolve-Path -LiteralPath $Siq).Path
# Unique per run so a stale verdict from an earlier attempt cannot be read.
$out = Join-Path ([System.IO.Path]::GetTempPath()) "siqraft-smoke-$PID.txt"
Remove-Item -LiteralPath $out -Force -ErrorAction SilentlyContinue

$previousOut = $env:SIQRAFT_SMOKE_OUT
$env:SIQRAFT_SMOKE_OUT = $out

$process = $null
try {
    try {
        $process = Start-Process -FilePath $exePath -ArgumentList '--smoke', $siqPath `
            -WorkingDirectory (Get-Location) -PassThru
    }
    catch {
        Write-Host "win-smoke: FAIL: cannot start $exePath`: $($_.Exception.Message)"
        exit 1
    }

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $ok = $false
    $reportedFailure = $false
    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $out) {
            $verdict = Get-Content -LiteralPath $out -Raw -ErrorAction SilentlyContinue
            if ($null -ne $verdict -and $verdict -match $okPattern) {
                $ok = $true
                break
            }
            if ($null -ne $verdict -and $verdict -match $failPattern) {
                $reportedFailure = $true
                break
            }
        }
        if ($process.HasExited) {
            break
        }
        Start-Sleep -Milliseconds $pollMilliseconds
    }

    $forced = $false
    if (-not $process.HasExited) {
        if (-not $process.WaitForExit($exitGraceMilliseconds)) {
            Stop-Process -Id $process.Id -Force
            $forced = $true
        }
    }

    Write-VerdictFile -Path $out

    if ($ok) {
        if (-not $forced -and $process.HasExited -and $process.ExitCode -ne 0) {
            Write-Host "win-smoke: FAIL: SMOKE OK but the process exited with code $($process.ExitCode)"
            exit 1
        }
        Write-Host 'win-smoke: OK'
        exit 0
    }

    if ($reportedFailure) {
        Write-Host 'win-smoke: FAIL: the app reported SMOKE FAIL'
    }
    elseif ($forced) {
        Write-Host "win-smoke: FAIL: no SMOKE OK within $TimeoutSeconds s; the process was killed"
    }
    else {
        Write-Host "win-smoke: FAIL: the app exited with code $($process.ExitCode) before writing a verdict"
    }
    exit 1
}
finally {
    if ($null -eq $previousOut) {
        Remove-Item Env:SIQRAFT_SMOKE_OUT -ErrorAction SilentlyContinue
    }
    else {
        $env:SIQRAFT_SMOKE_OUT = $previousOut
    }
    Remove-Item -LiteralPath $out -Force -ErrorAction SilentlyContinue
}
