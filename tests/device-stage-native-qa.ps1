# Native kernel primitive QA only. No installation, release pin, service,
# device, firewall, COM or real managed package path. The helper has no production CLI.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess -or [Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Windows x64 PowerShell required' }
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$source = Join-Path $repo 'device-stage-native.cs'
$devSource = Join-Path $repo 'device-stage-native-dev.cs'
$catalog = Join-Path $repo 'device-stage-native-catalog.cs'
$csc = Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) { throw 'Preinstalled Framework64 csc unavailable; no build' }
# Unique sibling output, never copy or overwrite a live executable or commit binary.
$parent = Split-Path -Parent $repo
$out = Join-Path $parent ('chatik-native-stage-qa-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
$exe = Join-Path $out 'ChatikDeviceStageNative-QA.exe'
& $csc /nologo /target:exe /platform:x64 /optimize+ "/out:$exe" $source $devSource $catalog
if ($LASTEXITCODE -ne 0) { throw 'Native self-test helper compilation failed' }
$proof = @(& $exe --self-test)
if ($LASTEXITCODE -ne 0 -or $proof.Count -ne 1 -or $proof[0] -ne 'native-stage-self-test ok count=22 junction=tested hardlink=tested') { throw 'Native QA blocked; no release or install claim' }
[pscustomobject]@{
    status = 'native-kernel-primitive-only'
    tests = 22
    junction = 'tested'
    hardlink = 'tested'
    sourceSha256 = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()
    executableSha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
    executable = $exe
    remainingGates = @('trusted-release-pin','durable-owner-consent-transaction','main-private-IPC','crash-reconciliation','same-user-race-boundary','physical-device-QA')
} | ConvertTo-Json -Compress
