#requires -Version 7.2
param([Parameter(Mandatory)][string]$ReleaseTag)
. "$PSScriptRoot/common.ps1"
if ($ReleaseTag -notmatch '^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$') { throw 'Invalid release tag.' }
$manifestPath = Join-Path $script:RepositoryRoot ".deploy/releases/$ReleaseTag.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json -AsHashtable
if ($manifest.infrastructureHash -ne (Get-InfrastructureHash)) { throw 'Infrastructure files changed. Restore the matching configuration checkout and review database compatibility before rollback.' }
Initialize-Deployment -EnvFile $manifest.environmentSnapshot -Monitoring:$manifest.monitoring
foreach ($service in @('server', 'client', 'edge')) {
    $ref = $script:DeploymentConfig.services[$service].image
    $id = ((Invoke-Docker -Arguments @('image', 'inspect', '--format', '{{.Id}}', $ref) -Capture) -join '').Trim()
    if ($id -ne $manifest.images[$service]) { throw "Retained $service image does not match the release manifest." }
}
& "$PSScriptRoot/deploy.ps1" -EnvFile $manifest.environmentSnapshot -ReleaseTag $ReleaseTag -Monitoring:$manifest.monitoring
