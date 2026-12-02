#requires -Version 7.2
param([string]$Directory = '.secrets', [switch]$TestOnly)
. "$PSScriptRoot/common.ps1"
$directoryPath = [IO.Path]::GetFullPath($Directory, $script:RepositoryRoot)
$names = @('DB_ADMIN_PASSWORD', 'DB_PASSWORD', 'DB_MIGRATION_PASSWORD', 'GITHUB_CLIENT_SECRET',
    'OPENROUTER_API_KEY', 'TOKEN_ENCRYPTOR_PASSWORD', 'TOKEN_ENCRYPTOR_SALT')
foreach ($name in $names) {
    if (Test-Path -LiteralPath (Join-Path $directoryPath $name)) { throw "Secret $name already exists. Initialization never replaces existing keys." }
}
New-Item -ItemType Directory -Force -Path $directoryPath | Out-Null
if ($IsWindows) {
    $acl = Get-Acl -LiteralPath $directoryPath
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18')) {
        $rule = [Security.AccessControl.FileSystemAccessRule]::new(
            [Security.Principal.SecurityIdentifier]::new($sid), 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $directoryPath -AclObject $acl
} else {
    & chmod 700 $directoryPath
    if ($LASTEXITCODE -ne 0) { throw 'Could not secure secret directory.' }
}
foreach ($name in $names) {
    if ($name -in @('GITHUB_CLIENT_SECRET', 'OPENROUTER_API_KEY')) {
        if ($TestOnly) { $value = 'test-only-not-a-live-credential' }
        else {
            $secure = Read-Host $name -AsSecureString
            $value = [Net.NetworkCredential]::new('', $secure).Password
            if ([string]::IsNullOrWhiteSpace($value)) { throw "$name cannot be empty." }
        }
    } else {
        $length = if ($name -eq 'TOKEN_ENCRYPTOR_SALT') { 8 } else { 32 }
        $value = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes($length)).ToLowerInvariant()
    }
    [IO.File]::WriteAllText((Join-Path $directoryPath $name), $value)
    if (!$IsWindows) {
        # Non-root containers need file read access; the parent directory is 0700.
        & chmod 444 (Join-Path $directoryPath $name)
        if ($LASTEXITCODE -ne 0) { throw 'Could not set container-readable secret permissions.' }
    }
    $value = $null
}
Write-Host "Created secret files in $directoryPath. Back up the encryption keys securely."
if ($TestOnly) { Write-Warning 'These provider credentials are fake and cannot be used for a live deployment.' }
