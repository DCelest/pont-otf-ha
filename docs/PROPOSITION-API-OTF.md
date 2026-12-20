# PROPOSITION-API-OTF : écarts trouvés entre le pont et le code d'OTF

Lot 16 (20/12/2026). **Rien n'est corrigé.** Constats et chemins : `docs/API-OTF-CONSTATS.md` (code d'OTF lu au commit 152b3aad…). À valider par le maraîcher avant la session suivante : pour chaque écart, dire « oui », « non » ou « plus tard ».

Règles à respecter pour toute correction : aucun code d'OTF copié (on réécrit depuis le contrat de l'API), valeur inconnue = `null` jamais 0, tests chiffrés, aucun appel réel pendant les tests.

## Ordre conseillé
| Priorité | Écarts | Pourquoi |
| --- | --- | --- |
| 1 | E1, E2, E4 | Peuvent faire dire « aucune culture » ou fausser un Kc ; E4 grossit chaque année. |
| 2 | E3, E12, E5 | Surestiment ou allongent la présence d'une culture ; sens sûr (on arrose plutôt trop que pas assez). |
| 3 | E9, E8, E6, E7 | Sécurité de la clé, documentation, petits défauts. |
| 4 | E10, E11 | Ménage. |

Avant de corriger E1 à E3 et E12, **mesurer** sur la vraie ferme combien de séries sont concernées : un compteur dans `npm run otf:verifier` (aucun appel de plus), lancé par le maraîcher. Cela dit si c'est urgent.

---

## E1 (important) Cultures de la saison voisine non lues (Q15)
- **Écart** : le pont lit une seule saison (`OTF_SAISON`). OTF rattache une série à une saison et la laisse commencer l'année d'avant (et se finir l'année d'après). OTF lui-même lit trois saisons pour dessiner une planche.
- **Risque** : à l'automne 2026, une culture mise en terre pour la saison 2027 est invisible : la vanne annonce « aucune culture » (Kc 0) alors qu'elle est plantée. À l'inverse, début 2027, une culture de la saison 2026 encore en place en janvier disparaît dès le changement de `OTF_SAISON`. Sens dangereux : on n'arrose pas.
- **Correction** : lire aussi la saison suivante et la précédente (séries, emplacements, interventions), puis ne garder pour un jour donné que les cultures présentes ce jour-là (règle de dates déjà dans `src/kc/cultures.ts`). Une planche de saison S+1 ne compte que si sa date de début est passée. Garder la règle « 0 seulement si c'est certain ». Environ +6 appels par lecture (≈ 26, le plafond du jour est à 100). Vérifier `bedList`/`plotList` : ils valent pour une plage de saisons, donc une lecture suffit.
- **Tests** : faux plan avec une série de saison S+1 plantée le 15/11/S (la vanne a un Kc ce 20/11, pas de « 0 ») ; série de saison S−1 récoltée en janvier S ; saison voisine absente de `/configuration` (pas d'erreur, signalé) ; comptage des appels ≤ plafond.
- **Décision à prendre** : lire toujours trois saisons, ou seulement du 1ᵉʳ septembre au 31 mars ? (Proposé : toujours, plus simple.)

## E2 (important) Séries « sur surface libre » ignorées sans le dire
- **Écart** : le pont saute les séries d'usage « bloc » (`src/kc/cultures.ts:57`). OTF les pose pourtant sur des planches, avec une surface en m². Leurs emplacements sont aussi sautés en silence (`placesDuPlan`), alors que le commentaire dit qu'ils sont comptés par `otf:verifier`.
- **Risque** : une vanne dont une partie est en « surface libre » a un Kc et une part cultivée faux, ou 0, sans aucune alerte.
- **Correction** (deux temps) : (a) tout de suite : compter ces séries et les mettre dans « à traiter » (« série en surface libre ignorée »), pour que rien ne soit silencieux ; (b) ensuite : les prendre en compte avec la surface de l'emplacement, comme une culture sur jardin entier.
- **Tests** : faux plan avec une série « bloc » sur une planche : (a) apparaît dans « à traiter » ; (b) Kc de la vanne pondéré avec sa surface (cas chiffré à la main).

## E3 (moyen) Planche partiellement occupée prise en entier
- **Écart** : la surface d'une planche est celle de la planche entière (`surfacePlanche`, `src/kc/cultures.ts:143`). OTF note, pour chaque série, la longueur (ou la surface) réellement occupée.
- **Risque** : surestimation de la surface cultivée ; deux séries sur deux moitiés d'une même planche sont lues comme « deux cultures le même jour » (on retient le plus grand Kc au lieu de pondérer). Sens sûr (on arrose plutôt trop), mais le Kc de la vanne est faussé.
- **Correction** : pondérer chaque culture par la part occupée (longueur de l'emplacement / longueur de la planche, ou surface de l'emplacement pour le « bloc »), sans compter le chemin que l'`area` d'un emplacement inclut. La planche vide garde son poids dans la surface totale de la vanne. Part inconnue = Kc inconnu (jamais 0).
- **Tests** : planche de 20 m, deux séries de 10 m chacune (Kc 1,0 et 0,5) : Kc de planche = 0,75 ; série de 10 m seule : part cultivée 50 % ; longueur absente : inconnu.
- **Dépend de** : mesure sur la ferme (beaucoup de séries partielles ?). Peut se faire avec E2(b).

## E4 (important) `/taskList` lu sans filtre de saison
- **Écart** : toutes les interventions de toutes les saisons sont lues chaque nuit (`src/otf/lecture.ts:45`). OTF accepte `season` (rattaché à la saison de la série ; une intervention hors série n'a pas de saison et sort du filtre).
- **Risque** : le nombre de pages grossit chaque année (un appel par tranche de 500 interventions) ; on grignote le plafond du jour et le temps de lecture ; une lecture partielle fait échouer toute la lecture.
- **Correction** : ajouter `season` (avec E1 : S−1, S, S+1). Les interventions du pont (irrigation, paillage, semis, plantation) sont toutes dans une série. Option plus tard : `updatedAtFrom` (lecture incrémentale), pas nécessaire.
- **Tests** : l'URL porte `season` ; le faux plan avec une intervention d'une autre saison n'est pas lue ; une intervention hors série n'est pas lue (déclarer que c'est voulu dans SPEC § 3).
- **Question au maraîcher** : note-t-il des arrosages ou paillages « hors série » (sans série) dans OTF ? Dans ce cas ils sont perdus avec le filtre, comme aujourd'hui où on ne les rattache à aucune série.

## E5 (moyen) Borne de début de série : peut précéder la plantation
- **Écart** : `bedStartCalculated` est calculée aussi à partir d'interventions de travail du sol (code d'OTF, à confirmer en test réel). Le pont s'en sert comme date de « plantation » quand une série n'a ni semis ni plantation (`src/kc/cultures.ts:88-94`).
- **Risque** : le Kc démarre trop tôt pour ces seules séries (sans tâche de semis ni de plantation). Faible, ces séries sont signalées en information.
- **Correction** : aucune de code d'abord ; ajouter dans le signalement « début estimé, peut inclure le travail du sol ». Vérifier avec la vraie ferme sur les 3 séries concernées (QUESTIONS Q14 : levée pour le format, pas pour ce détail).
- **Tests** : message présent sur une série sans tâche.

## E6 (faible) Date d'une intervention faite sans jour précis
- **Écart** : `dateIntervention` (`src/kc/methodes.ts:69-74`) lit `doneDate`, puis `plannedDate`, puis la semaine. Une intervention faite avec seulement une semaine réalisée a `doneDate` vide : le pont prend alors la date **prévue** si elle existe, avant la semaine réalisée.
- **Risque** : un arrosage ou un paillage daté de son jour prévu plutôt que de la semaine où il a été fait ; écart de quelques jours sur le système du jour.
- **Correction** : tâche faite : `doneDate`, sinon lundi de `doneWeek`, jamais la date prévue ; tâche à faire : `plannedDate`, sinon lundi de `plannedWeek`. Mettre à jour SPEC § 4 (règle de date).
- **Tests** : tâche faite sans `doneDate`, `plannedDate` au 3 et `doneWeek` du 10 : date retenue = lundi du 10 ; tâche à faire : date prévue.

## E7 (faible) Jardin de remplissage d'une parcelle entière : pas de nom
- **Écart** : ce jardin n'a pas de nom propre dans OTF. Le pont l'appelle « Jardin <numéro> » (`src/zones/commun.ts:53`), impossible à écrire à la main dans `zones.yaml`.
- **Risque** : une culture posée sur une parcelle entière est « à traiter » sans nom lisible ; elle ne peut pas être rattachée à une vanne par le nom.
- **Correction** : le nommer d'après la parcelle (zone) qui le porte, avec un suffixe « (parcelle entière) » ; vérifier d'abord la forme réelle de la réponse (un seul appel de lecture déjà fait par la lecture normale). Le garder facultatif.
- **Tests** : faux plan avec un jardin `zoneFill` nommé par sa zone.

## E8 (faible, documentation) Limites d'appels périmées dans la SPEC
- **Écart** : SPEC § 3 : 100/min, quota du jour 100 (Gestion), 500 (sans offre), 2 000 (Pilotage). Texte d'OTF dans leur dépôt : 8/s, 200/min, 500 (Gestion), 5 000 (Pilotage). Le maraîcher avait déjà confirmé 500 pour la ferme (DECISIONS du 13/12).
- **Risque** : aucun pour le pont (nos plafonds : 4/s, 30/min, 100 sur 23 h). Seulement une doc fausse.
- **Correction** : réécrire le paragraphe de SPEC § 3, citer `CONTEXTE-IA.md` du dépôt d'OTF et la date. Ne pas relever nos plafonds (inutile : une lecture ≈ 20 à 30 appels). Sur 429, parser le `code` de l'erreur plutôt que chercher du texte (conseil d'OTF) ; prévoir aussi `rate_limit_authentication`.
- **Tests** : 429 avec corps JSON `rate_limit_minute`, `rate_limit_day`, `rate_limit_authentication` : message adapté, un seul appel perdu.

## E9 (moyen, sécurité) Clé plus large que nécessaire à cause de `/me` et `/configuration`
- **Écart** : ces deux routes exigent `general:read`, qui ouvre aussi l'équipe, les RH, les notes et les webhooks en lecture. Tout le reste passe avec `production:read` seul.
- **Risque** : si la clé fuit, plus de données personnelles exposées que nécessaire (lecture seule, mais des données de personnes).
- **Correction** : rendre `/me` et `/configuration` facultatifs. Remplacer le contrôle de saison par un test sur `/seriesList` (`limit=1`, c'est ce que conseille OTF pour essayer une clé), et retirer le contrôle « une seule ferme » (une clé n'ouvre qu'une structure et `/me` ne rend qu'un objet). Gain : 2 appels de moins. Après quoi le maraîcher peut créer une clé `production:read` seule et révoquer l'ancienne. **Mise en service** : changer la clé sur le NAS est une action du maraîcher.
- **Tests** : lecture complète sans appel à `/me` ni `/configuration` ; saison absente de l'ancienne liste : message clair venant de `/seriesList` ; 403 `scope_not_allowed` : message qui nomme le droit manquant.

## E10 (faible) Code mort `hydra:*` dans le client
- **Écart** : le client attend aussi un format `hydra:member` / `hydra:next` qu'OTF n'a pas (`src/otf/client.ts:256`, `:272`, `src/otf/lecture.ts:71`, `:86`). La pagination marche grâce à `count`.
- **Risque** : aucun aujourd'hui ; code qui laisse croire à un autre format.
- **Correction** : retirer ces branches et, pour la pagination, passer à `afterId` (conseil d'OTF), ce qui évite un décalage si une intervention est créée entre deux pages. Garder `count` comme contrôle. Rejouer les tests de page manquante.
- **Tests** : pages avec `count` et `list` ; page courte sans `count` ; ajout d'un élément entre deux pages.

## E11 (faible) `area` à 0
- **Écart** : le pont prend une `area` à 0 telle quelle (reporté du relecteur, lot 5). OTF exige au moins 0,01 pour une planche, mais l'`area` d'un emplacement peut être vide.
- **Risque** : très faible. Un 0 saisi par erreur ferait ignorer une planche sans signalement.
- **Correction** : traiter 0 comme « inconnu » (`null`) et le signaler.
- **Tests** : `area` = 0 : surface inconnue, Kc de la vanne inconnu avec signalement.

## E12 (moyen) Récoltes prévues par mois non lues
- **Écart** : le pont lit `harvestWeeksExpected` ; une culture dont les récoltes sont prévues par mois peut avoir cette liste vide (OTF retombe sur les mois). Le pont ne lit pas `harvestMonthsExpected` (`src/kc/cultures.ts:85-86`).
- **Risque** : une culture « sans fin connue » reste présente jusqu'au bout de la saison : surestimation de sa présence, donc du besoin ; signalement absent. Sens sûr, mais fausse la vanne.
- **Correction** : si les semaines sont vides, convertir les mois prévus en semaines (premier jour du premier mois au dernier jour du dernier mois ; règle à écrire par nous, à valider par le maraîcher) ; sinon signaler « fin inconnue ».
- **Tests** : récoltes prévues en juillet–août seulement : fin de présence = dernière semaine d'août ; aucune récolte prévue : fin inconnue, signalée.

---

## Ce qui ne change pas (confirmé par le code d'OTF)
- Liste blanche : les 11 routes existent. Aucune écriture appelée.
- `withCultivations=1` (le texte `true` est refusé : le 400 du 9/12 s'explique).
- Forme de `methods` (identifiants) ; noms `doneDate`, `plannedDate`, `doneWeek`, `plannedWeek` ; format `AAAA-Www` et `AAAA-MM-JJ`.
- Décodage des bornes de série (`bedStartCalculated`, `bedStopCalculated`), négatifs compris.
- Culture sur jardin entier = emplacement dont la planche n'est pas dans `/bedList`.
- Unités : longueur en m, largeur en cm.
- Nos plafonds d'appels (4/s, 30/min, 100 sur 23 h) sont très en dessous de ceux d'OTF.

## Réponses attendues du maraîcher
1. E1 : trois saisons toujours, ou seulement de septembre à mars ?
2. E4 : note-t-il des arrosages ou paillages **hors série** ?
3. E9 : créer une clé `production:read` seule quand E9 sera faite ?
4. Mesure préalable (E1, E2, E3, E12) : lancer le compteur ajouté à `otf:verifier` ? (une lecture, ≈ 20 appels)
5. Ordre : tout ce qui est en priorité 1 et 2 dans une seule session, ou en deux ?
