#requires -Version 7.2
param([string]$EnvFile = '.env', [string]$Destination)
. "$PSScriptRoot/common.ps1"
Initialize-Deployment -EnvFile $EnvFile
if (!$Destination) { $Destination = Join-Path $script:RepositoryRoot "backups/aca-$([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')).dump" }
$destinationPath = [IO.Path]::GetFullPath($Destination)
if (Test-Path -LiteralPath $destinationPath) { throw 'Backup destination already exists.' }
New-Item -ItemType Directory -Force -Path (Split-Path $destinationPath) | Out-Null
$temporaryFile = "/tmp/aca-backup-$([Guid]::NewGuid().ToString('N')).dump"
try {
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'pg_dump', '-U', 'aca_admin', '-d', 'aca',
        '--format=custom', '--no-owner', '--no-acl', '--no-comments', '--file', $temporaryFile)
    Invoke-Compose -Arguments @('cp', "postgres:$temporaryFile", $destinationPath)
    if ((Get-Item -LiteralPath $destinationPath).Length -eq 0) { throw 'Backup is empty.' }
    $hash = (Get-FileHash -LiteralPath $destinationPath -Algorithm SHA256).Hash
    [IO.File]::WriteAllText("$destinationPath.sha256", $hash)
    if (!$IsWindows) { & chmod 600 $destinationPath "$destinationPath.sha256" }
    Write-Host "Backup written: $destinationPath. Copy to encrypted off-host storage."
} finally {
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'rm', '-f', $temporaryFile)
}
