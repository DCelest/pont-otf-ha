# PROGRESS.md

Une page. L'historique des lots, mot pour mot, est dans `docs/PROGRESS-ARCHIVE.md` : à ouvrir seulement pour retrouver un détail.

## Où on en est (22/12/2026, version 0.11.0)
- **Lots 27a (vérifications sur place) : à faire par le maraîcher.** 27b, 27c, **27c-bis** (eau coulée après minuit comptée, départs réels lus dans Solem par l'historique HA, nuit ajoutée si la chaîne ne tient plus) et **27d** (envoi complet par HA) : faits, relus.
- 27d n'a **jamais tourné dans un vrai Home Assistant** : simulé (Jinja, services remplacés), aucun envoi réel fait.
- **Lot 28 fait** (0.9.0, sans relecture) : 1 (alertes et recalculs), 2 (micro-aspersion selon les semis directs d'OTF, secours à la main) et 3 (`docs/PROPOSITION-8.md`, réglages depuis HA, sans code, à valider).
- **Lot 29 fait** (0.10.0, relu) : réglages depuis HA (`docs/PROPOSITION-8.md`, réponses par défaut du § 8, le maraîcher peut encore répondre autrement) : 8a socle, 8b heures et interdictions, 8c écarts, durées, ordre, surfaces, 8d « Valider » refuse un plan d'avant une nouvelle interdiction. Rien n'a tourné dans un vrai Home Assistant.
- **Étape 5b** (22/12, pas de nouvelle version du pont) : la carte du plan des jardins existe déjà, hors du dépôt. Ajouté : un tableau de bord natif du plan de la semaine (`docs/ha/carte_irrigation.exemple.yaml`, pose dans `docs/ha/CARTE-IRRIGATION.md`), à valider avec `docs/PROPOSITION-CARTE.md`. Textes essayés avec Jinja hors de Home Assistant ; **jamais ouvert dans un vrai Home Assistant**. Pas relu.
- **Lot 29, suite, fait** (0.11.0, sans relecture : l'envoi n'est pas touché) : levée 14 jours, type d'arrosage par programme, station mixte selon les débits (`src/kc/melange.ts`), option engrais verts éteinte. Tableau de bord mis à jour, package inchangé. Rien n'a tourné dans un vrai Home Assistant.
- **Lot 30** (22/12, sans code, pas de nouvelle version) : `docs/PROPOSITION-9.md`, tout régler sans toucher un fichier. Recommandation : une page « Réglages » du pont affichée dans HA (le pont devient une application HA), un assistant au départ, les entités gardées pour la semaine. **À valider par le maraîcher** (§ 9, 10 questions avec réponses par défaut).
- Commits non poussés : le maraîcher pousse lui-même.

## Prochaine action exacte
Aucun code. Le maraîcher vérifie que HA est en 2026.5 ou plus, met en service la 0.11.0 (image, puis `config/zones.yaml`, puis package : `docs/ha/PLAN-SEMAINE.md`), fait « L'essayer (à blanc) » des réglages, une semaine **à blanc**, puis « Premier envoi réel d'un programme complet ». Ses retours font le lot suivant. Il répond aussi aux 10 questions de `docs/PROPOSITION-9.md` ; ensuite seulement, session 9a (socle), après la semaine à blanc.
Après la pose du package : poser le tableau de bord « Irrigation » (`docs/ha/CARTE-IRRIGATION.md`) et répondre aux 4 questions de `docs/PROPOSITION-CARTE.md`.

## À confirmer sur place (27a)
- Intégration Solem 0.12.0 ou plus ; `sensor.<programmateur>_programmation` existe pour chacun, avec `programs`, `occurrences` et `pending_push`.
- Noms des programmes identiques dans l'appli Solem et `config/solem.yaml` ; aucun autre programme actif ; budget eau et pause entre stations.

## Points ouverts
- Recalcul pendant un arrosage : dit en tête des alertes (lot 28). Pas vu entre deux stations (vannes toutes fermées une minute), ni si l'historique HA n'est pas lu.
- Contrôles d'avant l'envoi faits une seule fois : la marge de 15 min peut être entamée si plusieurs appels traînent.
- Programmateur en Bluetooth seul : peut rester « en attente », donc toujours retenu ; dit en première ligne de la notification (lot 28).
- Station en partie en levée : excès permis de 20 % et « la micro-aspersion n'arrose que les planches semées » : **confirmés le 22/12**. Les planches hors levée reçoivent moins, leur manque est sous-estimé dans le bilan. Intensités acceptées par le maraîcher le 22/12, sans mesure annoncée : une mesure sur place reste utile, toutes les durées en dépendent.
- `npm run kc` lit les fichiers, sans les réglages faits dans HA. Un système qui change en milieu de semaine : celui du premier jour est gardé, dit en alerte.
- Réglages HA : l'alerte « Solem arrose encore dans la plage interdite » ne sait pas si le programmateur est coupé, et n'est pas dite si le plan est en erreur. Plage interdite pas proposée avec `choix_jours: declare`.
- Entité de réglage retirée pendant une coupure du broker : elle peut rester affichée dans HA, sans effet ; à retirer à la main.
- `config/sol.yaml` n'a pas de copie dans `prive/`.
- Tableau de bord : la liste des réglages est écrite à la main ; un programme ou un verger ajouté dans la config demande une ligne de plus (le test `ha-carte` le dit).
- La simulation du package et celle du tableau de bord ne sont pas dans le dépôt.
