# Finch Code Windows installer
# Run in PowerShell:
#   irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/install.ps1 | iex
#
# Supports: Windows 10/11 (x64 and ARM64)

$ErrorActionPreference = "Stop"
$Repo = "finch-devsoft/finch-code"
$InstallDir = "$env:LOCALAPPDATA\FinchCode"
$BinDir = "$env:LOCALAPPDATA\FinchCode\bin"

function Say($msg) { Write-Host "[finch] $msg" -ForegroundColor DarkYellow }
function Err($msg) { Write-Host "[finch] $msg" -ForegroundColor Red }

$arch = if ($env:PROCESSOR_ARCHITECTURE -match "ARM64") { "arm64" } else { "x64" }
Say "Detecting latest Finch Code release for Windows ($arch)..."

try {
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "finch-installer" }
} catch {
  Err "Could not reach GitHub releases API. Download manually: https://github.com/$Repo/releases"
  exit 1
}

$asset = $release.assets | Where-Object { $_.name -match "win" -and $_.name -match $arch -and $_.name -match "\.exe$" } | Select-Object -First 1
if (-not $asset) {
  $asset = $release.assets | Where-Object { $_.name -match "win" -and $_.name -match $arch -and $_.name -match "\.zip$" } | Select-Object -First 1
}
if (-not $asset) {
  $asset = $release.assets | Where-Object { $_.name -match "win" -and $_.name -match "\.exe$" } | Select-Object -First 1
}
if (-not $asset) {
  Err "No Windows $arch release asset found. See: https://github.com/$Repo/releases"
  exit 1
}

$tmp = Join-Path $env:TEMP "finch-code-download"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$file = Join-Path $tmp $asset.name

Say "Downloading $($asset.name)..."
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $file -UseBasicParsing

if ($file -match "\.exe$") {
  Say "Running installer..."
  Start-Process -FilePath $file -Wait
  Say "Installer finished. Finch Code should now be installed."
} elseif ($file -match "\.zip$") {
  Say "Extracting to $InstallDir..."
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  Expand-Archive -Path $file -DestinationPath $InstallDir -Force
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  # find exe
  $exe = Get-ChildItem -Path $InstallDir -Recurse -Filter "Finch Code.exe" | Select-Object -First 1
  if ($exe) {
    $shim = Join-Path $BinDir "finch-code.cmd"
    Set-Content -Path $shim -Value "@echo off`r`n`"$($exe.FullName)`" %*"
    Say "Installed. Add $BinDir to your PATH to use 'finch-code' from terminal."
  }
  Say "Extracted to $InstallDir"
} else {
  Err "Downloaded file type not supported for auto-install: $($asset.name)"
  Err "Open the file manually: $file"
  exit 1
}

Say "Done. Docs: https://github.com/$Repo"
