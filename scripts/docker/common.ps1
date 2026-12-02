#requires -Version 7.2
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:RepositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))

function Invoke-Docker {
    param([string[]]$Arguments, [switch]$Capture)
    if ($Capture) {
        $output = & docker @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Docker command failed (exit $LASTEXITCODE)." }
        return $output
    }
    & docker @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed (exit $LASTEXITCODE)." }
}

function Invoke-Compose {
    param([string[]]$Arguments, [switch]$Capture)
    Invoke-Docker -Arguments ($script:ComposeArguments + $Arguments) -Capture:$Capture
}

function Initialize-Deployment {
    param([string]$EnvFile = '.env', [switch]$Monitoring)
    $script:EnvironmentFile = [IO.Path]::GetFullPath($EnvFile, $script:RepositoryRoot)
    if (!(Test-Path -LiteralPath $script:EnvironmentFile -PathType Leaf)) {
        throw 'Configuration file missing. Copy .env.example to .env and configure it first.'
    }
    $script:ComposeArguments = @('compose', '--project-directory', $script:RepositoryRoot,
        '--env-file', $script:EnvironmentFile)
    $imageLock = Join-Path $script:RepositoryRoot '.deploy/images.env'
    $snapshotDirectory = Join-Path $script:RepositoryRoot '.deploy/releases'
    if ((Split-Path $script:EnvironmentFile) -ne $snapshotDirectory -and (Test-Path -LiteralPath $imageLock)) {
        $script:ComposeArguments += @('--env-file', $imageLock)
    }
    $script:ComposeArguments += @('-f', (Join-Path $script:RepositoryRoot 'docker-compose.yml'))
    if ($Monitoring) { $script:ComposeArguments += @('--profile', 'monitoring') }
    $script:DeploymentConfig = ((Invoke-Compose -Arguments @('config', '--format', 'json') -Capture) -join "`n") |
        ConvertFrom-Json -AsHashtable
    $controlMount = $script:DeploymentConfig.services.edge.volumes |
        Where-Object { $_.target -eq '/etc/caddy/control' }
    $script:ControlDirectory = $controlMount.source
    New-Item -ItemType Directory -Force -Path $script:ControlDirectory | Out-Null
    $controlFile = Join-Path $script:ControlDirectory 'maintenance.caddy'
    if (!(Test-Path -LiteralPath $controlFile)) { [IO.File]::WriteAllText($controlFile, "# Normal operation`n") }
}

function Test-ServiceRunning {
    param([string]$Service)
    return !!((Invoke-Compose -Arguments @('ps', '--status', 'running', '-q', $Service) -Capture) -join '')
}

function Set-Maintenance {
    param([bool]$Enabled)
    $content = if ($Enabled) { 'respond "Deployment in progress. Please retry shortly." 503' } else { '# Normal operation' }
    [IO.File]::WriteAllText((Join-Path $script:ControlDirectory 'maintenance.caddy'), "$content`n")
    if (Test-ServiceRunning edge) {
        Invoke-Compose -Arguments @('exec', '-T', 'edge', 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile')
    }
}

function Get-InfrastructureHash {
    $paths = @('docker-compose.yml', 'docker/caddy/Caddyfile', 'docker/monitoring/prometheus.yml', 'docker/monitoring/alerts.yml')
    return ($paths | ForEach-Object { (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $script:RepositoryRoot $_)).Hash }) -join ':'
}
