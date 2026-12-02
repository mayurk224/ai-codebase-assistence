#requires -Version 7.2
param([string]$EnvFile = '.env', [string]$ReleaseTag, [switch]$Build, [switch]$Pull,
    [switch]$Monitoring, [int]$DrainTimeoutSeconds = 1800)
. "$PSScriptRoot/common.ps1"
$previousTag = $env:RELEASE_TAG
$deploymentLock = $null
try {
    if ($ReleaseTag) { $env:RELEASE_TAG = $ReleaseTag }
    Initialize-Deployment -EnvFile $EnvFile -Monitoring:$Monitoring
    $tag = ($script:DeploymentConfig.services.server.image -split ':')[-1]
    if ($tag -notmatch '^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$' -or $tag -eq 'replace-with-git-sha') { throw 'Use a valid immutable release tag.' }
    $releaseDir = Join-Path $script:RepositoryRoot '.deploy/releases'
    New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
    $deploymentLock = [IO.File]::Open((Join-Path $script:RepositoryRoot '.deploy/deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    if ($Build -and $Pull) { throw 'Choose Build or Pull, not both.' }
    if ($Build) { Invoke-Compose -Arguments @('build', '--pull', 'server', 'client', 'edge') }
    if ($Pull) { Invoke-Compose -Arguments @('pull', 'server', 'client', 'edge') }
    $images = @{}
    foreach ($service in @('server', 'client', 'edge')) {
        $ref = $script:DeploymentConfig.services[$service].image
        $images[$service] = ((Invoke-Docker -Arguments @('image', 'inspect', '--format', '{{.Id}}', $ref) -Capture) -join '').Trim()
    }
    $manifestFile = Join-Path $releaseDir "$tag.json"
    if (Test-Path -LiteralPath $manifestFile) {
        $existing = Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json -AsHashtable
        foreach ($service in $images.Keys) {
            if ($existing.images[$service] -ne $images[$service]) { throw "Release tag $tag was reused with different images. Choose a new tag." }
        }
    }
    Set-Maintenance $true
    if (Test-ServiceRunning server) {
        $deadline = [DateTime]::UtcNow.AddSeconds($DrainTimeoutSeconds)
        do {
            $active = ((Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', 'aca',
                '-Atc', "SELECT count(*) FROM repositories WHERE index_status = 'INDEXING'") -Capture) -join '').Trim()
            if ([int]$active -eq 0) { break }
            if ([DateTime]::UtcNow -gt $deadline) { throw 'Indexing did not drain. Maintenance remains enabled; inspect the jobs before retrying.' }
            Start-Sleep -Seconds 5
        } while ($true)
        Invoke-Compose -Arguments @('stop', 'client', 'server')
    }
    if (Test-ServiceRunning postgres) { & "$PSScriptRoot/backup.ps1" -EnvFile $EnvFile }
    Invoke-Compose -Arguments @('up', '-d', '--no-build', '--wait', '--wait-timeout', '300')
    Set-Maintenance $false
    try { & "$PSScriptRoot/test.ps1" -EnvFile $EnvFile -Monitoring:$Monitoring }
    catch { Set-Maintenance $true; throw }
    $snapshot = Join-Path $releaseDir "$tag.env"
    $text = [IO.File]::ReadAllText($script:EnvironmentFile)
    $lockPath = Join-Path $script:RepositoryRoot '.deploy/images.env'
    if (Test-Path -LiteralPath $lockPath) { $text += "`n" + [IO.File]::ReadAllText($lockPath) }
    $text += "`nRELEASE_TAG=$tag`n"
    [IO.File]::WriteAllText($snapshot, $text)
    $manifest = @{ release = $tag; deployedAt = [DateTime]::UtcNow.ToString('o'); images = $images;
        infrastructureHash = Get-InfrastructureHash; environmentSnapshot = $snapshot; monitoring = [bool]$Monitoring }
    [IO.File]::WriteAllText($manifestFile, ($manifest | ConvertTo-Json -Depth 5))
    Write-Host "Release $tag is healthy. Manifest: $manifestFile"
} finally {
    if ($deploymentLock) { $deploymentLock.Dispose() }
    if ($null -eq $previousTag) { Remove-Item Env:RELEASE_TAG -ErrorAction SilentlyContinue } else { $env:RELEASE_TAG = $previousTag }
}
