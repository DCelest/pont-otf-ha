# PROGRESS.md

Une page. L'historique des lots, mot pour mot, est dans `docs/PROGRESS-ARCHIVE.md` : à ouvrir seulement pour retrouver un détail.

## Où on en est (22/12/2026, version 0.10.0)
- **Lots 27a (vérifications sur place) : à faire par le maraîcher.** 27b, 27c, **27c-bis** (eau coulée après minuit comptée, départs réels lus dans Solem par l'historique HA, nuit ajoutée si la chaîne ne tient plus) et **27d** (envoi complet par HA) : faits, relus.
- 27d n'a **jamais tourné dans un vrai Home Assistant** : simulé (Jinja, services remplacés), aucun envoi réel fait.
- **Lot 28 fait** (0.9.0, sans relecture) : 1 (alertes et recalculs), 2 (micro-aspersion selon les semis directs d'OTF, secours à la main) et 3 (`docs/PROPOSITION-8.md`, réglages depuis HA, sans code, à valider).
- **Lot 29 fait** (0.10.0, relu) : réglages depuis HA (`docs/PROPOSITION-8.md`, réponses par défaut du § 8, le maraîcher peut encore répondre autrement) : 8a socle, 8b heures et interdictions, 8c écarts, durées, ordre, surfaces, 8d « Valider » refuse un plan d'avant une nouvelle interdiction. Rien n'a tourné dans un vrai Home Assistant.
- Commits non poussés : le maraîcher pousse lui-même.

## Prochaine action exacte
Aucun code. Le maraîcher vérifie que HA est en 2026.5 ou plus, met en service la 0.10.0 (image, puis `config/zones.yaml` si la 0.9.0 n'a jamais été posée, puis package : `docs/ha/PLAN-SEMAINE.md`), fait « L'essayer (à blanc) » des réglages, une semaine **à blanc**, puis « Premier envoi réel d'un programme complet ». Ses retours font le lot suivant.

## À confirmer sur place (27a)
- Intégration Solem 0.12.0 ou plus ; `sensor.<programmateur>_programmation` existe pour chacun, avec `programs`, `occurrences` et `pending_push`.
- Noms des programmes identiques dans l'appli Solem et `config/solem.yaml` ; aucun autre programme actif ; budget eau et pause entre stations.

## Points ouverts
- Recalcul pendant un arrosage : dit en tête des alertes (lot 28). Pas vu entre deux stations (vannes toutes fermées une minute), ni si l'historique HA n'est pas lu.
- Contrôles d'avant l'envoi faits une seule fois : la marge de 15 min peut être entamée si plusieurs appels traînent.
- Programmateur en Bluetooth seul : peut rester « en attente », donc toujours retenu ; dit en première ligne de la notification (lot 28).
- Semis directs : 21 jours, plein champ seulement, une planche suffit pour toute la station : à confirmer. Un système qui change en milieu de semaine : celui du premier jour est gardé, dit en alerte.
- Réglages HA : l'alerte « Solem arrose encore dans la plage interdite » ne sait pas si le programmateur est coupé, et n'est pas dite si le plan est en erreur. Plage interdite pas proposée avec `choix_jours: declare`.
- Entité de réglage retirée pendant une coupure du broker : elle peut rester affichée dans HA, sans effet ; à retirer à la main.
- `config/sol.yaml` n'a pas de copie dans `prive/`.
- La simulation du package n'est pas dans le dépôt.
