# PROGRESS.md

Une page. L'historique des lots, mot pour mot, est dans `docs/PROGRESS-ARCHIVE.md` : à ouvrir seulement pour retrouver un détail.

## Où on en est (22/12/2026, version 0.16.0)
- **Lot 32 fait** (22/12, sans relecture, pas de nouvelle version : le code du pont ne change pas) : « Plan proposé » en trois colonnes dans le modèle du tableau de bord, repris de la version posée dans HA ; la carte du plan des jardins, hors du dépôt, lit maintenant les capteurs du pont (cumuls sur la période du plan) au lieu de Smart Irrigation. Carte vue dans Edge avec des données inventées ; **jamais dans un vrai Home Assistant**. Aucun modèle générique de cette carte dans le dépôt.
- **0.16.0 faite** (relue : 1 bloquant et 5 autres points corrigés, **corrections non relues**) : réserve du sol par vanne, trois façons, dans l'écran « Sol » (`src/sol/reserve.ts`, `src/page/champs-sol.ts`) ; Kc retenu, culture au Kc le plus haut, part reçue et alerte (`src/plan/kc-max.ts`) ; tableau de bord en trois onglets (`docs/ha/carte_irrigation.exemple.yaml`). Les textes du tableau ont été essayés avec Jinja et des données inventées ; **rien n'a tourné dans un vrai Home Assistant**. Le package ne change pas depuis la 0.15.0.
- **Session 9d faite** (0.15.0, relue : 2 bloquants corrigés, **corrections non relues**) : vannes, jardins, planches à part et vergers dans la page (`src/page/champs-vannes.ts`) ; « où va l'eau » relu en toutes lettres, ancien plan refusé, retour au mode à blanc (`src/zones/destination.ts`, package HA **changé**, copie dans `prive/ha/`). Vue sur le PC avec une ferme inventée ; **jamais dans un vrai Home Assistant**. **9e pas commencée.**
- **Session 9c faite** (0.14.0, relue : aucun bloquant, 4 « à corriger » traités, **corrections non relues**) : modifier dans la page la semaine, les types et débits, le sol, la saison ; effet montré avant d'enregistrer ; `personnes_autorisees` (vide : personne) ; culture au Kc le plus haut par jardin (`src/page/champs.ts`, `apercu.ts`, `modifier.ts`, `formulaires.ts`). Conditions de Domotique remplies (`docs/ha/PAGE-REGLAGES.md`, « Pour la relecture de Domotique »). Vue sur le PC avec une ferme inventée ; **jamais dans un vrai Home Assistant**.
- **Session 9b codée** (0.13.0, relue) : page en lecture seule (`src/page/`), `npm run page` sur le PC, application HA d'essai qui ne sert que la page (`npm run application-ha`, `docs/ha/PAGE-REGLAGES.md`). Le pont et le conteneur du NAS ne changent pas. Relecture sécurité : 3 bloquants et 4 « à corriger » traités, **corrections non relues**. Image construite et démarrée dans Docker sur le PC (80 Mo, sans droits). **Reste l'essai réel** dans HA, sur téléphone et à distance.
- **Session 9a faite** (0.12.0, relue ; 2 bloquants et 3 « à corriger » traités, **corrections non relues**) : les réglages peuvent vivre dans `donnees/config/`, avec versions, annulation, export, import (`src/reglages/depot.ts`, `migration.ts`, `commande.ts` ; `docs/MISE-EN-SERVICE.md` § P). **Sans `npm run reglages -- migrer`, rien ne change.** Rien n'a tourné sur le NAS ni dans un vrai Home Assistant.
- **Lots 27a (vérifications sur place) : à faire par le maraîcher.** 27b, 27c, **27c-bis** (eau coulée après minuit comptée, départs réels lus dans Solem par l'historique HA, nuit ajoutée si la chaîne ne tient plus) et **27d** (envoi complet par HA) : faits, relus.
- 27d n'a **jamais tourné dans un vrai Home Assistant** : simulé (Jinja, services remplacés), aucun envoi réel fait.
- **Lot 28 fait** (0.9.0, sans relecture) : 1 (alertes et recalculs), 2 (micro-aspersion selon les semis directs d'OTF, secours à la main) et 3 (`docs/PROPOSITION-8.md`, réglages depuis HA, sans code, à valider).
- **Lot 29 fait** (0.10.0, relu) : réglages depuis HA (`docs/PROPOSITION-8.md`, réponses par défaut du § 8, le maraîcher peut encore répondre autrement) : 8a socle, 8b heures et interdictions, 8c écarts, durées, ordre, surfaces, 8d « Valider » refuse un plan d'avant une nouvelle interdiction. Rien n'a tourné dans un vrai Home Assistant.
- **Étape 5b** (22/12, pas de nouvelle version du pont) : la carte du plan des jardins existe déjà, hors du dépôt. Ajouté : un tableau de bord natif du plan de la semaine (`docs/ha/carte_irrigation.exemple.yaml`, pose dans `docs/ha/CARTE-IRRIGATION.md`), à valider avec `docs/PROPOSITION-CARTE.md`. Textes essayés avec Jinja hors de Home Assistant ; **jamais ouvert dans un vrai Home Assistant**. Pas relu.
- **Lot 29, suite, fait** (0.11.0, sans relecture : l'envoi n'est pas touché) : levée 14 jours, type d'arrosage par programme, station mixte selon les débits (`src/kc/melange.ts`), option engrais verts éteinte. Tableau de bord mis à jour, package inchangé. Rien n'a tourné dans un vrai Home Assistant.
- **Lot 30** (22/12, sans code, pas de nouvelle version) : `docs/PROPOSITION-9.md`, tout régler sans toucher un fichier. Recommandation : une page « Réglages » du pont affichée dans HA (le pont devient une application HA), un assistant au départ, les entités gardées pour la semaine. **Validée le 22/12**, avec les réponses par défaut.
- Commits non poussés : le maraîcher pousse lui-même.

## Prochaine action exacte
**Essai de 9b par le maraîcher** (`docs/ha/PAGE-REGLAGES.md`). Réussi : déménagement du pont dans l'application (jetons, service MQTT, détection de deux ponts), puis 9e. Raté : porte B de PROPOSITION-9. Avant l'essai : le maraîcher publie `dist/application-ha/` dans un dépôt à part (étiquette `v0.16.0`), Domotique le relit et l'installe.
**9e** (programmes, stations, ordre, nuit), seulement si on la demande : PROPOSITION-9 § 4.3. Le plan périmé et le retour à blanc sont déjà faits (9d) et couvrent les stations. Une vanne de plus reste sans durée tant que 9e n'existe pas (ou station ajoutée dans `solem.yaml`).
**Sur place** : le maraîcher vérifie que HA est en 2026.5 ou plus, met en service la dernière version (image d'abord, sinon le package de la 0.15.0 reste à blanc ; puis `config/zones.yaml`, puis package : `docs/ha/PLAN-SEMAINE.md`), fait « L'essayer (à blanc) » des réglages, une semaine **à blanc**, puis « Premier envoi réel d'un programme complet ». Ses retours font le lot suivant. La migration de 9a attend la fin de cette semaine à blanc.
Après la mise en service de la 0.16.0 : remplacer le tableau de bord « Irrigation » et la carte du plan des jardins (détail dans `prive/PROGRESS.md`), et répondre aux 4 questions de `docs/PROPOSITION-CARTE.md`.

## À confirmer sur place (27a)
- Intégration Solem 0.12.0 ou plus ; `sensor.<programmateur>_programmation` existe pour chacun, avec `programs`, `occurrences` et `pending_push`.
- Noms des programmes identiques dans l'appli Solem et `config/solem.yaml` ; aucun autre programme actif ; budget eau et pause entre stations.

## Points ouverts
- 0.16.0 : valeurs prudentes 44 et 88 mm **à confirmer** ; coefficients de Saxton et Rawls relus dans deux codes, pas dans l'article (ses limites de validité non plus) ; un `zones.yaml` avec un bloc `sol` est refusé par un pont plus ancien.
- 0.16.0 : changer les jardins d'une vanne garde sa réserve du sol ; la page le dit, elle ne la change pas.
- 9d (relecture) : enregistrer un changement qui ajoute une vanne et en modifie une autre perd des commentaires du fichier (pas les valeurs) ; le seul jardin d'une vanne ne peut pas partir vers une autre (refusé, il faut d'abord lui en donner un autre).
- 9d : la liste des vannes n'est pas lue dans HA (le nom se tape) ; débit mesuré d'une planche et levée avec dates : dans le fichier seulement ; changer le nom d'une vanne laisse son ancien capteur dans HA et fait repartir son suivi du sol.
- 9c : le pont voit en 5 s un enregistrement de la page (9d), s'ils ont le même dossier `donnees/`. La page et un pont lancé à part ne se verrouillent pas l'un l'autre.
- 9c : pas d'annulation dans la page ; bloc `semis_direct` pas créable depuis la page.
- 9a : `npm run ha:retirer` (dev) lit encore `config/zones*.yaml` à la main ; il s'appuie d'abord sur la liste retenue dans `donnees/`.
- 9a : après la migration, le tableau de bord affiche encore « Revenir au fichier » (à renommer avec 9h) ; `npm run reglages` et le pont ne se verrouillent pas l'un l'autre : ne pas régler dans HA pendant la commande.
- Recalcul pendant un arrosage : dit en tête des alertes (lot 28). Pas vu entre deux stations (vannes toutes fermées une minute), ni si l'historique HA n'est pas lu.
- Contrôles d'avant l'envoi faits une seule fois : la marge de 15 min peut être entamée si plusieurs appels traînent.
- Programmateur en Bluetooth seul : peut rester « en attente », donc toujours retenu ; dit en première ligne de la notification (lot 28).
- Station en partie en levée : excès permis de 20 % et « la micro-aspersion n'arrose que les planches semées » : **confirmés le 22/12**. Les planches hors levée reçoivent moins, leur manque est sous-estimé dans le bilan. Intensités acceptées par le maraîcher le 22/12, sans mesure annoncée : une mesure sur place reste utile, toutes les durées en dépendent.
- `npm run kc` lit les fichiers, sans les réglages faits dans HA. Un système qui change en milieu de semaine : celui du premier jour est gardé, dit en alerte.
- Réglages HA : l'alerte « Solem arrose encore dans la plage interdite » ne sait pas si le programmateur est coupé, et n'est pas dite si le plan est en erreur. Plage interdite pas proposée avec `choix_jours: declare`.
- Entité de réglage retirée pendant une coupure du broker : elle peut rester affichée dans HA, sans effet ; à retirer à la main.
- `config/sol.yaml` n'a pas de copie dans `prive/`.
- Tableau de bord : la liste des réglages est écrite à la main ; un programme ou un verger ajouté dans la config demande une ligne de plus (le test `ha-carte` le dit).
- Lot 32 : avant d'arrêter Smart Irrigation, chercher ce qui lit encore ses capteurs dans HA (cartes, automatisations).
- La simulation du package et celle du tableau de bord ne sont pas dans le dépôt.
