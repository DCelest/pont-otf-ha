# PLAN : pont-otf-ha

Une étape = une session Claude Code. Estimations en sessions. « Relecture » = lancer le sous-agent relecteur avant le commit final.

Les étapes 1 à 5 ne touchent pas à l'arrosage et peuvent avancer pendant que le maraîcher est loin de la ferme. Les étapes 6 et 7 attendent que le plan du dimanche (phase 2, dans HA) soit en service.

## Étape 0 : mise en place (½ session)
Voir le guide de démarrage (fichier privé). `git init`, `scripts/sources.ps1`, lecture de la bibliothèque d'expérience, squelette Node/TS, `vitest`, relecteur créé, premier commit.
Fini quand : `npm test` passe (un test vide), `vendor/` contient les trois dépôts aux bons commits.

## Étape 1 : faux plan OTF (1 session)
- Écrire `exemples/otf-faux/` : réponses JSON **inventées** pour chaque route de SPEC § 3, au format réel (s'inspirer de `vendor/module-otf/lib/adapters/mock-*.ts` et des tests). Ferme fictive : 2 serres de 4 jardins, 3 îlots de jardins de plein champ, 16 planches par jardin, quelques séries (tomate, salade, carotte, poireau, courge), une planche vide, une espèce sans Kc.
- Fini quand : un test charge le faux plan et compte jardins, planches, séries.

## Étape 2 : lecture OTF (1 session, relecture)
- Client en lecture seule (SPEC § 3) : liste blanche, pagination, 250 ms, 429, 401, lecture atomique, cache `donnees/`.
- `SOURCE_OTF=faux` lit les fichiers, `vrai` l'API.
- Commande `npm run otf:verifier` : affiche le nombre de jardins, planches et séries et les noms des jardins, sans rien publier. **C'est le maraîcher qui la lance avec la vraie clé.**
- Fini quand : tests sur le faux plan (dont 401, 429, page manquante) verts ; le maraîcher a lancé la vérification réelle et collé le résumé.

## Étape 3 : correspondance planches → vannes (1 session)
- Lire `config/zones.yaml`, valider (vanne inconnue, jardin OTF introuvable, planche orpheline, système inconnu) : `npm run zones:valider`.
- `npm run zones:brouillon` : génère un brouillon de `zones.yaml` à partir des noms de jardins OTF et de la liste des vannes (fichier privé de la ferme, sinon `config/vannes.exemple.yaml`), à faire relire par le maraîcher.
- Fini quand : Le maraîcher a relu et corrigé `zones.yaml` ; validation sans erreur.

## Étape 4 : Kc du jour (1 à 2 sessions, relecture)
- Reprendre dans `src/repris/` les tables de Kc et la logique de stade du module OTF (origine citée en tête de fichier).
- Kc par planche, puis par vanne (SPEC § 5), paillage, serre, vergers.
- Tests chiffrés : une série à chaque stade, planche vide, deux cultures sur une planche, espèce inconnue, changement de stade.
- Fini quand : `npm run kc -- 2027-06-15` affiche le Kc de chaque vanne sur le faux plan, valeurs vérifiées à la main pour 3 cas.

## Étape 5 : publication dans HA (1 session)
- MQTT discovery (SPEC § 7, entités de l'étape 5 seulement), `expire_after` 36 h, sujets `pont-otf-dev/` en dev.
- Boucle quotidienne 02 h 30 + au démarrage ; état `ok` / `perime` / `erreur`.
- Fini quand : en dev, les capteurs apparaissent dans HA (le maraîcher vérifie l'appareil « Pont OTF » et envoie une capture). **Premier résultat utile.**

## Étape 5b : carte d'irrigation (1 session sans code, puis à estimer) — après la mise en service réelle de l'étape 5
- Session a, sans code : `docs/PROPOSITION-CARTE.md`. Une carte Home Assistant qui montre d'un coup d'œil l'arrosage en cours sur le plan des jardins : vannes ouvertes, durée restante, prochain départ, et les capteurs du pont (Kc, culture principale, part cultivée).
- **Affichage seul** : aucune action sur les vannes.
- La disposition des jardins est dans un fichier de config privé ; le dépôt ne porte qu'un exemple inventé.
- Fini quand : le maraîcher a validé la proposition.
- **État au 22/12** : la carte du plan des jardins a été réalisée hors de ce dépôt (13/12). `docs/PROPOSITION-CARTE.md` écrite, **à valider** ; elle ajoute un tableau de bord natif du plan de la semaine (`docs/ha/carte_irrigation.exemple.yaml`).

## Étapes 6 et 7 redécoupées (20/12/2026, docs/PROPOSITION-6.md § 5, validée avec FA et FB)
- **6a** (fait, lot 18) : proposition, sans code.
- **6b** (fait, lot 19, relecture) : Open-Meteo, ETM, besoin version 1, `config/solem.yaml`, durée par départ, plan le dimanche 18 h et le mercredi 7 h, `npm run plan`, capteurs `besoin_semaine`, `duree_proposee`, `plan_semaine`.
- **6c** (fait, lot 20 ; essai à blanc à faire par le maraîcher) : package HA (dimanche 20 h, mercredi 7 h), modèle générique `docs/ha/` et version privée de la ferme, guide, bouton « Recalculer le plan », besoin 0 → 0 min.
- **Lot 21** (fait, relecture) : besoin en mm et météo dans la notification, texte court, capteurs republiés après un redémarrage de HA, filtre « stations autorisées » pour le premier envoi réel (8b).
- **GE** (fait, lot 26, version 0.5.0, relecture) : enchaînement des programmateurs (heures de départ), avec les réponses par défaut du § 10.4, à confirmer par le maraîcher.
- **6d** (fait, lot 23, relecture) : reprise du moteur, historique HA (relu le dimanche sur 7 jours), journal `donnees/bilan/`, `config/sol.yaml`, manque et remplissage ; plan toujours en version 1.
- **7** (relecture) : besoin version 2 (bilan), vérification.
- **Lot 27** (docs/PROPOSITION-7.md, validée le 22/12) : le pont choisit aussi les jours. **27a** : vérifications dans HA et Solem par le maraîcher (lecture seule). **27b** (fait, version 0.6.0, relecture) : calcul des jours et chaîne de jour, montrés, jamais envoyés. **27c** (fait, version 0.7.0, relecture) : chaîne de nuit, minuit, vergers sur les lignes d'arbres, montrés, jamais envoyés. **27c-bis** (fait, version 0.7.1, relecture) : eau du jour du calcul, vrais départs de Solem dans le bilan, nuit de plus en semaine. **27d** (fait, version 0.8.0, relecture) : envoi complet par HA, contrôles avant et après ; simulé, jamais essayé en vrai.
- **Lot 28** (fait, version 0.9.0, sans relecture) : alertes de recalcul, micro-aspersion selon les semis directs d'OTF, `docs/PROPOSITION-8.md` (réglages depuis HA, sans code, à valider).
- **Lot 29** (fait, version 0.10.0, relu) : réglages depuis HA, sous-étapes 8a à 8d de `docs/PROPOSITION-8.md`, réponses par défaut.
- **Lot 29, suite** (fait, version 0.11.0, sans relecture : l'envoi n'est pas touché) : levée 14 jours, type d'arrosage par programme, station mixte selon les débits, option engrais verts.
- **8b** : premier envoi réel sur une station.
Les deux paragraphes ci-dessous sont l'ancien découpage, gardés pour mémoire.

## Étape 6 : moteur hydrique (2 sessions, relecture) — après la phase 2
- Session a, sans code : `docs/PROPOSITION-6.md` (entrées du moteur par vanne, sol, arrosages lus dans l'historique HA, risques). Le maraîcher valide.
- Session b : branchement de `suivre()`, capteurs manque et remplissage, tests sur les cas partagés `vendor/moteur/cas/`.

## Étape 7 : besoin de la semaine (1 session, relecture)
- Besoin des 7 jours à venir (prévision Open-Meteo / Smart Irrigation), converti en durée selon l'intensité du système de la vanne.
- Fini quand : capteurs besoin et durée proposée en dev ; le maraîcher compare avec le plan du dimanche.

## Étape 8 : mise en service sur le NAS (1 session)
- Avant de coder : relire la fiche « hébergement Docker sur le NAS » de `Y:\bibliotheque-projets`. Essai du conteneur d'abord dans Docker Desktop sur le PC.
- `Dockerfile`, `compose.yaml` (nom de pile distinct : `pont-otf-ha`), redémarrage automatique, journaux tournants, volume `donnees/` sauvegardé.
- Fichiers de mise en service copiés dans `D:\pont-otf-ha` (= `/volume1/Docker/pont-otf-ha` sur le NAS, un dossier par projet comme les autres) ; `.env` créé à la main par le maraîcher, jamais écrasé.
- Guide pas à pas pour le maraîcher dans `docs/MISE-EN-SERVICE.md` (Container Manager du NAS Synology), sujets MQTT `pont-otf/`.
- Fini quand : le pont tourne sur le NAS depuis 3 nuits sans erreur.
