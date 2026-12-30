# Finch IDE family Windows upgrader
# Run in PowerShell:
#   irm https://raw.githubusercontent.com/finch-devsoft/finch-code/main/windows-dl/upgrade.ps1 | iex
# Specific product:
#   $env:FINCH_PRODUCT='finch-pyde'; irm .../windows-dl/upgrade.ps1 | iex
#   & ([scriptblock]::Create((irm .../windows-dl/upgrade.ps1))) -Product finch-pyde

[CmdletBinding()]
param(
  [string]$Product = $(if ($env:FINCH_PRODUCT) { $env:FINCH_PRODUCT } else { 'finch-code' })
)

$ErrorActionPreference = "Stop"
$Repo = "finch-devsoft/finch-code"

function Say($msg) { Write-Host "[finch] $msg" -ForegroundColor DarkYellow }
function Err($msg) { Write-Host "[finch] $msg" -ForegroundColor Red }

function Get-ProductInfo($slug) {
  switch ($slug) {
    'finch-code'        { return @{ Slug='finch-code'; ProductName='Finch Code' } }
    'finch-script'      { return @{ Slug='finch-script'; ProductName='Finch Script' } }
    'finch-pyde'        { return @{ Slug='finch-pyde'; ProductName='Finch Pyde' } }
    'finch-rustygo'     { return @{ Slug='finch-rustygo'; ProductName='Finch Rustygo' } }
    'finch-cmonster'    { return @{ Slug='finch-cmonster'; ProductName='Finch CMonster' } }
    'finch-cup-of-java' { return @{ Slug='finch-cup-of-java'; ProductName='Finch Cup of Java' } }
    'finch-database'    { return @{ Slug='finch-database'; ProductName='Finch Database' } }
    'finch-webby'       { return @{ Slug='finch-webby'; ProductName='Finch Webby' } }
    'finch-shell'       { return @{ Slug='finch-shell'; ProductName='Finch Shell' } }
    'finch-docker'      { return @{ Slug='finch-docker'; ProductName='Finch Docker Support IDE' } }
    'finch-php'         { return @{ Slug='finch-php'; ProductName='Finch PHP IDE' } }
    'finch-etcetera'    { return @{ Slug='finch-etcetera'; ProductName='Finch Etcetera' } }
    default { return $null }
  }
}

$P = Get-ProductInfo $Product
if (-not $P) {
  Err "Unknown product slug: $Product"
  exit 1
}

Say "Upgrading $($P.ProductName) ($($P.Slug))..."

# Download and run the installer script directly (robust, supports -Product param).
$installUrl = "https://raw.githubusercontent.com/$Repo/main/windows-dl/install.ps1"
try {
  $scriptText = Invoke-RestMethod -Uri $installUrl -Headers @{ "User-Agent" = "finch-upgrader" }
  & ([scriptblock]::Create($scriptText)) -Product $P.Slug
} catch {
  Err "Upgrade failed: $($_.Exception.Message)"
  Err "Manual install: $env:FINCH_PRODUCT='$($P.Slug)'; irm $installUrl | iex"
  exit 1
}
