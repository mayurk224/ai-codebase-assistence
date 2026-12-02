#requires -Version 7.2
param([string]$EnvFile = '.env', [int]$DrainTimeoutSeconds = 1800)
. "$PSScriptRoot/common.ps1"
Initialize-Deployment -EnvFile $EnvFile -Monitoring
$deploymentLock = [IO.File]::Open((Join-Path $script:RepositoryRoot '.deploy/deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    Set-Maintenance $true
    if (Test-ServiceRunning server) {
        $deadline = [DateTime]::UtcNow.AddSeconds($DrainTimeoutSeconds)
        do {
            $count = ((Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', 'aca', '-Atc',
                "SELECT count(*) FROM repositories WHERE index_status='INDEXING'") -Capture) -join '').Trim()
            if ([int]$count -eq 0) { break }
            if ([DateTime]::UtcNow -gt $deadline) { throw 'Indexing did not drain; inspect jobs before stopping.' }
            Start-Sleep -Seconds 5
        } while ($true)
    }
    Invoke-Compose -Arguments @('stop')
    Write-Host 'Services stopped; persistent volumes retained. Deploy again to validate and reopen traffic.'
} finally { $deploymentLock.Dispose() }
