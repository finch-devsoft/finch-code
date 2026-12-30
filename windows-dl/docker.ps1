# Finch Docker Support — Windows Docker installer & helper setup
# Run in PowerShell:
#   irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/docker.ps1 | iex
[CmdletBinding()]
param([switch]$Verify, [switch]$Check)

$ErrorActionPreference = "Stop"
function Say($m) { Write-Host "[finch-docker] $m" -ForegroundColor DarkYellow }
function Err($m) { Write-Host "[finch-docker] $m" -ForegroundColor Red }

if ($Check) {
  if (Get-Command docker -ErrorAction SilentlyContinue) {
    docker --version
    docker info 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Say "Docker daemon is running." } else { Say "Docker installed, daemon not running." }
  } else { Err "Docker is not installed." }
  exit 0
}

$os = [System.Environment]::OSVersion.Version
if ($os.Major -lt 10 -or ($os.Major -eq 10 -and $os.Build -lt 17763)) {
  Err "Docker Desktop on Windows requires Windows 10 version 1809 (build 17763) or newer, or Windows 11."
  exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Say "Installing Docker Desktop via winget (admin approval may be requested)..."
    winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
  } else {
    Say "winget not found. Downloading Docker Desktop installer directly..."
    $tmp = Join-Path $env:TEMP "DockerDesktopInstaller.exe"
    Invoke-WebRequest -Uri "https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe" -OutFile $tmp -UseBasicParsing
    Start-Process -FilePath $tmp -ArgumentList "install","--quiet" -Wait
  }
  Say "Docker Desktop installed. Starting Docker Desktop..."
  $dd = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
  if (Test-Path $dd) { Start-Process -FilePath $dd }
} else {
  Say "Docker CLI already installed."
}

Say "Installing finch-docker.cmd helper..."
$binDir = "$env:LOCALAPPDATA\FinchCode\bin"
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
$cmdPath = Join-Path $binDir "finch-docker.cmd"
@'
@echo off
set SLUG=%2
if "%1"=="ps" (docker ps --filter "name=finch-ide-" & exit /b 0)
if "%1"=="stop" (docker rm -f finch-ide-%SLUG% & exit /b 0)
if "%1"=="run-project" (
  set IMG=ubuntu:24.04
  if "%SLUG%"=="finch-script" set IMG=node:22-slim
  if "%SLUG%"=="finch-pyde" set IMG=python:3.12-slim
  if "%SLUG%"=="finch-rustygo" set IMG=rust:slim
  if "%SLUG%"=="finch-php" set IMG=php:8.3-cli
  if "%SLUG%"=="finch-cup-of-java" set IMG=eclipse-temurin:21-jdk
  if "%SLUG%"=="finch-database" set IMG=postgres:16
  docker run -d --name finch-ide-%SLUG% -v "%cd%:/workspace" -w /workspace %IMG% powershell -c "Start-Sleep -Seconds 999999" 2>nul || docker run -d --name finch-ide-%SLUG% -v "%cd%:/workspace" -w /workspace %IMG% tail -f /dev/null
  echo Started finch-ide-%SLUG%. Run: finch-docker exec %SLUG% ^<cmd^>
  exit /b 0
)
if "%1"=="exec" (docker exec -it -w /workspace finch-ide-%SLUG% sh -lc "%~3" & exit /b 0)
if "%1"=="shell" (docker exec -it -w /workspace finch-ide-%SLUG% sh & exit /b 0)
echo finch-docker commands: run-project ^<slug^> [folder], exec ^<slug^> ^<cmd^>, shell ^<slug^>, ps, stop ^<slug^>
'@ | Set-Content -Path $cmdPath -Encoding ASCII

if ($Verify) { docker run --rm hello-world }
Say "Done. Open a new PowerShell/terminal to use 'finch-docker'."
