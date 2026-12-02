#requires -Version 7.2
param([string]$EnvFile = '.env')
. "$PSScriptRoot/common.ps1"
Initialize-Deployment -EnvFile $EnvFile
$images = [ordered]@{
    NODE_IMAGE = $script:DeploymentConfig.services.client.build.args.NODE_IMAGE
    JAVA_BUILD_IMAGE = $script:DeploymentConfig.services.server.build.args.JAVA_BUILD_IMAGE
    JAVA_RUNTIME_IMAGE = $script:DeploymentConfig.services.server.build.args.JAVA_RUNTIME_IMAGE
    CADDY_IMAGE = $script:DeploymentConfig.services.edge.build.args.CADDY_IMAGE
    POSTGRES_IMAGE = $script:DeploymentConfig.services.postgres.image
}
# The monitoring service is omitted by config when its profile is disabled.
$monitorConfig = ((Invoke-Compose -Arguments @('--profile', 'monitoring', 'config', '--format', 'json') -Capture) -join "`n") | ConvertFrom-Json -AsHashtable
$images.PROMETHEUS_IMAGE = $monitorConfig.services.prometheus.image
$lines = @('# Reviewed base images. Archive with each release; update deliberately.')
foreach ($entry in $images.GetEnumerator()) {
    Invoke-Docker -Arguments @('pull', $entry.Value)
    $digests = ((Invoke-Docker -Arguments @('image', 'inspect', '--format', '{{json .RepoDigests}}', $entry.Value) -Capture) -join '') | ConvertFrom-Json -NoEnumerate
    if (!$digests -or $digests[0] -notmatch '@sha256:') { throw "No digest found for $($entry.Key)." }
    $lines += "$($entry.Key)=$($digests[0])"
}
[IO.File]::WriteAllLines((Join-Path $script:RepositoryRoot '.deploy/images.env'), $lines)
Write-Host 'Wrote .deploy/images.env. Review image scans before deployment.'
