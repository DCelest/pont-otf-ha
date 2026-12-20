# Construit l'image du pont sur le PC et écrit le paquet de mise en service dans D:\pont-otf-ha.
# Lancer : powershell -ExecutionPolicy Bypass -File scripts\publier-nas.ps1
# Ne lit et n'écrit jamais .env. N'écrase jamais un fichier de config\ déjà posé. Ne supprime rien.
param(
  [string]$Destination = 'D:\pont-otf-ha',
  # Seulement pour essayer le script vers un dossier du PC.
  [switch]$SansVerifierPartage
)
$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$sansBom = New-Object System.Text.UTF8Encoding($false)

function Test-Sortie([string]$quoi) {
  if ($LASTEXITCODE -ne 0) { throw "Echec : $quoi (code $LASTEXITCODE)." }
}
function Get-Empreinte([string]$fichier) {
  (Get-FileHash -LiteralPath $fichier -Algorithm SHA256).Hash.ToLower()
}
# Copie puis relit : une écriture sur le partage peut se perdre sans message.
function Copy-Verifie([string]$source, [string]$cible) {
  Copy-Item -LiteralPath $source -Destination $cible -Force
  if ((Get-Empreinte $cible) -ne (Get-Empreinte $source)) { throw "Fichier mal écrit : $cible" }
  Write-Host "  écrit et relu : $cible"
}
function Write-Verifie([string]$texte, [string]$cible) {
  [IO.File]::WriteAllText($cible, $texte, $sansBom)
  if ([IO.File]::ReadAllText($cible, $sansBom) -cne $texte) { throw "Fichier mal écrit : $cible" }
  Write-Host "  écrit et relu : $cible"
}

# 1. Le bon endroit.
if ((Split-Path -Leaf $Destination) -ne 'pont-otf-ha') { throw "La destination doit être un dossier nommé pont-otf-ha." }
if (-not $SansVerifierPartage) {
  $lecteur = Split-Path -Qualifier $Destination
  $disque = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$lecteur'"
  if (-not $disque -or $disque.DriveType -ne 4 -or $disque.ProviderName -notmatch '\\docker$') {
    throw "$lecteur n'est pas le partage « Docker » du NAS : rien n'est écrit."
  }
}

# 2. La version : celle de package.json et le commit. Rien de non commité.
$etat = git -C $racine status --porcelain
Test-Sortie 'git status'
if ($etat) { throw 'Des fichiers ne sont pas commités : la version ne voudrait rien dire.' }
$commit = git -C $racine rev-parse --short HEAD
Test-Sortie 'git rev-parse'
$numero = (Get-Content -LiteralPath (Join-Path $racine 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$version = "$numero-$commit"
$image = "pont-otf-ha:$version"

# 3. Construction et contrôle du contenu de l'image.
Write-Host "Construction de $image ..."
docker build --platform linux/amd64 --provenance=false --sbom=false -t $image $racine
Test-Sortie 'docker build (Docker Desktop est-il lancé ?)'
# Des apostrophes seulement : PowerShell 5.1 abîme les guillemets passés à un programme.
$controle = 'find /app \( -name ''.env*'' -o -name prive -o -name journaux -o -name .git -o \( -path ''/app/config/*.yaml'' ! -name ''*.exemple.yaml'' \) -o -path ''/app/donnees/*'' -o -path /app/node_modules/vitest -o -path /app/node_modules/typescript \)'
$interdits = docker run --rm --network none --entrypoint sh $image -c $controle
Test-Sortie 'contrôle du contenu de l''image'
if ($interdits) { throw "L'image contient des fichiers interdits : $($interdits -join ', ')" }
Write-Host 'Contenu de l''image contrôlé : aucun fichier interdit.'

# 4. Le paquet.
foreach ($d in @($Destination, "$Destination\image", "$Destination\config", "$Destination\donnees")) {
  if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null }
}
$precedente = $null
$fichierVersion = Join-Path $Destination 'VERSION.txt'
if (Test-Path -LiteralPath $fichierVersion) {
  $lignes = [IO.File]::ReadAllLines($fichierVersion, $sansBom)
  $ancienne = ($lignes | Where-Object { $_ -like 'version : *' }) -replace '^version : ', ''
  $avant = ($lignes | Where-Object { $_ -like 'precedente : *' }) -replace '^precedente : ', ''
  $precedente = if ($ancienne -ne $version) { $ancienne } else { $avant }
}

$nomImage = "pont-otf-ha-$version.tar"
$temp = Join-Path ([IO.Path]::GetTempPath()) $nomImage
docker save -o $temp $image
Test-Sortie 'docker save'
Copy-Verifie $temp "$Destination\image\$nomImage"
$empreinteImage = Get-Empreinte "$Destination\image\$nomImage"
Remove-Item -LiteralPath $temp

$compose = [IO.File]::ReadAllText((Join-Path $racine 'compose.yaml'), $sansBom)
if (-not $compose.Contains('image: pont-otf-ha:local')) { throw 'compose.yaml : « image: pont-otf-ha:local » introuvable.' }
$compose = $compose.Replace('image: pont-otf-ha:local', "image: $image")
$cibleCompose = Join-Path $Destination 'compose.yaml'
$composeModifie = $false
if (Test-Path -LiteralPath $cibleCompose) {
  $ancien = [IO.File]::ReadAllText($cibleCompose, $sansBom)
  # « Précédent » = une autre version : republier la même ne doit pas effacer le retour arrière.
  if ($ancien -notmatch ('image: ' + [regex]::Escape($image) + '\r?\n')) { Copy-Verifie $cibleCompose "$Destination\compose.precedent.yaml" }
  elseif ($ancien -cne $compose) {
    Copy-Verifie $cibleCompose "$Destination\compose.retouche.yaml"
    $composeModifie = $true
  }
}
Write-Verifie $compose $cibleCompose
Copy-Verifie (Join-Path $racine 'deploiement\env.nas.exemple') "$Destination\.env.exemple"
Copy-Verifie (Join-Path $racine 'docs\MISE-EN-SERVICE.md') "$Destination\MISE-EN-SERVICE.md"
Copy-Verifie (Join-Path $racine 'docs\NOTES-DE-VERSION.md') "$Destination\NOTES-DE-VERSION.md"
$texteVersion = "version : $version`nprecedente : $precedente`ndate : $(Get-Date -Format 'yyyy-MM-dd HH:mm')`nimage : image/$nomImage`nsha256 : $empreinteImage`n"
Write-Verifie $texteVersion $fichierVersion

# 5. La config de la ferme : posée seulement si absente, jamais écrasée.
$aSignaler = @()
if ($composeModifie) { $aSignaler += 'compose.yaml avait été retouché sur le NAS (même version) : ses retouches sont remplacées (copie : compose.retouche.yaml).' }
foreach ($nom in @('zones.yaml', 'especes.yaml', 'solem.yaml', 'sol.yaml', 'methodes.yaml', 'methodes.exemple.yaml')) {
  $source = Join-Path $racine "config\$nom"
  $cible = Join-Path $Destination "config\$nom"
  if (-not (Test-Path -LiteralPath $source)) {
    if ($nom -in @('zones.yaml', 'especes.yaml') -and -not (Test-Path -LiteralPath $cible)) {
      $aSignaler += "config\$nom manque sur le PC et sur le NAS : le pont ne calculera rien sans lui."
    }
    if ($nom -eq 'solem.yaml' -and -not (Test-Path -LiteralPath $cible)) {
      $aSignaler += "config\$nom manque sur le PC et sur le NAS : pas de plan de la semaine (le Kc continue)."
    }
    if ($nom -eq 'sol.yaml' -and -not (Test-Path -LiteralPath $cible)) {
      $aSignaler += "config\$nom manque sur le PC et sur le NAS : pas de bilan du sol (le plan continue)."
    }
    continue
  }
  if (-not (Test-Path -LiteralPath $cible)) { Copy-Verifie $source $cible }
  elseif ((Get-Empreinte $source) -ne (Get-Empreinte $cible)) {
    $aSignaler += "config\$nom est différent sur le NAS : non écrasé. Comparer les deux et recopier à la main si besoin."
  }
}

# 6. Le manifeste des fichiers écrits (pas la config, modifiable sur place).
$manifeste = foreach ($f in @('compose.yaml', '.env.exemple', 'MISE-EN-SERVICE.md', 'NOTES-DE-VERSION.md', 'VERSION.txt', "image/$nomImage")) {
  "$(Get-Empreinte (Join-Path $Destination $f))  $f"
}
Write-Verifie (($manifeste -join "`n") + "`n") "$Destination\MANIFESTE.sha256"

Write-Host ''
Write-Host "Paquet écrit : version $version$(if ($precedente) { " (précédente : $precedente, gardée dans image\)" })."
foreach ($s in $aSignaler) { Write-Warning $s }
if (-not (Test-Path -LiteralPath (Join-Path $Destination '.env'))) {
  Write-Host 'Il reste à créer .env à la main (voir MISE-EN-SERVICE.md).'
}
