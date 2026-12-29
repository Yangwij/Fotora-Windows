$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
Push-Location $root
try {
    cargo build --release --locked --manifest-path src-tauri/Cargo.toml
    if ($LASTEXITCODE) { throw 'Failed to build Fotora' }
    $out = Join-Path $root 'dist/Fotora'
    if (Test-Path $out) { throw 'Move the previous dist/Fotora directory before packaging.' }
    New-Item -ItemType Directory -Path $out -Force | Out-Null
    foreach ($folder in 'assets','vendor','web') {
        Copy-Item -LiteralPath $folder -Destination $out -Recurse
    }
    Copy-Item src-tauri/target/release/fotora-native.exe "$out/Fotora.exe"
} finally {
    Pop-Location
}
