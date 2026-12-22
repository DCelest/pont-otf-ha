# Changements de l'application « Pont OTF »

Une section par version, la même que `version` dans `config.yaml` et que l'étiquette git `vX.Y.Z`.

## 0.21.0
- Rien ne change dans l'application. Nouveau : la même page pour une ferme sans Home Assistant OS (`docs/INSTALLATION.md`).

## 0.20.0
- Écran « Home Assistant » : heures du calcul et de la proposition, téléphone à prévenir, package et tableau de bord à télécharger. L'application ne les pose pas elle-même.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.19.0.

## 0.19.0
- Assistant de départ : une ferme sans aucun réglage est guidée en dix étapes, avec des explications. Avec `reglages: exemple`, il sert à s'entraîner : rien n'est mis en service.
- Seuls les réglages et le brouillon des réponses dans `/data` changent. Droits demandés : les mêmes qu'en 0.18.0.

## 0.18.0
- « Cultures » se modifie : culture de référence de chaque espèce, engrais verts, méthodes notées dans OTF, avec des explications.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.17.0.

## 0.17.0
- « Programmes et ordre » se modifie : programmes, stations, ordre du jour et de la nuit, durées, avec des explications.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.16.0.

## 0.16.0
- Écran « Sol » : la réserve d'eau de chaque vanne se décrit au toucher, avec une analyse, ou en mm, avec des explications.
- « Cette semaine » : seuil de l'alerte pour la culture la plus gourmande.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.15.0.

## 0.15.0
- La page peut modifier les vannes, leurs jardins, les planches à part et les vergers ; ajouter une vanne, ou en retirer une qui n'est dans aucun programme.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.14.0.

## 0.14.0
- La page peut modifier la semaine, les types d'arrosage et débits, le sol et la saison, après un écran qui montre l'effet.
- Nouvelle option `personnes_autorisees` : noms d'utilisateur Home Assistant qui peuvent modifier. Vide : personne.
- Seule la copie des réglages dans `/data` change. Droits demandés : les mêmes qu'en 0.13.0.

## 0.13.0
- Première application d'essai : la page « Réglages » en lecture seule.
- Droits : aucun port, aucun jeton, ni l'API de Home Assistant, ni celle du Supervisor. Menu réservé aux administrateurs.
- Données dans `/data`, comprises dans la sauvegarde de Home Assistant (application arrêtée pendant la copie).
