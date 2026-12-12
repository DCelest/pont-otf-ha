# Récupère les trois dépôts de lechampdelaurore-boop et Jardins Pentus, figés sur le commit relu le 9/12/2026.
# Licence PolyForm Shield 1.0.0 : usage libre dans la ferme, pas de revente. vendor\ n'est pas commité.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force -Path vendor | Out-Null
function Get-Depot($nom, $url, $commit) {
  $dossier = "vendor/$nom"
  if (-not (Test-Path $dossier)) { git clone -q $url $dossier }
  git -C $dossier fetch -q origin
  git -C $dossier checkout -q $commit
  Write-Output "$dossier -> $(git -C $dossier rev-parse --short HEAD)"
}
Get-Depot 'module-otf'  'https://github.com/lechampdelaurore-boop/module-irrigation-otf-public' '3982748e3e7e8bf49321109040d91d2cdab23dbb'
Get-Depot 'moteur'      'https://github.com/lechampdelaurore-boop/moteur-hydrique-commun-public' 'fd716e9f320aaf2e418706da4ac5ad00a025e0ff'
Get-Depot 'appli-ferme' 'https://github.com/lechampdelaurore-boop/appli-irrigation-ferme' '1b0a460803195d274b380239324b7058fac9aeb8'
