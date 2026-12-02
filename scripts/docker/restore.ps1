#requires -Version 7.2
param([Parameter(Mandatory)][string]$BackupPath,
    [Parameter(Mandatory)][string]$Database, [string]$EnvFile = '.env')
. "$PSScriptRoot/common.ps1"
Initialize-Deployment -EnvFile $EnvFile
if ($Database -notmatch '^aca_restore_[a-z0-9_]{1,45}$') { throw 'Restore database must start with aca_restore_ and contain only lowercase letters, digits, and underscores.' }
$backup = (Resolve-Path -LiteralPath $BackupPath).Path
if (!(Test-Path -LiteralPath "$backup.sha256")) { throw 'Backup checksum file is missing.' }
if ((Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash -ne (Get-Content -LiteralPath "$backup.sha256" -Raw).Trim()) { throw 'Backup checksum mismatch.' }
$temporaryFile = "/tmp/aca-restore-$([Guid]::NewGuid().ToString('N')).dump"
try {
    # createdb fails if the target exists. Production data is never overwritten.
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'createdb', '-U', 'aca_admin', '-O', 'aca_migrator', $Database)
    $setup = 'CREATE EXTENSION vector; CREATE EXTENSION hstore; CREATE EXTENSION "uuid-ossp"; GRANT USAGE ON SCHEMA public TO aca_app; ALTER DEFAULT PRIVILEGES FOR ROLE aca_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO aca_app;'
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', $Database, '-v', 'ON_ERROR_STOP=1', '-c', $setup)
    Invoke-Compose -Arguments @('cp', $backup, "postgres:$temporaryFile")
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'pg_restore', '-U', 'aca_admin', '-d', $Database,
        '--role=aca_migrator', '--exit-on-error', '--no-owner', '--no-acl', $temporaryFile)
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'psql', '-U', 'aca_admin', '-d', $Database,
        '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT version, success FROM flyway_schema_history ORDER BY installed_rank; SELECT count(*) AS users FROM users; SELECT count(*) AS vectors FROM vector_store;')
    Write-Host "Restore verified in $Database. Application validation and a deliberate connection switch are separate steps."
} finally {
    Invoke-Compose -Arguments @('exec', '-T', 'postgres', 'rm', '-f', $temporaryFile)
}
