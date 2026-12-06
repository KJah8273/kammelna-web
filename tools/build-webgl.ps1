[CmdletBinding()]
param(
    [string]$UnityPath = $env:UNITY_EDITOR_PATH,
    [string]$ProjectPath = (Join-Path $PSScriptRoot '..'),
    [switch]$TestsOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($env:OS -ne 'Windows_NT') {
    throw 'This helper is for Windows. See BUILD_WEBGL.md for the direct Unity command on other systems.'
}

$ProjectPath = (Resolve-Path -LiteralPath $ProjectPath).Path
$versionFile = Join-Path $ProjectPath 'ProjectSettings/ProjectVersion.txt'
$versionText = Get-Content -LiteralPath $versionFile -Raw
if ($versionText -notmatch '(?m)^m_EditorVersion:\s*(\S+)') {
    throw "Cannot read the required Unity version from $versionFile"
}
$requiredVersion = $Matches[1]

if ([string]::IsNullOrWhiteSpace($UnityPath)) {
    $candidates = @()
    if ($env:ProgramFiles) {
        $candidates += Join-Path $env:ProgramFiles "Unity/Hub/Editor/$requiredVersion/Editor/Unity.exe"
    }
    # Also support an editor kept beside this project, as in the uploaded build cache.
    $candidates += Join-Path (Split-Path $ProjectPath -Parent) "UnityEditors/$requiredVersion/Editor/Unity.exe"
    $UnityPath = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
if ([string]::IsNullOrWhiteSpace($UnityPath) -or -not (Test-Path -LiteralPath $UnityPath -PathType Leaf)) {
    throw "Unity $requiredVersion was not found. Install that version with Web Build Support, or pass -UnityPath 'C:\path\to\Editor\Unity.exe'."
}
$UnityPath = (Resolve-Path -LiteralPath $UnityPath).Path
$reportDir = Join-Path $ProjectPath 'BuildReports'
New-Item -ItemType Directory -Path $reportDir -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$logPath = Join-Path $reportDir "webgl-$stamp.log"
$method = 'Kammelna.EditorTools.KammelnaBuild.BuildWebGL'
$successMarker = 'KAMMELNA_BUILD_OK'
if ($TestsOnly) {
    $method = 'Kammelna.EditorTools.KammelnaBuild.RunTests'
    $successMarker = 'KAMMELNA_ALL_TESTS_OK'
}

# Start-Process joins ArgumentList entries; quote filesystem arguments explicitly.
$unityArguments = @(
    '-batchmode', '-quit', '-buildTarget', 'WebGL',
    '-projectPath', ('"{0}"' -f $ProjectPath),
    '-executeMethod', $method,
    '-logFile', ('"{0}"' -f $logPath)
)
Write-Host "Using Unity $requiredVersion. Close this project in the Editor before running this helper."
Write-Host "Build log: $logPath"
$process = Start-Process -FilePath $UnityPath -ArgumentList $unityArguments -WorkingDirectory $ProjectPath -Wait -PassThru
if ($process.ExitCode -ne 0) {
    throw "Unity exited with code $($process.ExitCode). Read $logPath"
}
if (-not (Test-Path -LiteralPath $logPath) -or
    -not (Select-String -LiteralPath $logPath -Pattern $successMarker -SimpleMatch -Quiet)) {
    throw "Unity did not confirm successful completion. Read $logPath"
}
if ($TestsOnly) {
    Write-Host 'All editor test suites passed.'
    return
}

$outputPath = Join-Path $ProjectPath 'Builds/WebGL'
$manifestPath = Join-Path $outputPath 'build-manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
    throw 'Unity reported success, but the build manifest is missing.'
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
foreach ($artifact in $manifest.artifacts) {
    $artifactPath = Join-Path $outputPath $artifact.path
    $actualHash = (Get-FileHash -LiteralPath $artifactPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $artifact.sha256) {
        throw "Artifact integrity check failed: $($artifact.path)"
    }
}
Write-Host "WebGL build and artifact verification succeeded: $outputPath"
Write-Host 'Serve this folder over HTTP or HTTPS; then test it in the target browser.'
