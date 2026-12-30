# Finch IDE family Windows installer
# Run in PowerShell:
#   irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/install.ps1 | iex
# Or with a specific product:
#   $env:FINCH_PRODUCT='finch-pyde'; irm .../windows-dl/install.ps1 | iex
#   & ([scriptblock]::Create((irm .../windows-dl/install.ps1))) -Product finch-pyde

[CmdletBinding()]
param(
  [string]$Product = $(if ($env:FINCH_PRODUCT) { $env:FINCH_PRODUCT } else { 'finch-code' }),
  [switch]$Interactive
)

$ErrorActionPreference = "Stop"
$Repo = "finch-devsoft/finch-code"
$BinDir = "$env:LOCALAPPDATA\FinchCode\bin"

function Say($msg) { Write-Host "[finch] $msg" -ForegroundColor DarkYellow }
function Err($msg) { Write-Host "[finch] $msg" -ForegroundColor Red }

function Get-ProductInfo($slug) {
  switch ($slug) {
    'finch-code'        { return @{ Slug='finch-code'; ProductName='Finch Code'; ExeName='Finch Code.exe'; MinRamGb=1.5 } }
    'finch-script'      { return @{ Slug='finch-script'; ProductName='Finch Script'; ExeName='Finch Script.exe'; MinRamGb=1.0 } }
    'finch-pyde'        { return @{ Slug='finch-pyde'; ProductName='Finch Pyde'; ExeName='Finch Pyde.exe'; MinRamGb=1.0 } }
    'finch-rustygo'     { return @{ Slug='finch-rustygo'; ProductName='Finch Rustygo'; ExeName='Finch Rustygo.exe'; MinRamGb=1.0 } }
    'finch-cmonster'    { return @{ Slug='finch-cmonster'; ProductName='Finch CMonster'; ExeName='Finch CMonster.exe'; MinRamGb=1.0 } }
    'finch-cup-of-java' { return @{ Slug='finch-cup-of-java'; ProductName='Finch Cup of Java'; ExeName='Finch Cup of Java.exe'; MinRamGb=1.0 } }
    'finch-database'    { return @{ Slug='finch-database'; ProductName='Finch Database'; ExeName='Finch Database.exe'; MinRamGb=1.0 } }
    'finch-webby'       { return @{ Slug='finch-webby'; ProductName='Finch Webby'; ExeName='Finch Webby.exe'; MinRamGb=1.0 } }
    'finch-shell'       { return @{ Slug='finch-shell'; ProductName='Finch Shell'; ExeName='Finch Shell.exe'; MinRamGb=1.0 } }
    'finch-docker'      { return @{ Slug='finch-docker'; ProductName='Finch Docker Support IDE'; ExeName='Finch Docker Support IDE.exe'; MinRamGb=1.0 } }
    'finch-php'         { return @{ Slug='finch-php'; ProductName='Finch PHP IDE'; ExeName='Finch PHP IDE.exe'; MinRamGb=1.0 } }
    'finch-etcetera'    { return @{ Slug='finch-etcetera'; ProductName='Finch Etcetera'; ExeName='Finch Etcetera.exe'; MinRamGb=1.0 } }
    default { return $null }
  }
}

$P = Get-ProductInfo $Product
if (-not $P) {
  Err "Unknown product slug: $Product"
  Err "Known slugs: finch-code finch-script finch-pyde finch-rustygo finch-cmonster finch-cup-of-java finch-database finch-webby finch-shell finch-docker finch-php finch-etcetera"
  exit 1
}

# Requirements: Windows 10 (64-bit) version 1809+ / Windows 11, x64 or ARM64, PowerShell 5.1+, internet access.
$os = [System.Environment]::OSVersion.Version
$build = $os.Build
$isWin10Plus = ($os.Major -eq 10 -and $os.Minor -ge 0)
if (-not $isWin10Plus) {
  Err "Unsupported Windows version. Finch IDEs require Windows 10 (version 1809 / build 17763) or newer, or Windows 11."
  exit 1
}
if ($os.Major -eq 10 -and $build -lt 17763) {
  Err "Unsupported Windows build: $($os.Major).$($os.Minor).$build"
  Err "Your Windows version must be Windows 10 version 1809 (build 17763) or newer, or Windows 11."
  exit 1
}

$arch = if ($env:PROCESSOR_ARCHITECTURE -match "ARM64") { "arm64" } elseif ($env:PROCESSOR_ARCHITECTURE -match "64") { "x64" } else { "" }
if (-not $arch) {
  Err "Unsupported Windows architecture: $env:PROCESSOR_ARCHITECTURE"
  Err "Finch IDEs require 64-bit Windows (x64 or ARM64). 32-bit Windows is not supported."
  exit 1
}

# RAM warning (best effort)
try {
  $memGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 2)
  if ($memGb -lt 1.0) {
    Err "Low RAM detected: $memGb GB. $($P.ProductName) may not run reliably below 1.0 GB RAM."
  } elseif ($memGb -lt [double]$P.MinRamGb) {
    Err "Warning: $($P.ProductName) recommends >= $($P.MinRamGb) GB RAM (detected $memGb GB)."
  }
} catch { }

Say "Detected Windows $($os.Major).$($os.Minor) build $build ($arch)."
Say "Detecting latest $($P.ProductName) release for Windows ($arch)..."

try {
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "finch-installer" }
} catch {
  Err "Could not reach GitHub releases API. Download manually: https://github.com/$Repo/releases"
  exit 1
}

$version = ($release.tag_name -replace '^v','')
if (-not $version) { Err "Could not determine latest release version."; exit 1 }
Say "Latest release: $version"

# Prefer exact named asset: <slug>-<version>-win-<arch>.exe
$wantedExe = "$($P.Slug)-$version-win-$arch.exe"
$asset = $release.assets | Where-Object { $_.name -eq $wantedExe } | Select-Object -First 1
if (-not $asset) {
  $asset = $release.assets | Where-Object { $_.name -match "^$([regex]::Escape($P.Slug))-.*win.*$arch.*\.exe$" } | Select-Object -First 1
}
if (-not $asset) {
  $asset = $release.assets | Where-Object { $_.name -match "^$([regex]::Escape($P.Slug))-.*win.*\.exe$" } | Select-Object -First 1
}
# Backward-compat for old finch-code naming
if (-not $asset -and $P.Slug -eq 'finch-code') {
  $asset = $release.assets | Where-Object { $_.name -match "win" -and $_.name -match $arch -and $_.name -match "\.exe$" } | Select-Object -First 1
}
if (-not $asset) {
  Err "No Windows $arch installer found for $($P.Slug) ($version). See: https://github.com/$Repo/releases"
  exit 1
}

$tmp = Join-Path $env:TEMP "finch-download-$($P.Slug)"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$file = Join-Path $tmp $asset.name

Say "Downloading $($asset.name)..."
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $file -UseBasicParsing

if ($file -match "\.exe$") {
  if ($Interactive) {
    Say "Running installer (interactive)..."
    Start-Process -FilePath $file -Wait
  } else {
    Say "Running installer (silent)..."
    Start-Process -FilePath $file -ArgumentList "/S" -Wait
  }
  Say "Installer finished. $($P.ProductName) should now be installed."
} elseif ($file -match "\.zip$") {
  $InstallDir = "$env:LOCALAPPDATA\$($P.ProductName)"
  Say "Extracting to $InstallDir..."
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  Expand-Archive -Path $file -DestinationPath $InstallDir -Force
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $exe = Get-ChildItem -Path $InstallDir -Recurse -Filter $P.ExeName | Select-Object -First 1
  if ($exe) {
    $shim = Join-Path $BinDir "$($P.Slug).cmd"
    Set-Content -Path $shim -Value "@echo off`r`n`"$($exe.FullName)`" %*"
    Say "Installed. Add $BinDir to your PATH to use '$($P.Slug)' from terminal."
  }
  Say "Extracted to $InstallDir"
} else {
  Err "Downloaded file type not supported for auto-install: $($asset.name)"
  Err "Open the file manually: $file"
  exit 1
}

# Install CLI shim (best effort)
try {
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $cmdShim = Join-Path $BinDir "finch.cmd"
  $upShim = Join-Path $BinDir "finch-upgrade.cmd"
  $cmdContent = "@echo off`r`nsetlocal`r`nset SLUG=%FINCH_PRODUCT%`r`nif ""%SLUG%""=="""" set SLUG=finch-code`r`nif /I ""%~1""==""upgrade"" (powershell -ExecutionPolicy Bypass -Command ""`$env:FINCH_PRODUCT='%~2'; if (-not `$env:FINCH_PRODUCT) { `$env:FINCH_PRODUCT='%SLUG%' }; irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/upgrade.ps1 | iex"" & exit /b %ERRORLEVEL%)`r`nif /I ""%~1""==""version"" (echo finch 1.1.0 & exit /b 0)`r`necho Use Finch app. For upgrade run: finch upgrade <slug>`r`n"
  Set-Content -Path $cmdShim -Value $cmdContent
  $upContent = "@echo off`r`npowershell -ExecutionPolicy Bypass -Command ""`$p=if('%~1'){ '%~1' } elseif(`$env:FINCH_PRODUCT){ `$env:FINCH_PRODUCT } else { 'finch-code' }; `$env:FINCH_PRODUCT=`$p; irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/upgrade.ps1 | iex""`r`n"
  Set-Content -Path $upShim -Value $upContent
  Say "CLI shim installed to $BinDir (add to PATH for 'finch' command)."
} catch { }

Say "Done. Docs: https://github.com/$Repo"
