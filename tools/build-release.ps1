#requires -Version 5.1
<#
.SYNOPSIS
Build or verify the two local Foundry release assets. Nothing is published.
.DESCRIPTION
Uses Node.js for syntax checks. Writes only to tmp/release/<manifest version>.
Use -VerifyOnly to compare previously built assets with the current sources.
.EXAMPLE
./tools/build-release.ps1 -ExpectedVersion 1.3.0
.EXAMPLE
./tools/build-release.ps1 -VerifyOnly
#>
[CmdletBinding()]
param(
    [string]$ExpectedVersion,
    [switch]$VerifyOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$id = 'sr5-rigger-assistant'
$repository = "https://github.com/chartray-CA/$id"
$scripts = @('scripts/autosoft-sharing.js', 'scripts/sr5-rigger-assistant.js')
$template = 'templates/biofeedback-resist-dialog.hbs'
$files = @('module.json', 'LICENSE', 'README.md', 'styles.css') + $scripts + @($template)

function Assert-ReleaseValue($Field, $Actual, $Expected) {
    if ($Actual -cne $Expected) {
        throw "Incorrect $Field. Expected '$Expected', found '$Actual'."
    }
}

$sourceManifest = Join-Path $root 'module.json'
$manifest = Get-Content -LiteralPath $sourceManifest -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $manifest.version
if ($version -cnotmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "Invalid release version '$version'." }
if ($ExpectedVersion) { Assert-ReleaseValue 'release version' $version $ExpectedVersion }
Assert-ReleaseValue 'id' $manifest.id $id
Assert-ReleaseValue 'url' $manifest.url $repository
Assert-ReleaseValue 'manifest' $manifest.manifest "$repository/releases/latest/download/module.json"
Assert-ReleaseValue 'download' $manifest.download "$repository/releases/download/v$version/$id.zip"
Assert-ReleaseValue 'bugs' $manifest.bugs "$repository/issues"
Assert-ReleaseValue 'changelog' $manifest.changelog "$repository/releases"
Assert-ReleaseValue 'license' $manifest.license 'LICENSE'
Assert-ReleaseValue 'readme' $manifest.readme 'README.md'
Assert-ReleaseValue 'script order' ($manifest.scripts -join '|') ($scripts -join '|')
Assert-ReleaseValue 'styles' ($manifest.styles -join '|') 'styles.css'
Assert-ReleaseValue 'esmodules' $manifest.esmodules.Count 0
Assert-ReleaseValue 'packs' $manifest.packs.Count 0
Assert-ReleaseValue 'socket' $manifest.socket $true
Assert-ReleaseValue 'Foundry minimum' $manifest.compatibility.minimum '14'
Assert-ReleaseValue 'Foundry maximum' $manifest.compatibility.maximum '14'
Assert-ReleaseValue 'system count' $manifest.relationships.systems.Count 1
$system = $manifest.relationships.systems[0]
Assert-ReleaseValue 'system id' $system.id 'shadowrun5e'
Assert-ReleaseValue 'system type' $system.type 'system'
Assert-ReleaseValue 'system manifest' $system.manifest 'https://foundryvtt.com/packages/shadowrun5e'
Assert-ReleaseValue 'system minimum' $system.compatibility.minimum '0.36.3'
if ($manifest.compatibility.verified -notmatch '^14\.[0-9]+$' -or
    [version]$system.compatibility.verified -lt [version]$system.compatibility.minimum) {
    throw 'Inconsistent verified versions in module.json.'
}

foreach ($script in $scripts) {
    $path = Join-Path $root $script
    node --check $path
    if ($LASTEXITCODE -ne 0) { throw "JavaScript syntax check failed for $script." }
    if (Select-String -LiteralPath $path -Pattern '\bnew\s+Dialog\s*\(' -Quiet) {
        throw "Legacy Dialog constructor in $script."
    }
}
$main = Get-Content -LiteralPath (Join-Path $root $scripts[1]) -Raw -Encoding UTF8
$readme = Get-Content -LiteralPath (Join-Path $root 'README.md') -Raw -Encoding UTF8
Assert-ReleaseValue 'source header' ($main -split '\r?\n', 2)[0] "/* SR5 Rigger Assistant v$version"
Assert-ReleaseValue 'README heading' ($readme -split '\r?\n', 2)[0] "# SR5 Rigger Assistant v$version"
if (-not $readme.Contains($manifest.manifest)) { throw 'Missing installation URL in README.md.' }
if (-not $main.Contains("/$template")) { throw "Missing reference to $template." }

# Resolve paths relative to this script, independent of the caller's directory.
$output = Join-Path $root "tmp/release/$version"
$zipPath = Join-Path $output "$id.zip"
$manifestPath = Join-Path $output 'module.json'
$hashes = @{}
foreach ($name in $files) {
    $path = Join-Path $root $name
    if ((Get-Item -LiteralPath $path).Length -eq 0) { throw "Empty file: $name." }
    $hashes[$name] = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
}

if (-not $VerifyOnly) {
    [void][System.IO.Directory]::CreateDirectory($output)
    # Explicit entry names keep forward slashes on Windows. Fixed order and
    # timestamps give repeatable bytes for the same input files and runtime.
    $buffer = [System.IO.MemoryStream]::new()
    try {
        $zip = [System.IO.Compression.ZipArchive]::new($buffer, 'Create', $true)
        try {
            foreach ($name in $files) {
                $entry = $zip.CreateEntry($name, 'Optimal')
                $entry.LastWriteTime = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
                $stream = $entry.Open()
                try {
                    $bytes = [System.IO.File]::ReadAllBytes((Join-Path $root $name))
                    $stream.Write($bytes, 0, $bytes.Length)
                } finally { $stream.Dispose() }
            }
        } finally { $zip.Dispose() }
        [System.IO.File]::WriteAllBytes($zipPath, $buffer.ToArray())
    } finally { $buffer.Dispose() }
    [System.IO.File]::Copy($sourceManifest, $manifestPath, $true)
}

# Compare the standalone manifest and each reopened ZIP entry with the source.
$manifestHash = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash
Assert-ReleaseValue 'standalone manifest SHA-256' $manifestHash $hashes['module.json']
$archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
    Assert-ReleaseValue 'archive entry count' $archive.Entries.Count $files.Count
    for ($i = 0; $i -lt $files.Count; $i++) {
        $entry = $archive.Entries[$i]
        $name = $files[$i]
        Assert-ReleaseValue "entry $i" $entry.FullName $name
        $stream = $entry.Open()
        try {
            $hash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
            Assert-ReleaseValue "$name SHA-256" $hash $hashes[$name]
        } finally { $stream.Dispose() }
    }
} finally { $archive.Dispose() }

Write-Host "Verified $id v$version ($($files.Count) entries) in $output"
Get-FileHash -LiteralPath $manifestPath, $zipPath -Algorithm SHA256
