# PROGRESS.md

Une page. L'historique des lots, mot pour mot, est dans `docs/PROGRESS-ARCHIVE.md` : à ouvrir seulement pour retrouver un détail.

## Où on en est (22/12/2026, version 0.8.0)
- **Lots 27a (vérifications sur place) : à faire par le maraîcher.** 27b, 27c, **27c-bis** (eau coulée après minuit comptée, départs réels lus dans Solem par l'historique HA, nuit ajoutée si la chaîne ne tient plus) et **27d** (envoi complet par HA) : faits, relus.
- 27d n'a **jamais tourné dans un vrai Home Assistant** : simulé (Jinja, services remplacés), aucun envoi réel fait.
- Commits non poussés : le maraîcher pousse lui-même.

## Prochaine action exacte
Aucun code. Le maraîcher met en service la 0.8.0, pose le package (`docs/ha/PLAN-SEMAINE.md`), une semaine **à blanc**, puis « Premier envoi réel d'un programme complet ». Ses retours font le lot suivant.

## À confirmer sur place (27a)
- Intégration Solem 0.12.0 ou plus ; `sensor.<programmateur>_programmation` existe pour chacun, avec `programs`, `occurrences` et `pending_push`.
- Noms des programmes identiques dans l'appli Solem et `config/solem.yaml` ; aucun autre programme actif ; budget eau et pause entre stations.

## Points ouverts
- Recalcul pendant un arrosage : seule l'eau déjà coulée est comptée ; pas d'alerte.
- Un second recalcul la même semaine peut encore ajouter une nuit, si le premier (écrasé) en avait déjà ajouté une.
- Contrôles d'avant l'envoi faits une seule fois : la marge de 15 min peut être entamée si plusieurs appels traînent.
- Programmateur en Bluetooth seul : peut rester « en attente », donc toujours retenu.
- La simulation du package n'est pas dans le dépôt.
