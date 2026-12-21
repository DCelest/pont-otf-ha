# PROPOSITION-6 : moteur hydrique, besoin de la semaine et plan du dimanche

20/12/2026, lot 18 (points EA à ED). **Validée le 20/12** avec les réponses par défaut, modifiée par FA (plan calculé le dimanche vers 18 h, pas chaque nuit) et FB (recalcul du mercredi 7 h, seuils 20 % et 3 mm) : voir `docs/DECISIONS.md`. Session 6b faite (lot 19, `docs/SPEC.md` § 6 bis). Session 6c faite (lot 20) : package `docs/ha/plan_semaine.exemple.yaml`, qui fait foi sur les § 4.4 et 4.5 (6 h au lieu de 24 h, contrôle du mercredi, noms en `ferme_`). Session 6d faite (lot 23, `docs/SPEC.md` § 6) : le bilan est relu **le dimanche** (calcul de 18 h et bouton « Recalculer ») sur les **7 jours d'avant**, pas chaque nuit sur 3 jours comme le disait le § 2.5 ; `debut_suivi` vide = date du premier calcul ; le plan reste en version 1. Session 7 faite (lot 24, `docs/SPEC.md` § 6 bis) : besoin version 2 avec le bilan ; le bilan est aussi relu le mercredi 7 h, avant le recalcul ; le mercredi compare le nouveau besoin à ce que les durées du dimanche apportent sur les jours restants. Le § 10 (enchaînement des programmateurs) est ajouté par le lot 19, à valider. Couvre les étapes 6 et 7 du PLAN et le « plan du dimanche » dans Home Assistant (HA). Les détails de la ferme (vannes, programmes Solem, valeurs, exemples chiffrés réels) sont dans un fichier privé, `prive/docs/PROPOSITION-6-ferme.md`. Ici, toutes les valeurs sont inventées ou génériques.

## 0. En bref
- Chaque nuit, le pont tient pour chaque vanne un **bilan d'eau du sol** (le « manque », en mm) avec le moteur commun (`vendor/moteur`, `suivre()`, v0.3.0).
- Il en tire le **besoin des 7 jours à venir** (prévision météo), puis une **durée par départ** pour chaque station Solem.
- Il **publie** ces chiffres et un capteur « plan de la semaine ». **Il ne commande rien.**
- Le dimanche soir, **HA** envoie une notification Valider / Refuser. **Seulement après Valider**, HA appelle `solem_irrigation.set_program_schedule`. Sans réponse : rien ne change.
- Ordre proposé pour tester vite le circuit : d'abord un besoin **sans bilan** (météo + Kc), le plan dans HA **à blanc**, puis le bilan du sol, puis un premier envoi réel sur **une** station.

## 1. Principes (rappel et ajouts)
1. Le pont calcule et publie. Il n'appelle aucun service HA, ni `solem_irrigation.*`, ni `valve.*`, ni `switch.*` (règle 1 de `CLAUDE.md`, inchangée).
2. HA propose, le maraîcher décide. HA n'envoie qu'après Valider, et seulement le plan qu'il a montré (copie figée au moment de la notification).
3. Une valeur inconnue reste inconnue (`null`), jamais 0. Une vanne sans chiffre sûr n'a **pas de proposition** : sa station n'est pas citée dans l'envoi, Solem garde sa durée.
4. Un programmateur à l'arrosage inactif (hiver) ne reçoit rien. Le plan ne réactive jamais un programmateur.
5. **Nouveau, à acter** : le pont lit aussi, en lecture seule, l'historique des vannes dans HA (`GET` seulement, avec le jeton `HA_JETON` de `.env`) et la météo d'Open-Meteo (`GET`, sans clé). Liste blanche au § 9.

## 2. EA : le modèle du bilan

### 2.1 Unité de calcul
Une unité = **une vanne** (SPEC § 6). Le moteur est appelé une fois par vanne, sur des jours consécutifs, du début du suivi jusqu'à aujourd'hui, puis sur les 7 jours de la semaine à venir (projection).

### 2.2 Entrées d'un jour, par vanne
| Grandeur | Unité | Source | Si absente |
| --- | --- | --- | --- |
| ET0 | mm/j | Open-Meteo, `et0_fao_evapotranspiration` (passé : `past_days`, à venir : prévision) | ETM inconnue |
| K_abri | — | `zones.yaml`, `coefficients.k_abri` (0,8, CRIIAM via le module OTF), serre seulement | — |
| Kc de la vanne | — | le pont (étape 4), pour **chaque** jour, passé et à venir | ETM inconnue |
| ETM = ET0 × K_abri × Kc | mm/j | calculée par le pont (hors moteur, MC-18) | `null` + raison |
| Pluie du jour | mm | station de la ferme (`rain_total`) si en service, sinon Open-Meteo `precipitation_sum` ; serre : `abri: true` | inconnue |
| Pluie prévue | mm | Open-Meteo, en `{ type: 'prevue' }` | inconnue |
| Arrosages | début, fin, mm | historique HA de la vanne (`valve.*` ouverte → fermée) × intensité du système de référence | apport inconnu |
| Sol | mm/m, m | `config/sol.yaml` (§ 2.6) | sol inconnu |

### 2.3 ETM
- Formule du module OTF, sans ombrage : ETM = ET0 × K_abri × Kc (le paillage est déjà dans le Kc, étape 4).
- Bornes de l'ET0 : **0 à 15 mm/j** compris (MC-37 du moteur commun). Hors bornes : jour bloqué, ETM `null`, raison « ET0 hors bornes ».
- Garde-fou repris du module : ETM > 8 mm/j → ligne d'alerte (pas de blocage).
- Kc de la vanne « aucune culture » (certain, SPEC § 7) : ETM = 0. Kc inconnu : ETM `null`, raison « Kc inconnu ».
- Serre : l'ET0 extérieure × K_abri. Le capteur d'ET0 « serre » de Smart Irrigation, s'il existe, n'est pas utilisé dans le calcul (risque de compter deux fois l'abri) ; il peut être publié à côté pour comparer (question Q-B).

### 2.4 Pluie
- Pluie passée : la station de la ferme quand elle est en service (différence de `rain_total` entre deux minuits, heure de Paris, SPEC § 6) ; **sinon Open-Meteo** (pluie modélisée, source notée « open-meteo »). Sans l'un ni l'autre : inconnue, et le moteur rend le jour inconnu (MC-09).
- Pluie utile : celle du moteur (`pluieUtile`). Jeu de départ : `JEU_OTF` (aucune interception, aucun ruissellement).
- Pluie prévue : comptée à **50 %** (`part_prevue: 0.5`, valeur du jeu de Jardins Pentus), plutôt que 100 % (jeu OTF). Raison : le plan vaut une semaine entière et ne peut pas réagir à une pluie qui ne vient pas. Réglable dans `config/sol.yaml` (question Q-C).
- Sous serre : `abri: true`, la pluie n'est pas lue.

### 2.5 Arrosages lus
- `GET /api/history/period/<début>?filter_entity_id=valve.…&end_time=…&minimal_response&no_attributes` sur HA, pour les vannes de `zones.yaml`, chaque nuit sur les **3 derniers jours** (les états arrivent avec 2 à 3 min de retard).
- Un intervalle « ouverte » → un arrosage `{ debut, fin, mm }`, avec mm = durée (h) × intensité (mm/h) du **système de référence** de la vanne ce jour-là (système qui couvre la plus grande surface cultivée, Q3).
- **Mm inconnu** (arrosage connu mais eau inconnue, le moteur rend le jour inconnu) si :
  - l'intensité du système est `null` ;
  - la vanne reste ouverte plus que `ouverture_max_min` (config, par programme) : état figé probable (programmateur qui a perdu la liaison) ;
  - la vanne est `unavailable` ou `unknown` pendant un créneau de départ déclaré dans `config/solem.yaml`.
- Historique de HA illisible pour un jour (HA éteint, jeton refusé) : les arrosages de ce jour sont **inconnus**, pas « aucun ».
- **Journal du pont** : HA ne garde l'historique que 10 jours par défaut (`recorder`, `purge_keep_days`). Le pont garde donc chaque jour lu dans `donnees/bilan/` (ET0, pluie, arrosages, Kc, sources). Chaque nuit, le bilan est recalculé depuis ce journal, du début du suivi à aujourd'hui (calcul déterministe, rapide).
- Les arrosages ponctuels lancés à la main dans Solem passent par les mêmes vannes : ils sont lus comme les autres. Rien n'est lu dans OTF (aucun arrosage n'y est noté).

### 2.6 Sol
Le moteur attend θu (mm/m), zr (m), p et un plancher. Proposition pour une première version, sans profondeur par culture :
- Réserve utile **fixe par type de vanne**, dans `config/sol.yaml` : RU jardin et RU verger (QUESTIONS Q9 : RU ≈ 2 × la RFU de la ferme). On passe `theta_u_mm_m = RU` et `zr_m = 1` (RU = θu × zr), `p_tableau = 0.5` (RAW = la moitié de la RU), `plancher_mm = RU` (donc Dmax = RU).
- « Manque » publié = Dr (mm, 0 = sol plein). « Remplissage » = `pct_plein` du moteur = 100 × (1 − Dr / Dmax).
- Seuil de confort : **RAW** (au-delà, la culture peut souffrir). Cible du plan : `cible_manque = 0,5 × RAW` (milieu de la zone facile), réglable.
- Plus tard (pas dans ce lot) : RU = θu × profondeur des racines par culture et par stade, comme le module OTF (`lib/domain/soil-reserve/rooting.ts`) et les fiches de culture du maraîcher (Q4). Changer de RU en cours de suivi est prévu par le moteur (MC-11, % du plein conservé).

### 2.7 Départ du suivi
Sans observation, le moteur ne sait pas d'où partir : il reste « pas commencé » tant qu'un jour d'apports n'atteint pas Dmax (rare). Proposition :
- `debut_suivi` (date) dans `config/sol.yaml` ; ce jour-là, `etat_initial = { dr_mm: 0, dmax_mm: RU }` : **hypothèse « sol plein »** (fin d'hiver), dite dans l'attribut `hypothese_depart` de chaque vanne.
- Serre : même hypothèse par défaut (une serre ne se remplit pas par la pluie : question Q-D).
- Après un jour inconnu, le moteur reste inconnu jusqu'à un remplissage. Pour repartir sans attendre : plus tard, un relevé du maraîcher saisi dans HA (« sol plein » ou % du plein) passé au moteur en observation `manque` (prévu par le moteur, MC-22). Hors de ce lot.

### 2.8 Jeu de réglages
Une copie de `JEU_OTF` (journalier, jour inconnu = inconnu, % du plein conservé), seule la part de pluie prévue changée : `{ ...JEU_OTF, pluie: { ...JEU_OTF.pluie, part_prevue: 0.5 } }`. Ni poing, ni tensiomètre, ni consommation apprise.

### 2.9 Ce qu'on reprend de `vendor/moteur`, ce qui manque
| Repris tel quel | Ce que fait le pont (hors moteur) |
| --- | --- |
| `suivre(entree, jeu)` : bilan jour par jour, drainage, eau perdue, jour inconnu, redémarrage par remplissage, projection | ETM (ET0, K_abri, Kc), bornes de l'ET0 |
| `pluieUtile` (passée et prévue) | choix de la source de pluie, différence de `rain_total` |
| `JEU_OTF` et `verifierJeu` | `config/sol.yaml` : RU, p, cible, part prévue, début du suivi |
| arrosages au prorata à minuit, `type`, `nature` (`proposed` pour la projection) | lecture de l'historique HA, intervalles, mm, cas « inconnu » |
| refus des entrées hors bornes (`RangeError`) | journal `donnees/bilan/`, capteurs, plan, durées |
| cas partagés `cas/cas-otf.json` (O01 à O10, L1 à L7) | décision : besoin, durée, garde-fous (MC-03 : hors moteur) |

Reprise : `vendor/moteur/dist/moteur-hydrique.mjs` et ses types (`dist/moteur-hydrique.d.mts`, `dist/types/`), copiés dans `src/repris/moteur/` à la version 0.3.0 (commit figé de `scripts/sources.ps1`), avec l'origine, la licence PolyForm Shield 1.0.0 et l'empreinte SHA-256 de chaque fichier d'origine ; un test vérifie l'empreinte. Ajout à `NOTICE` des lignes `Required Notice:` de `vendor/moteur/NOTICE`, mot pour mot (règle 6).

### 2.10 Sorties publiées (SPEC § 7, étape 6)
- `sensor.pont_otf_<v>_manque` (mm) : Dr au soir de la veille. Attributs : `ru_mm`, `raw_mm`, `cible_mm`, `source_pluie`, `jours_inconnus` (sur 7 jours), `raison_inconnu`, `hypothese_depart`, `drainage_7j_mm`, `eau_perdue_7j_mm`.
- `sensor.pont_otf_<v>_remplissage` (%) : `pct_plein`.
- Inconnu → « inconnu » dans HA, jamais 0.

### 2.11 Cas d'erreur
| Cas | Résultat |
| --- | --- |
| Kc de la vanne inconnu un jour | ETM `null` → jour inconnu → manque inconnu jusqu'à un remplissage ; pas de proposition |
| « Aucune culture » certain | ETM 0 ; le sol continue d'être suivi (pluie, arrosages) |
| ET0 manquante ou hors bornes | jour inconnu, raison nommée |
| Pluie passée inconnue (plein champ) | jour inconnu (MC-09) ; serre non concernée |
| Historique HA illisible | arrosages du jour inconnus → jour inconnu |
| Intensité du système `null` | arrosage de mm inconnu → jour inconnu ; pas de durée proposée |
| Vanne ouverte trop longtemps ou indisponible pendant un départ | mm inconnu ce jour-là, ligne d'alerte |
| Jour d'apports ≥ Dmax après un trou | le moteur repart plein le soir (`remplissage`) |
| Entrée hors bornes (bogue du pont) | `RangeError` du moteur : vanne en `erreur`, les autres continuent |
| `config/sol.yaml` absent ou invalide | aucun bilan publié, état `erreur` (comme `zones.yaml`) |

## 3. EB : besoin des 7 jours et durée par station

### 3.1 La semaine
Du lundi au dimanche qui suivent le calcul (le plan est proposé le dimanche soir). Le pont calcule le plan **chaque nuit** pour la semaine à venir ; HA le lit le dimanche. Météo : une seule requête Open-Meteo par nuit (7 jours passés + 8 jours à venir).

### 3.2 Besoin de la semaine (mm, sur la surface cultivée de la vanne)
**Version 1 (avant le bilan, pour tester le circuit)** : `besoin_brut = Σ ETM prévue (7 j) − Σ pluie utile prévue (7 j)`, borné à 0. Attribut `methode: brut`.

**Version 2 (avec le bilan)** : `besoin = max(0 ; Dr_départ + Σ ETM − Σ pluie utile prévue − cible_manque)`, avec Dr_départ = le manque prévu au soir du dimanche (dernier jour connu projeté jusqu'au dimanche, sans arrosage compté le dimanche : petite surestimation, côté prudent). Attribut `methode: bilan`.

Vérification : le pont rejoue la semaine avec `suivre()` et les arrosages proposés (`nature: 'proposed'`), et publie le manque le plus haut prévu (`manque_max_prevu_mm`), les jours où il dépasse la RAW (`jours_au_dela_raw`) et le drainage prévu. Si le manque dépasse la RAW un jour, une ligne « plan juste » s'affiche ; le plan ne change pas tout seul.

Exemple chiffré (inventé) : vanne de plein champ, Kc 0,9, ET0 prévue 5 mm/j pendant 7 jours → Σ ETM = 31,5 mm ; pluie prévue 10 mm × 0,5 = 5 mm ; RU 80 mm, RAW 40 mm, cible 20 mm ; Dr_départ 20 mm. Besoin = 20 + 31,5 − 5 − 20 = **26,5 mm**. En version 1 : 31,5 − 5 = 26,5 mm aussi (Dr_départ = cible, par hasard).

### 3.3 Durée par départ
Solem applique la même durée à chaque départ d'un programme. HA ne lit ni les jours ni les heures des programmes : le maraîcher les déclare dans `config/solem.yaml` (§ 4.2), d'où `departs_semaine`.

`durée (min par départ) = besoin (mm) / (intensité (mm/h) × departs_semaine) × 60`

- Arrondie à la minute la plus proche.
- **Plafond** `minutes_max` par programme : au-delà, durée plafonnée et alerte « besoin non couvert : X mm ».
- **Plancher** `minutes_min` par programme (par exemple 2 min) seulement si le besoin est **strictement positif** et la durée calculée sous le plancher.
- **0 min** si le besoin vaut 0 (pluie prévue suffisante ou ETM nulle), **même avec des cultures**, ou si la vanne est « aucune culture » (certain). Décision du 20/12 (lot 20, HA), qui remplace la réponse par défaut de Q-F : pas d'arrosage inutile, pas de démarrage de pompe pour rien. 0 dure jusqu'au prochain plan validé : le plan le dit en alerte.
- Kc, ET0 ou pluie inconnus, ou intensité inconnue : pas de proposition (inchangé), jamais 0.

Suite de l'exemple : aspersion 8 mm/h, programme à 2 départs par jour tous les jours → 14 départs. Durée = 26,5 / (8 × 14) × 60 = 14,2 → **14 min** par départ (14 × 14 = 196 min = 26,1 mm apportés).

### 3.4 Pas de proposition (station non citée, Solem garde sa durée)
- Kc inconnu un jour de la semaine ; ET0 prévue inconnue ; intensité `null` ;
- version 2 : manque de départ inconnu (attribut `raison`, et la version 1 est donnée à côté pour information) ;
- vanne absente de `config/solem.yaml`, ou programme sans `departs_semaine` ;
- pont en `erreur` ou plan plus vieux que 24 h (vérifié par HA).

## 4. EC : le plan du dimanche dans HA

### 4.1 Qui fait quoi
| Qui | Quoi |
| --- | --- |
| Pont (chaque nuit) | bilan, besoin, durée par vanne ; capteurs `besoin_semaine` (mm) et `duree_proposee` (min) par vanne ; capteur `pont_otf_plan_semaine` qui regroupe les envois par programme |
| HA (dimanche 20 h) | lit `pont_otf_plan_semaine`, en garde une copie figée, envoie la notification Valider / Refuser |
| Maraîcher | Valider ou Refuser (ou rien) |
| HA (après Valider) | contrôles, sauvegarde (`solem_irrigation.create_backup`), un appel `set_program_schedule` par programme, journal |
| HA (sans réponse avant le lundi 8 h, ou Refuser) | rien n'est envoyé, journal « non envoyé » |

La correspondance vanne → (programmateur, programme, station) est **dans le pont**, fichier privé `config/solem.yaml` (modèle suivi `config/solem.exemple.yaml`, valeurs inventées), validé par le pont. Ainsi l'automatisation de HA reste courte et générique : elle relaie ce que le capteur dit, sans table à tenir à deux endroits.

### 4.2 `config/solem.yaml` (exemple inventé)
```yaml
programmes:
  - interrupteur: switch.programmateur_a_arrosage_active   # cible de set_program_schedule
    programme: "Programme A"                               # nom EXACT dans Solem
    departs: { heures: ["09:00", "13:00"], jours: tous }    # déclaré par le maraîcher : HA ne le lit pas
    minutes_min: 2
    minutes_max: 40
    ouverture_max_min: 60
    stations:
      - { vanne: valve.exemple_serre_1, station: 1 }
      - { vanne: valve.exemple_serre_2, station: 2 }
  - interrupteur: switch.programmateur_b_arrosage_active
    programme: "Programme B"
    departs: { heures: ["22:00"], jours: tous_les_7 }
    minutes_max: 180
    observation_seulement: true      # besoin publié, aucune durée proposée
    stations:
      - { vanne: valve.exemple_verger_1, station: 5 }
```
Validation : chaque vanne une seule fois, une station par vanne, programme et interrupteur non vides, `minutes_min` ≤ `minutes_max`, vanne connue de `zones.yaml`. Une erreur : pas de plan publié (le reste du pont continue).

### 4.3 Capteur `sensor.pont_otf_plan_semaine`
État : nombre de stations proposées. Attributs (JSON) :
```json
{
  "semaine": "2027-06-14",
  "calcule_le": "2027-06-13T02:31:00+02:00",
  "methode": "brut",
  "meteo": { "et0_mm": 31.5, "pluie_mm": 6, "pluie_utile_mm": 3 },
  "envois": [
    { "interrupteur": "switch.programmateur_a_arrosage_active", "programme": "Programme A",
      "durations": { "1": 14, "2": 9 }, "besoins_mm": { "1": 2.8, "2": 1.8 } }
  ],
  "sans_proposition": [ { "vanne": "valve.exemple_champ_1", "raison": "kc_inconnu" } ],
  "alertes": [ "valve.exemple_serre_2 : besoin non couvert, 6 mm" ],
  "resume": "Programmateur A « Programme A » : st. 1 14 min (2,8 mm), st. 2 9 min (1,8 mm)"
}
```
`durations` a la forme attendue par `set_program_schedule`. Le pont ne garde que la dernière durée **proposée** ; la durée réellement dans Solem n'est pas lisible par HA (les entités `number.*_duree_*` ne reflètent pas les programmes).

### 4.4 L'automatisation de HA (écrite en YAML par Claude Code, posée par le maraîcher)
1. Déclencheur : dimanche 20 h 00.
2. Conditions : `sensor.pont_otf_etat` = `ok` ; `calcule_le` de moins de 24 h ; au moins un envoi.
3. Copie figée du plan dans une variable ; notification au téléphone : résumé, alertes, stations sans proposition ; boutons **Valider** / **Refuser**.
4. Attente de la réponse jusqu'au lundi 8 h 00. Refuser ou rien : journal « plan non envoyé », fin.
5. Valider : pour chaque programme de la copie :
   - interrupteur `…_arrosage_active` **éteint** → ce programme est sauté, journal « programmateur inactif » ;
   - chaque durée entre 0 et 240 min (contrôle de forme en plus de celui du pont) ;
   - `solem_irrigation.create_backup` (une fois, avant le premier envoi) ;
   - `solem_irrigation.set_program_schedule` avec `program` et `durations`.
6. Journal : une ligne de journal de bord (logbook) par envoi et une notification persistante « envoyé : … / sauté : … ». Notification d'erreur si un appel échoue.
7. Interrupteur `input_boolean.plan_dimanche_a_blanc` : allumé, l'étape 5 n'appelle aucun service Solem et écrit seulement « aurait envoyé : … ». **Allumé par défaut.**

### 4.5 Garde-fous (récapitulatif)
- Pont : aucune proposition sur un chiffre inconnu ; plafond et plancher par programme ; vergers en observation seulement au départ ; plan validé par `solem.yaml`.
- HA : envoi seulement après Valider ; copie figée ; programmateur inactif = rien ; contrôle de forme des durées ; sauvegarde avant envoi ; mode à blanc par défaut ; au plus un envoi par programme et par semaine (quota Solem : avertissement au-delà de 10 envois par jour).
- Un plan non validé depuis 2 semaines : notification de rappel (les durées de Solem restent celles du dernier plan validé).

## 5. ED : découpage, essai à blanc, premier envoi

| Session | Contenu | Relecture | Résultat visible |
| --- | --- | --- | --- |
| **6b** (1 à 1,5) | client Open-Meteo (liste blanche, faux fichier météo pour le dev, `SOURCE_METEO`), ETM par vanne et par jour, besoin **version 1**, `config/solem.yaml` et son modèle, `duree_proposee`, `besoin_semaine`, `plan_semaine` ; tests chiffrés | oui | capteurs en dev |
| **6c** (0,5) | YAML de l'automatisation (modèle générique dans `docs/ha/`, version de la ferme dans `prive/`), guide pour le poser | non | **essai à blanc** : notification du dimanche, Valider écrit « aurait envoyé » |
| **6d** (1,5) | reprise du moteur dans `src/repris/moteur/`, `NOTICE`, lecture de l'historique HA, journal `donnees/bilan/`, `config/sol.yaml`, `suivre()`, capteurs `manque` et `remplissage`, cas partagés du moteur | oui | manque et remplissage en dev |
| **7** (1) | besoin **version 2** (bilan + projection avec arrosages proposés), vérification `manque_max_prevu`, alertes | oui | le maraîcher compare 1 et 2 |
| **8b** (0,5) | premier envoi réel : HA en mode réel sur **une** station choisie, les autres non citées ; paquet NAS | non | durée changée dans Solem, vue dans l'appli |

Estimation totale : environ 5 sessions. L'essai à blanc est possible **après 6b et 6c**, avant tout bilan du sol. Les écarts OTF encore ouverts du lot 17 (E2 b surface libre, E3 planches partielles, E12 récoltes par mois) sont indépendants : proposés entre 6c et 6d, selon le comptage du maraîcher.

Premier envoi réel : HA en mode réel, mais le plan filtré à **une** station (variable `stations_autorisees` de l'automatisation). Le maraîcher choisit la station, regarde la durée dans l'appli Solem 2 à 3 min plus tard, puis remet la valeur d'avant à la main si besoin.

## 6. Risques
| Risque | Parade |
| --- | --- |
| Pluie passée modélisée (Open-Meteo) loin de la pluie réelle | station de la ferme prioritaire dès qu'elle est en service ; source dans l'attribut ; part prévue à 50 % |
| Hypothèse « sol plein » au départ fausse | dite dans un attribut ; relevé du maraîcher plus tard ; l'erreur s'efface au premier remplissage |
| Historique HA perdu (pont arrêté plus de 10 jours) | journal du pont ; jours non lus = inconnus, jamais « aucun arrosage » |
| État d'une vanne figé (liaison radio perdue) | `ouverture_max_min`, indisponibilité pendant un départ = mm inconnu |
| Vanne à systèmes mélangés | système de référence (Q3), écart publié ; bilan par système plus tard si besoin |
| Débit réel différent de l'intensité théorique | intensités « à mesurer » dans `zones.yaml` ; `null` = pas de proposition |
| Durées plus longues : chevauchement de deux programmateurs sur la même pompe | heures de départ déclarées ; le pont signale un chevauchement si la somme des durées d'un départ dépasse l'écart avec le départ voisin d'un autre programmateur de la même pompe (information) |
| Programme renommé dans Solem | l'appel échoue : notification d'erreur ; le nom est dans `solem.yaml` |
| 0 min envoyé : la station ne reçoit plus rien jusqu'au plan suivant | 0 seulement si le besoin est 0 (certain) ou « aucune culture » certain (Q-F modifiée) ; alerte dans la notification ; recalcul du mercredi ; rappel après 2 semaines sans plan validé |
| Prévision qui change entre 02 h 30 et 20 h | copie figée montrée et envoyée ; le plan suivant corrige |

## 7. Questions au maraîcher (réponse par défaut appliquée sans réponse)
| # | Question | Réponse par défaut |
| --- | --- | --- |
| Q-A | Ordre des sessions : besoin sans bilan et plan à blanc d'abord (6b, 6c), bilan ensuite ? | Oui, ordre du § 5 |
| Q-B | ET0 : Open-Meteo pour le passé et la prévision (même source), plutôt que les capteurs d'ET0 de Smart Irrigation ? | Oui ; capteurs de HA publiés à côté pour comparer |
| Q-C | Pluie prévue comptée à 50 % ? | Oui (réglable) |
| Q-D | Départ du suivi : « sol plein » à une date choisie, serres comprises ? | Oui, au 1ᵉʳ mars de la saison (réglable) |
| Q-E | Vergers : besoin publié sans durée proposée au départ ? | Oui (observation seulement) |
| Q-F | Durée 0 : seulement pour une vanne « aucune culture » certaine ? Sinon le plancher. | ~~Oui~~ **Remplacée le 20/12 (lot 20, HA)** : besoin 0 → 0 min, même avec des cultures ; plancher seulement si besoin > 0 |
| Q-G | Valider / Refuser seulement (pas de modification dans la notification) au départ ? | Oui ; modifier une durée viendra plus tard, sur un tableau de bord |
| Q-H | Heure de la notification et fin d'attente | dimanche 20 h 00 ; fin le lundi 8 h 00 |
| Q-I | Premier envoi réel en hiver : programmateurs inactifs, donc bloqué par le garde-fou. Attendre la remise en route, ou une exception d'essai pour une seule station ? | Voir le fichier privé |
| Q-J | Plafond et plancher des durées par programme | voir le fichier privé |

## 8. Tests prévus (au moment du code)
- Chaque formule a un test chiffré : ETM (plein champ, serre, Kc 0, Kc inconnu, ET0 15 et 15,1) ; besoin v1 et v2 (exemple du § 3.2) ; durée (exemple du § 3.3, arrondi, plafond, plancher, 0).
- Arrosages : intervalle à cheval sur minuit, vanne ouverte trop longtemps, indisponible pendant un départ, historique illisible, intensité `null`.
- Bilan : les cas partagés `vendor/moteur/cas/cas-otf.json` (L1 à L7 notamment) rejoués par l'adaptateur du pont ; départ « sol plein » ; pluie inconnue en plein champ, ignorée en serre.
- Plan : vanne sans proposition absente de `durations`, programme à plusieurs stations, vanne en observation seulement, `solem.yaml` invalide.
- Sécurité : aucun appel HA autre que les `GET` de la liste blanche ; aucune méthode autre que `GET` vers HA et Open-Meteo ; aucun sujet MQTT hors `sujetPermis`.

## 9. Changements de règles et de SPEC à acter si validé
- Liste blanche HA : `GET /api/history/period/…` (et `GET /api/` pour vérifier le jeton), rien d'autre ; jeton d'un utilisateur HA **non administrateur**.
- Liste blanche Open-Meteo : `GET https://api.open-meteo.com/v1/forecast` (variables du § 2.2, fuseau Europe/Paris), une fois par nuit, coordonnées arrondies à 0,01° dans `.env` (comme Smart Irrigation, qui les envoie déjà).
- SPEC § 6 : ET0 d'Open-Meteo (au lieu des capteurs de HA), sol en RU fixe, départ « sol plein », journal du pont. SPEC § 7 : `plan_semaine` en plus.
- PLAN : étapes 6 et 7 redécoupées comme au § 5 ; la condition « après la phase 2 » est remplacée par cette proposition (le plan du dimanche est construit ici, avec le pont).
- `DECISIONS.md` : une ligne datée par réponse.

## 10. Enchaînement des programmateurs (GE)
**Lot 26 (21/12/2026), version 0.5.0 : réalisé avec les réponses par défaut du § 10.4** (ordre et exclus réglés dans `config/solem.yaml`, bloc `enchainement`), **à confirmer par le maraîcher**. Écarts au texte ci-dessous : un programme sans proposition mais qui arrose arrête la chaîne (sa durée actuelle n'est jamais connue du pont) ; programmes périodiques : la chaîne est calculée comme si tous arrosaient le même jour (jamais de chevauchement, un trou les jours où l'un n'arrose pas) ; une chaîne trop longue (minuit, heure limite, vague qui déborde) n'envoie **aucune** heure ; HA n'envoie les heures que si la chaîne est complète et hors de la plage d'arrosage. Débits (§ 10.2) non utilisés. Détail : `docs/SPEC.md` § 6 bis et `src/plan/enchainement.ts`.

20/12/2026, lot 19. Besoin du maraîcher : la pompe de surface (commune à tous les programmateurs) doit tourner **d'une traite** au lieu de démarrer et s'arrêter sans cesse. Il faut donc, plus tard, calculer aussi les **heures de départ** de chaque programme, que `set_program_schedule` sait changer (`start_times`). Dans le lot 19, seule la place est prévue : chaque envoi du capteur `plan_semaine` porte un champ `start_times`, **vide** (HA ne change alors pas les heures). Réalisation dans une session à part, après 6c.

### 10.1 Principe
- Un **ordre** fixe des programmes d'un même départ (par exemple serre nord, serre sud, puis les jardins de plein champ), déclaré dans `config/solem.yaml`.
- Départ du programme suivant = départ du précédent + **durée totale** du précédent (somme des durées de ses stations, qui s'arrosent l'une après l'autre) + une **marge**.
- La marge couvre l'écart d'horloge entre modules et le retard de la liaison radio (LoRa) : proposée **2 min**, réglable. Trop courte : deux programmes se chevauchent un instant (sans danger tant que le débit total reste sous celui de la pompe) ; trop longue : la pompe s'arrête quelques minutes.
- Le premier programme garde l'heure déclarée par le maraîcher ; les suivants sont calculés. Une heure calculée qui dépasse une limite (par exemple 20 h) est signalée, pas envoyée.

### 10.2 Débit de la pompe et programmes simultanés
- Pompe : un débit maximal (m³/h) dans `config/`. Chaque station a un débit estimé (L/h) dans `config/solem.yaml` (à mesurer).
- Deux programmes **peuvent tourner ensemble** si la somme des débits des stations qui tournent au même moment reste sous le débit de la pompe (avec une marge de 10 %). Sinon, enchaînés.
- Cas simple d'abord : tout enchaîné, aucun chevauchement. Le calcul « ensemble si ça passe » viendra ensuite, s'il raccourcit vraiment la matinée.

### 10.3 Garde-fous
- Les heures ne changent que si le maraîcher valide (même notification, mêmes règles qu'au § 4.4, à blanc par défaut).
- Un programme sans proposition cette semaine garde ses heures ; les suivants partent de sa durée **actuelle** si elle est connue, sinon la chaîne s'arrête (heures non proposées).
- Programmes périodiques (un jour sur N) : on n'enchaîne que les programmes qui arrosent le même jour.
- Quota Solem : changer les heures ne demande pas d'envoi en plus (même appel que les durées).

### 10.4 Questions au maraîcher
| # | Question | Réponse par défaut |
| --- | --- | --- |
| Q-GE1 | Ordre des programmes le matin | serres d'abord, puis les programmateurs de plein champ |
| Q-GE2 | Marge entre deux programmes | 2 min |
| Q-GE3 | Débit de la pompe et débits des stations (mesurés ou estimés) | à donner |
| Q-GE4 | Heure limite de fin d'arrosage | à donner |
| Q-GE5 | Deux programmes ensemble si le débit le permet, ou toujours enchaînés ? | toujours enchaînés au départ |
| Q-GE6 | Les programmes à 2 départs par jour (matin et début d'après-midi) : enchaîner les deux vagues ? | oui, chaque vague séparément |
