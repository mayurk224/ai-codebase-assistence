#requires -Version 7.2
param([switch]$SkipBuild, [switch]$KeepContainers, [string]$ReleaseTag)
. "$PSScriptRoot/common.ps1"
function Get-FreePort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try { return $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
$testId = [Guid]::NewGuid().ToString('N').Substring(0, 10)
if (!$ReleaseTag) { $ReleaseTag = "docker-smoke-$testId" }
$project = "aca-test-$testId"
$directory = Join-Path $script:RepositoryRoot ".deploy/integration/$testId"
New-Item -ItemType Directory -Force -Path $directory | Out-Null
& "$PSScriptRoot/init-secrets.ps1" -Directory "$directory/secrets" -TestOnly
$port = Get-FreePort
$tlsPort = Get-FreePort
$metricsPort = Get-FreePort
$envPath = Join-Path $directory 'test.env'
$contents = [IO.File]::ReadAllText((Join-Path $script:RepositoryRoot '.env.example'))
$contents += @"

RELEASE_TAG=$ReleaseTag
COMPOSE_PROJECT_NAME=$project
SITE_ADDRESS=http://localhost
APP_ORIGIN=http://localhost:$port
GITHUB_CLIENT_ID=test-only-client
SESSION_COOKIE_SECURE=false
SECRETS_DIR=$($directory.Replace('\','/'))/secrets
CONTROL_DIR=$($directory.Replace('\','/'))/control
EDGE_BIND_ADDRESS=127.0.0.1
HTTP_PORT=$port
HTTPS_PORT=$tlsPort
PROMETHEUS_PORT=$metricsPort
"@
[IO.File]::WriteAllText($envPath, $contents)
try {
    & "$PSScriptRoot/deploy.ps1" -EnvFile $envPath -Monitoring -Build:(!$SkipBuild)
    Initialize-Deployment -EnvFile $envPath -Monitoring
    # Exercise single-process crash recovery without calling GitHub/OpenRouter.
    $seed = "INSERT INTO users(id,github_id,github_username,display_name,access_token,created_at) VALUES ('00000000-0000-0000-0000-000000000001',1,'test','Test','encrypted-test',now()); INSERT INTO repositories(id,user_id,github_repo_id,owner,name,full_name,is_private,index_status,chunk_count,files_total,files_processed,created_at,updated_at) VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',1,'test','repo','test/repo',false,'INDEXING',0,0,0,now(),now());"
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', 'aca', '-v', 'ON_ERROR_STOP=1', '-c', $seed)
    Invoke-Compose -Arguments @('restart', 'server')
    Invoke-Compose -Arguments @('up', '-d', '--no-build', '--wait', '--wait-timeout', '300')
    & "$PSScriptRoot/test.ps1" -EnvFile $envPath -Monitoring
    $status = ((Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', 'aca', '-Atc',
        "SELECT index_status FROM repositories WHERE id='00000000-0000-0000-0000-000000000002'") -Capture) -join '').Trim()
    if ($status -ne 'FAILED') { throw 'Interrupted indexing recovery failed.' }
    $backup = Join-Path $directory 'integration.dump'
    & "$PSScriptRoot/backup.ps1" -EnvFile $envPath -Destination $backup
    & "$PSScriptRoot/restore.ps1" -EnvFile $envPath -BackupPath $backup -Database "aca_restore_$testId"
    $ids = @(Invoke-Compose -Arguments @('ps', '-q') -Capture)
    Invoke-Docker -Arguments (@('stats', '--no-stream') + $ids)
    Write-Host "Integration checks passed. Test configuration: $envPath"
} catch {
    $failure = $_
    try {
        Initialize-Deployment -EnvFile $envPath -Monitoring
        $logs = Invoke-Compose -Arguments @('logs', '--no-color', '--tail', '200') -Capture
        [IO.File]::WriteAllLines((Join-Path $directory 'logs.txt'), [string[]]$logs)
        Write-Host "Failure logs saved in $directory/logs.txt"
    } catch { Write-Warning 'Unable to collect container logs.' }
    throw $failure
} finally {
    if (!$KeepContainers) {
        Initialize-Deployment -EnvFile $envPath -Monitoring
        if ($script:DeploymentConfig.name -ne $project -or !$project.StartsWith('aca-test-')) { throw 'Refusing cleanup of a non-test project.' }
        Invoke-Compose -Arguments @('down', '--volumes', '--remove-orphans')
    } else { Write-Host "Retained test stack $project at http://localhost:$port" }
}
