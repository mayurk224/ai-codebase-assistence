#requires -Version 7.2
param([string]$EnvFile = '.env', [switch]$Monitoring)
. "$PSScriptRoot/common.ps1"
Initialize-Deployment -EnvFile $EnvFile -Monitoring:$Monitoring
$origin = $script:DeploymentConfig.services.server.environment.FRONTEND_URL.TrimEnd('/')
function Assert-True([bool]$Condition, [string]$Message) {
    if (!$Condition) { throw $Message }
}
$handler = [Net.Http.HttpClientHandler]::new()
$handler.AllowAutoRedirect = $false
$handler.UseCookies = $false
$http = [Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(30)
try {
    foreach ($case in @(@('/healthz', 200), @('/login', 200), @('/api/auth/login-url', 200),
        @('/api/auth/me', 401), @('/actuator/prometheus', 404))) {
        $response = $http.GetAsync("$origin$($case[0])").GetAwaiter().GetResult()
        try { Assert-True ([int]$response.StatusCode -eq $case[1]) "Unexpected status for $($case[0]): $([int]$response.StatusCode)" }
        finally { $response.Dispose() }
    }
    # Starts OAuth but never follows the redirect to GitHub or calls a live provider.
    $oauth = $http.GetAsync("$origin/oauth2/authorization/github").GetAwaiter().GetResult()
    try {
        Assert-True ([int]$oauth.StatusCode -eq 302) 'OAuth initiation failed.'
        Assert-True ($oauth.Headers.Location.Host -eq 'github.com') 'Unexpected OAuth provider.'
        $cookies = $oauth.Headers.GetValues('Set-Cookie') -join ';'
        Assert-True ($cookies -match 'ACA_SESSION=' -and $cookies -match 'HttpOnly' -and $cookies -match 'SameSite=Lax') 'Session cookie attributes are incorrect.'
        if ($origin.StartsWith('https://')) { Assert-True ($cookies -match ';\s*Secure') 'HTTPS session cookie lacks Secure.' }
    } finally { $oauth.Dispose() }
    foreach ($service in @('server', 'client', 'edge')) {
        $id = ((Invoke-Compose -Arguments @('ps', '-q', $service) -Capture) -join '').Trim()
        Assert-True (![string]::IsNullOrEmpty($id)) "$service container missing."
        $container = (((Invoke-Docker -Arguments @('inspect', $id) -Capture) -join "`n") | ConvertFrom-Json -AsHashtable -NoEnumerate)[0]
        Assert-True ($container.State.Health.Status -eq 'healthy') "$service is unhealthy."
        Assert-True ($container.Config.User -eq '10001:10001') "$service is not using the expected non-root identity."
        Assert-True $container.HostConfig.ReadonlyRootfs "$service root filesystem is writable."
        Assert-True ($container.HostConfig.Memory -gt 0 -and $container.HostConfig.NanoCpus -gt 0) "$service resource limits are missing."
        if ($service -ne 'edge') { Assert-True ($container.HostConfig.PortBindings.Count -eq 0) "$service has published ports." }
    }
    Invoke-Compose -Arguments @('exec', '-T', 'client', 'node', '-e',
        "fetch('http://server:8080/api/auth/me').then(r=>process.exit(r.status===401?0:1)).catch(()=>process.exit(1))")
    $db = ((Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', 'aca', '-Atc',
        "SELECT (SELECT count(*) FROM flyway_schema_history WHERE success)::text || ':' || (SELECT count(*) FROM spring_session)::text || ':' || has_schema_privilege('aca_app','public','CREATE')::text") -Capture) -join '').Trim()
    $databaseChecks = $db.Split(':')
    Assert-True ($databaseChecks.Count -eq 3 -and [int]$databaseChecks[0] -ge 2 -and
        [int]$databaseChecks[1] -gt 0 -and $databaseChecks[2] -eq 'false') 'Migrations, durable OAuth session, or runtime role permissions failed verification.'
    if ($Monitoring) {
        $port = $script:DeploymentConfig.services.prometheus.ports[0].published
        $deadline = [DateTime]::UtcNow.AddSeconds(60)
        do {
            $result = Invoke-RestMethod "http://127.0.0.1:$port/api/v1/query?query=up%7Bjob%3D%22aca-server%22%7D"
            if ($result.data.result.Count -gt 0 -and $result.data.result[0].value[1] -eq '1') { break }
            if ([DateTime]::UtcNow -gt $deadline) { throw 'Prometheus did not scrape the backend successfully.' }
            Start-Sleep -Seconds 2
        } while ($true)
    }
    Invoke-Compose -Arguments @('ps')
    Write-Host 'Container, routing, OAuth session persistence, migration, security, and connectivity checks passed.'
    Write-Host 'Complete authenticated indexing/chat and provider performance checks using docs/DOCKER_DEPLOYMENT.md.'
} finally { $http.Dispose(); $handler.Dispose() }
