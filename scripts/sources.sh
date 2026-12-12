#!/usr/bin/env bash
# Récupère les trois dépôts de lechampdelaurore-boop et Jardins Pentus, figés sur le commit relu le 9/12/2026.
# Licence PolyForm Shield 1.0.0 : usage libre dans la ferme, pas de revente. vendor/ n'est pas commité.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p vendor
clone() { # nom url commit
  if [ ! -d "vendor/$1" ]; then git clone -q "$2" "vendor/$1"; fi
  git -C "vendor/$1" fetch -q origin && git -C "vendor/$1" checkout -q "$3"
  echo "vendor/$1 -> $(git -C "vendor/$1" rev-parse --short HEAD)"
}
clone module-otf  https://github.com/lechampdelaurore-boop/module-irrigation-otf-public 3982748e3e7e8bf49321109040d91d2cdab23dbb
clone moteur      https://github.com/lechampdelaurore-boop/moteur-hydrique-commun-public fd716e9f320aaf2e418706da4ac5ad00a025e0ff
clone appli-ferme https://github.com/lechampdelaurore-boop/appli-irrigation-ferme 1b0a460803195d274b380239324b7058fac9aeb8
