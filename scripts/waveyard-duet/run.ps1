# Local acceptance. No shared library or app instance required.
param([switch]$Compose)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "../..")).Path
$demo = Join-Path $repo "generated-artifacts/waveyard-duet"
$oldPythonPath = $env:PYTHONPATH
Push-Location $repo
try {
    New-Item -ItemType Directory -Force -Path $demo | Out-Null
    foreach ($name in "expected.json","controls.json") {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $demo
    }
    $packages = Join-Path $demo "packages"
    if (Test-Path $packages) { $env:PYTHONPATH = $packages }
    if ($Compose) {
        foreach ($name in "singers.py","compose.py","score.json","words.ps1") {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $demo
        }
        & (Join-Path $demo "words.ps1")
        foreach ($script in "singers.py","compose.py") {
            python (Join-Path $demo $script)
            if ($LASTEXITCODE -ne 0) { throw "Composition failed at $script" }
        }
    }
    node scripts/node_modules/tsx/dist/cli.mjs --test lib/arena/src/lib/waveyard/library/duet.acceptance.mjs
    if ($LASTEXITCODE -ne 0) { throw "Live duet failed. See the run directory printed above." }
} finally {
    $env:PYTHONPATH = $oldPythonPath
    Pop-Location
}
