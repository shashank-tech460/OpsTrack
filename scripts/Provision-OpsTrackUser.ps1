[CmdletBinding(DefaultParameterSetName = 'Account')]
param(
    [Parameter(Mandatory)]
    [ValidateSet('member', 'admin')]
    [string]$Role,

    [Parameter(Mandatory, ParameterSetName = 'Account')]
    [string]$Email,

    [Parameter(Mandatory, ParameterSetName = 'Account')]
    [string]$DisplayName,

    [Parameter(Mandatory, ParameterSetName = 'Demo')]
    [switch]$Demo
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$apiRoot = Join-Path $projectRoot 'apps\api'
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
$password = Read-Host 'Password (at least 12 characters, at most 128 UTF-8 bytes)' -AsSecureString

$bstr = [IntPtr]::Zero
$bytes = $null
$process = [System.Diagnostics.Process]::new()
try {
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
    $payload = @{
        mode = 'account'
        email = $Email
        displayName = $DisplayName
        role = $Role
        password = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    if ($Demo) {
        $payload.mode = 'demo'
        $payload.Remove('email')
        $payload.Remove('displayName')
    }
    $json = ConvertTo-Json -InputObject $payload -Compress
    $bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($json)

    $process.StartInfo.FileName = $node
    $process.StartInfo.Arguments = '--env-file-if-exists=.env --import=tsx scripts/provision-user.ts'
    $process.StartInfo.WorkingDirectory = $apiRoot
    $process.StartInfo.UseShellExecute = $false
    $process.StartInfo.CreateNoWindow = $true
    $process.StartInfo.RedirectStandardInput = $true
    if (-not $process.Start()) { throw 'Could not start account provisioning.' }
    $process.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
    $process.StandardInput.Close()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { throw 'Account provisioning failed.' }
} finally {
    if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
    if ($bstr -ne [IntPtr]::Zero) {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    $payload = $null
    $json = $null
    $password.Dispose()
    $process.Dispose()
}
