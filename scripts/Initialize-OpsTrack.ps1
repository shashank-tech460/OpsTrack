# Run in the PowerShell session that will launch the project tools.
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$localRoot = Join-Path $projectRoot '.opstrack-local'
$cacheRoot = Join-Path $localRoot 'cache'
$npmCache = Join-Path $cacheRoot 'npm'
$playwrightCache = Join-Path $cacheRoot 'playwright'
$tempDirectory = Join-Path $localRoot 'temp'
$logDirectory = Join-Path $localRoot 'logs'

foreach ($path in @($localRoot, $cacheRoot, $npmCache, $playwrightCache, $tempDirectory, $logDirectory)) {
    $existing = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
    if ($existing -and ($existing.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
        throw "OpsTrack storage must be a normal directory. Found a link or junction at '$path'."
    }

    [System.IO.Directory]::CreateDirectory($path) | Out-Null
}

$env:npm_config_cache = $npmCache
$env:PLAYWRIGHT_BROWSERS_PATH = $playwrightCache
$env:TEMP = $tempDirectory
$env:TMP = $tempDirectory

Write-Output 'OpsTrack environment (current process)'
Write-Output "  Project root: $projectRoot"
Write-Output "  npm cache:    $npmCache"
Write-Output "  Playwright:   $playwrightCache"
Write-Output "  TEMP and TMP: $tempDirectory"
Write-Output "  Local logs:   $logDirectory"
