# SPEC : pont-otf-ha

Version 1, 9 décembre 2026. Rédigée par la conversation de conception, à relire par le maraîcher.

## 1. Pour quoi faire
Aujourd'hui, Smart Irrigation (dans HA) calcule un besoin par zone avec un coefficient moyen fixe par jardin. Le pont remplace ce coefficient par le **vrai Kc des cultures en place**, lu dans OTF, puis (étape 6) calcule le **manque d'eau du sol** de chaque vanne avec le moteur hydrique commun de lechampdelaurore-boop et Jardins Pentus.

Le pont **ne décide rien et n'arrose rien**. Il publie des chiffres. C'est le plan du dimanche (dans HA, phase 2) qui propose des durées, et le maraîcher qui valide.

## 2. Vue d'ensemble
```
OTF (API, lecture)  ──►┐
station météo (MQTT) ─►│  pont-otf-ha (Docker, NAS)  ──► MQTT discovery ──► capteurs HA par vanne
HA (historique, REST) ►┘        une fois par nuit + au démarrage
```
- Tourne une fois par nuit (02 h 30, heure de Paris) et au démarrage. Aucun serveur web.
- Garde un petit cache local (`donnees/`) du dernier plan OTF lu avec succès : si OTF ne répond pas, le pont republie le dernier état connu en le marquant `perime`.

## 3. Lecture OTF (reprise du module de lechampdelaurore-boop)
Base : `https://api.ouvretaferme.org/0.1beta/`, en-tête `Authorization: Bearer <OTF_API_TOKEN>`.

Liste blanche (GET uniquement, rien d'autre) :
| Route | Pour quoi |
| --- | --- |
| `/me` | nom et commune de la ferme (contrôle) |
| `/configuration` | saisons disponibles |
| `/zoneList?season=S`, `/plotList?season=S`, `/bedList?season=S` | parcelles, jardins/abris, planches |
| `/plantList` | noms des espèces |
| `/seriesList?season=S&withCultivations=1` | séries et mises en culture (valeur `1`, confirmée le 9/12/2026, voir ci-dessous), pour S−1, S et S+1 |
| `/placeList?season=S` | occupation des planches par les séries, pour S−1, S et S+1 |
| `/actionList` | reconnaître semis et plantation |
| `/taskList?season=S` | semis et plantation (dates réelles) ; interventions « Irrigation » et « Protection » (méthodes, dates), pour S−1, S et S+1 |
| `/actionMethodList` | nom des méthodes de travail : système d'arrosage et paillage (ajoutée à l'étape 4, voir ci-dessous) |

**Trois saisons** (lot 17, E1 ; `docs/PROPOSITION-API-OTF.md`). Une série appartient à une saison mais peut commencer l'année d'avant et finir l'année d'après (`docs/API-OTF-CONSTATS.md` § 7). Le pont lit donc, pour les séries, les emplacements et les interventions, la saison demandée (`OTF_SAISON`) **et** la précédente et la suivante, quand `/configuration` les connaît. Une saison voisine inconnue d'OTF n'est pas une erreur : elle n'est pas lue et le calcul le dit en information. Zones, jardins et planches ne sont lus que pour la saison demandée. Les bornes `bedStartCalculated` et `bedStopCalculated` d'une série se lisent par rapport à **sa** saison. Pour un jour donné, seules comptent les cultures présentes ce jour-là. Une série d'une saison passée sans aucune fin connue (ni récolte, ni fin d'occupation prévue) n'est pas dite finie : elle est « à traiter » et la vanne vide reste « inconnu » (une vivace fait exception seulement si la même espèce se retrouve dans une série de la saison demandée ou d'une suivante : le relais est vu). Une série d'une saison plus éloignée (S±2) n'est pas lue : ses emplacements restent « série inconnue » (« à traiter »).

**Interventions** (lot 17, E4) : `/taskList` est lu avec `season`, une fois par saison lue ; OTF les rattache à la saison de leur série. Une intervention **hors série** n'a pas de saison : elle n'est **pas lue**. C'est voulu : le maraîcher n'en note pas (réponse du 20/12/2026) ; ses arrosages ponctuels de semis se font directement dans le programmateur et sont invisibles pour OTF.

**Séries « surface libre »** (usage `block` d'OTF, lot 17, E2 a) : leur surface n'est pas encore prise en compte (lot 18). Elles ne sont plus silencieuses : une ligne « à traiter » par série en cours ce jour-là, une ligne par vanne touchée, et la vanne vide qui en porte une est « inconnu », jamais 0. Hors de leur période prévue, elles sont comptées en information.

Une lecture complète fait 8 appels fixes (`/me`, `/configuration`, zones, jardins, planches, actions, méthodes, espèces) plus 3 par saison lue (séries, emplacements, interventions), une page par liste : 17 appels pour trois saisons, davantage si une liste dépasse 500 éléments. Le quota du jour reste très loin.

Rythme : 250 ms entre deux départs (4 appels/s) **et 30 appels au plus sur toute fenêtre de 60 s** (limite d'OTF) ; le 31ᵉ appel attend qu'une place se libère. Une lecture complète de plus de 30 appels dure donc jusqu'à environ une minute par tranche de 30. `/me` doit désigner une seule ferme : plusieurs fermes (ou aucune) = lecture refusée, rien n'est rangé.

`withCultivations` : OTF a refusé `true` (400, `withCultivations.check`, 9/12/2026). La documentation officielle (https://ouvretaferme.gitbook.io/ouvretaferme/llms-full.txt, lue le 9/12/2026) type ce paramètre « boolean » sans écrire la valeur : on envoie `1` (constante `VALEUR_AVEC_CULTURES`), **confirmé** par la vérification réelle du 9/12/2026 à 18 h 22 (`/seriesList` passe). Les 10 routes de la liste blanche existent toujours dans cette documentation (API 0.1beta).

`/actionMethodList` (étape 4, 12/12/2026) : page « Méthodes de travail », https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/actions-et-materiel/methodes-de-travail (lue le 12/12/2026). Lecture seule, même clé (`production:read`), un appel de plus par passage. **À confirmer à la première lecture réelle** : la forme des champs `methods` des tâches (identifiants ou objets ; le pont accepte les deux) et le nom des champs de date précise des tâches (`doneDate`, `plannedDate` supposés ; sinon la semaine).

**Limites officielles OTF** (page « Limites et journal des appels », même source, 9/12/2026), comptées par structure, toutes clés confondues : 8 appels/s, 100/min, et un **quota par jour** : 100 (offre Gestion), 500 (sans offre), 2 000 (offre Pilotage). Au-delà : 429 avec le code `rate_limit_second`, `rate_limit_minute` ou `rate_limit_day` et l'en-tête `Retry-After` (secondes) ; le pont affiche le code `rate_limit_day` et `Retry-After`. Nos limites (4/s, 30/min) restent bien dessous : on les garde. Une lecture complète ≈ 20 appels (plus si plusieurs pages). Le compteur du jour repart à zéro à minuit. Le maraîcher peut consulter le journal des appels dans OTF : Données → Intégrations. (Le retour du 9/12 parlait de 60/min et de quotas 100/500/2 000 : la page officielle dit 100/min ; cela ne change rien à nos limites.)

**Repli** : les mises en culture existent aussi en route séparée `GET /seriesCultivationList` (filtres `season`, `series`; https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/plan-de-culture/mises-en-culture, lue le 9/12/2026). **Pas dans la liste blanche** : `withCultivations=1` suffit ; à n'envisager que si ce paramètre changeait encore. Cette page ne donne que des périodes de récolte prévues (pas de dates de semis ni de plantation : les dates réelles viennent de `/taskList`) et **aucun champ de paillage** : le paillage reste dans `config/zones.yaml` (QUESTIONS Q7 confirmée). Depuis l'étape 4, il se lit aussi dans les interventions « Protection » de la série (§ 4).

Pagination, 401 et 429 : reprendre la logique de `vendor/module-otf/lib/adapters/otf/read-client.ts` et `docs/otf-contract.md` en la simplifiant (une seule ferme, pas de base de données). Une lecture partielle ou invalide ne remplace pas le cache.

## 4. Correspondance planches → vannes
Fichier `config/zones.yaml` (modèle : `config/zones.exemple.yaml`), relu par le maraîcher. Pour chaque vanne :
- l'entité HA (`valve.exemple_serre_1`…), le programmateur, le type (`serre`, `plein_champ`, `verger`) ;
- les jardins OTF qu'elle arrose (par nom OTF) ;
- le système d'arrosage par défaut et ses exceptions par planche (goutte-à-goutte, aspersion, micro-aspersion, pendulaire), avec leur intensité en mm/h (mesures de la ferme, fichier privé) ;
- les coefficients de la ferme : K_abri (0,8 par défaut sous serre, réglable 0,6 à 1).

**Système et paillage du jour** (`docs/PROPOSITION-SYSTEMES.md`, validée le 12/12/2026). Ils se notent dans OTF sur la série, par une intervention datée dont la **méthode** dit le système ou le paillage. La table nom de méthode → système ou type de paillage est dans `config/methodes.yaml` (modèle suivi : `config/methodes.exemple.yaml`). Date d'une intervention : date de réalisation, sinon date prévue, sinon lundi de la semaine réalisée, sinon lundi de la semaine prévue.

| Information | Règle pour un jour J et une planche |
| --- | --- |
| Système | 1. reprise (« Reprise aspersion ») commencée depuis moins de 7 jours (réglable) ; 2. sinon la dernière intervention « Irrigation » à système habituel, datée de J ou d'avant ; 3. sinon l'exception de planche de `zones.yaml` ; 4. sinon le système par défaut de la vanne. |
| Paillage | 1. exception de planche de `zones.yaml` (`paillage: true` = plastique, `false` = aucun) ; 2. sinon la dernière pose de paillage de la série datée de J ou d'avant, sauf « Retrait paillage » plus récent ; 3. sinon non paillé. |

Méthode absente de la table, ou deux systèmes sur une même intervention : intervention ignorée (repli) et signalée. Deux séries le même jour sur une planche : système de l'intervention la plus récente ; planche paillée si l'une des deux l'est ; signalé. Une série posée sur des planches paillées et non paillées : rien de plus (choix C du maraîcher, surestimation acceptée). Par vanne : le système qui couvre la plus grande surface cultivée (Q3), la liste des autres, et « en reprise » si une planche l'est.

Une planche OTF non rattachée n'est jamais ignorée en silence : si son jardin porte une série de la saison, il est « à traiter » et ses planches sont comptées dans `pont_otf_planches_orphelines` ; sinon (futur jardin) c'est une simple information.

**Liste des vannes, brouillon et validation (étape 3)**. La liste des vannes (modèle : `config/vannes.exemple.yaml`) propose pour chaque vanne un jardin OTF et un système. `npm run zones:brouillon` la rapproche du plan et écrit `config/zones.yaml`, sans jamais écraser un fichier (sinon `config/zones.brouillon.yaml`, puis `-2`, etc.) ; `npm run zones:valider` vérifie le résultat (code de sortie 1 en cas d'erreur).
- Noms de jardins : comparés à l'identique (espaces compris). Le brouillon propose un « nom proche » (espaces, casse, accents) avec une alerte ; la validation n'accepte que le nom exact.
- Un jardin avec planches ou culture, sans vanne, est une erreur, sauf s'il est déclaré dans `jardins_sans_vanne`.
- Exceptions : `{ jardin, planche, systeme, paillage }` ; `jardin` est facultatif si la vanne n'arrose qu'un jardin.
- Intensité inconnue : `null` (avertissement), jamais 0.

**Planches absentes de `/bedList` (culture sur jardin entier)**. La documentation OTF (pages « Planches » : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/plan-de-la-ferme/planches et « Emplacements » : …/plan-de-culture/emplacements, lues le 9/12/2026) dit que les planches de remplissage, créées par OTF pour une culture posée sur un jardin entier, n'apparaissent pas dans `/bedList`. Chaque emplacement porte `zone`, `plot`, `length`, `width`, `area` (nullables). Règle du pont, pour chaque emplacement (`diagnostiquerEmplacements`) :
- sans série → compté « sans série » ; série absente de `/seriesList` ou d'une autre saison → compté « série inconnue » ;
- série connue et planche présente → cas normal ;
- série connue et planche absente (ou non indiquée) → **culture sur jardin entier**, rattachée au jardin `plot` (doit exister dans `/plotList`, sinon compté « jardin inconnu »), avec sa surface : `area`, sinon `length × width`, sinon **inconnue** (jamais 0 ; une surface inconnue rend le total du jardin inconnu). Hypothèse **à confirmer** : `length` en mètres, `width` en centimètres (comme les planches), donc `length × width / 100`.
- seul un emplacement illisible arrête la lecture.
Une culture sur jardin entier **compte dans le Kc de la vanne du jardin**. Les compteurs sont affichés par `otf:verifier` ; à l'étape 5 ils iront dans un capteur d'alerte, jamais ignorés en silence.

## 5. Kc du jour
Commande : `npm run kc -- AAAA-MM-JJ` (sans date : aujourd'hui). Elle lit le plan (cache ou lecture), `zones.yaml` (faux plan : `config/zones.exemple.yaml`), `especes.yaml` et `methodes.yaml` (sinon leurs exemples), affiche le Kc de chaque vanne, les lignes « à traiter » et les informations ; elle ne publie rien.

- **Espèce → culture de référence** : `config/especes.yaml` (modèle `config/especes.exemple.yaml`) rattache chaque nom d'espèce OTF à une culture de référence du module OTF, ou la déclare engrais vert. Une espèce non rattachée a un Kc **inconnu**, signalé, jamais deviné.
- **Série sans tâche** de semis direct ni de plantation : repli sur les dates prévues par OTF sur la série, `bedStartCalculated` / `bedStopCalculated` (semaine + (année − saison) × 100), signalé. La fin prévue ne sert que sans semaine de récolte ; « plantation » retenu faute de savoir. Aucune date lisible : série ignorée, à traiter. Ces champs ne sont pas documentés par OTF (QUESTIONS Q14).
- **Cultures de référence et stades** : tables CRIIAM Sud (escalier, calendrier) et FAO-56 (trapèze) du module OTF, `vendor/module-otf/drizzle/0023_crop_water_need.sql`, et sa logique de stade (`lib/domain/crop-water/stage.ts`, `kc.ts`), reprises dans `src/repris/`. Jour 0 : lundi de la semaine d'implantation (semis direct ou plantation, réalisée sinon prévue) ; présence jusqu'au dimanche de la dernière semaine de récolte (sinon la culture court). Surcharges, stades déclarés et lissage du module : non repris (aucune saisie de la ferme pour l'instant). Le Kc de Jardins Pentus (`vendor/moteur`) n'est pas utilisé.
- **Engrais vert** : pas de Kc dans la FAO-56 (tableau 12 : aucune ligne engrais vert, vérifié le 12/12/2026) ; le module le traite comme un état de surface. Règle de la ferme : Kc = `kc_engrais_vert` (0,7) pendant `jours_engrais_vert` (21) jours après semis, jour 0 compté (lundi de la semaine de semis) ; ensuite la planche **sort du calcul** de la vanne, comme une planche vide, et est comptée à part (nombre et surface). Les deux valeurs sont dans `config/especes.yaml`, **coefficients de ferme à confirmer, aucune source** ; si l'une est `null`, Kc inconnu et signalé. En cas de sécheresse, ajustement à la main par le maraîcher.
- **Basilic et persil** (`src/kc/cultures-projet.ts`) : Kc pleine saison / fin de Pereira et al. (2021), « Standard single and basal crop coefficients for vegetable crops, an update of FAO56 crop water requirements approach », Agricultural Water Management 243:106196, tableau 9 : basilic récolte unique 1,00 / 0,95, récoltes multiples 1,00 / 0,50, persil 1,00 / 0,90. **À confirmer** : Kc de départ 0,7 (valeur des petits légumes, FAO-56 tableau 12 ; l'article n'en propose pas) et durées des stades 25/40/45/15 j, celles du céleri par analogie (aucune source).
- **Par planche** : Kc du stade de la culture en place, × facteur de paillage (ci-dessous). Planche vide ce jour-là : non comptée (Q2). Deux cultures le même jour sur une planche : le plus grand des Kc (on ne sous-estime pas le besoin), signalé ; si l'un est inconnu, le Kc de la planche est inconnu.
- **Culture sur jardin entier** (§ 4) : une « planche » de plus, de la surface de l'emplacement, dans la vanne du jardin.
- **Par vanne** : Kc = Σ(Kc planche × surface) / Σ surface des planches cultivées. **Inconnu** si une planche cultivée a un Kc ou une surface inconnus ; on donne alors à côté le Kc de la surface connue et la part inconnue, à titre d'information. On publie aussi la part cultivée (surface cultivée / surface des planches de la vanne) et la culture principale (plus grande surface).
- **Serre** : K_abri (`coefficients.k_abri`, 0,8 par défaut, CRIIAM via le module) n'entre **pas** dans le Kc : il est donné à côté et s'applique à l'ETM (§ 6).
- **Vergers** : `kc_fixe` et `surface_m2` de `zones.yaml` (pas dans OTF).
- **Paillage** : facteur sur le Kc, par type, **seulement s'il est sourcé**. Source : FAO-56, chapitre 10 « ETc under various management practices », « Effects of surface mulches », https://www.fao.org/4/X0490E/x0490e0g.htm (lu le 12/12/2026).
  - plastique (bâche d'ensilage comprise, plastique opaque) : « the Kc values decrease by an average of 10-30% » ; le module OTF retient la plus petite baisse, Kc × 0,9 (`coefficients.paillage_plastique`) ;
  - organique (paille) : la FAO-56 donne une méthode (évaporation réduite d'environ 5 % par 10 % de sol couvert, appliquée à la part évaporation du Kc), qui demande le taux de couverture et le Kcb : pas de facteur unique → **inconnu**, aucune réduction, signalé ;
  - toile tissée : aucune source trouvée (la FAO-56 n'en parle pas) → **inconnu**, aucune réduction, signalé.
- **Système du jour** : calculé et exposé par vanne (§ 4) ; il ne change pas le Kc. « En reprise » est exposé, sans coefficient (à revoir à l'étape 6 avec une source).

## 6. Bilan du sol (lot 23, session 6d, réalisée)
Détail et raisons : `docs/PROPOSITION-6.md` § 2, modifié par la décision FA (relecture le dimanche, pas chaque nuit).
- **Moteur** : `suivre()` du moteur hydrique commun v0.3.0, copié dans `src/repris/moteur/` (origine, licence PolyForm Shield 1.0.0, empreintes SHA-256 dans `ORIGINE.json`, vérifiées par un test ; deux prénoms d'auteurs remplacés par leur pseudo, rien d'autre). Jeu `JEU_OTF` (journalier, jour inconnu = inconnu, % du plein conservé), seule la part de pluie prévue prend `part_pluie_prevue` de `config/solem.yaml` (projection, session 7). Une unité = une vanne.
- **Quand** : le dimanche avec le plan de 18 h, le mercredi avec le plan de 7 h (depuis le lot 24 : besoin version 2), à chaque appui sur « Recalculer le plan », et avec `npm run plan` ; **toujours avant le plan** ; jamais la nuit. À la main : `npm run bilan` (`-- --a-blanc` ; en dev `-- --date=AAAA-MM-JJ` avec les fausses sources). Chaque calcul **relit les 7 jours d'avant** et les ajoute au journal.
- **Jour du moteur** : ETM = ET0 × K_abri × Kc (hors moteur, mêmes règles qu'au § 6 bis : ET0 de 0 à 15 mm/j, « aucune culture » certain = 0, Kc inconnu = inconnu) ; ET0 et pluie passées d'Open-Meteo (`past_days=7` de la même requête que le plan : aucun appel de plus ; la station de la ferme viendra plus tard) ; sous serre `abri: true`, pluie non lue ; sol en RU fixe : `theta_u_mm_m = RU`, `zr_m = 1`, `p_tableau = part_facile`, `plancher_mm = RU`.
- **Arrosages** : historique des `valve.*` de `zones.yaml` dans HA, `GET /api/history/period/<début>` seulement (liste blanche ci-dessous). Intervalle ouvert (`open`, `opening`, `closing`) → mm = durée × intensité du système de la vanne ce jour-là, coupé à minuit (heure de Paris). **Eau inconnue** (jamais 0) : vanne ouverte plus de `ouverture_max_min` (programme de `solem.yaml`, sinon `config/sol.yaml`), indisponible pendant l'arrosage ou à l'heure d'un départ déclaré, **indisponible (`unavailable`/`unknown`) plus de `indisponible_max_min` cumulées dans la journée même hors départ** (lot 24 : jour inconnu ; au plus, 0 mm connu), intensité `null`, vanne absente de l'historique, historique non lu (jeton absent ou refusé, HA injoignable).
- **Historique de HA, liste blanche** : `GET <HA_URL>/api/history/period/<instant UTC>` avec seulement `filter_entity_id` (entités `valve.*`), `end_time`, `minimal_response`, `no_attributes` ; un appel par calcul ; aucune redirection ; délai 20 s ; aucun autre appel à HA. Jeton `HA_JETON` de `.env` (utilisateur HA **non administrateur**, créé par le maraîcher), en en-tête `Authorization: Bearer`, jamais affiché ni écrit. `SOURCE_HA_HISTORIQUE=faux` (défaut) lit `exemples/ha-historique-faux/history.json` (inventé) ; en prod, une source « faux » refuse le bilan (le plan continue).
- **Journal** : `donnees/bilan/<sources>/jours/AAAA-MM-JJ.json` (un dossier par jeu de sources OTF, météo, historique : jamais de faux mêlé au vrai) : ET0, pluie, Kc, K_abri, système, intensité, arrosages, sources. Une relecture remplace une valeur seulement par une valeur connue. Le bilan est recalculé à chaque fois depuis le journal, du début du suivi à la veille. **Un jour absent du journal est inconnu** (jamais « aucun arrosage »), et le reste jusqu'à un remplissage (jour d'apports ≥ Dmax).
- **`config/sol.yaml`** (privé ; modèle `config/sol.exemple.yaml`) : `reserve_utile_mm` (jardin : serres et plein champ ; verger), `part_facile`, `cible_part_raw`, `ouverture_max_min`, `indisponible_max_min` (optionnel, 120 min si absent), `debut_suivi`. Vide : date du premier calcul, retenue dans `donnees/bilan/<sources>/debut-suivi.json`. Départ : **sol plein** au matin du début du suivi (hypothèse dite dans les attributs). Avec le vrai plan, `config/sol.yaml` est obligatoire (jamais le modèle). Absent ou invalide : bilan en erreur, le plan continue.
- **Publié** : par vanne `sensor.pont_otf_<v>_manque` (mm, Dr au soir de la veille, 0 = sol plein) et `sensor.pont_otf_<v>_remplissage` (%, `pct_plein` du moteur), sujet `…/bilan/<v>`, retenus, `expire_after` 8 jours. Attributs : `soir_du`, `ru_mm`, `raw_mm` (p × RU), `cible_mm` (`cible_part_raw` × RAW), `source_pluie`, `jours_inconnus` (sur 7 jours), `raison_inconnu` (code du moteur, date, détail du pont), `hypothese_depart`, `debut_suivi`, `drainage_7j_mm`, `eau_perdue_7j_mm`, `arrosage_7j_mm`, `pluie_7j_mm`, `etm_7j_mm`, `historique_ha`, `calcule_le`, `erreur`. Inconnu : `null` (« inconnu » dans HA). Le pont garde le dernier bilan publié (`donnees/bilan/publie-<env>.json`) et le republie après un redémarrage de HA s'il a moins de 8 jours.
- **Le plan utilise le bilan** depuis le lot 24 (version 2, `methode: bilan`, § 6 bis).

## 6 bis. Plan de la semaine (lot 19 ; version 2 avec le bilan du sol depuis le lot 24)
- **Quand** : le dimanche à 18 h 00 (lundi → dimanche suivants) et le mercredi à 7 h 00 (mercredi → dimanche), heure de Paris, dans la boucle ; à la main : `npm run plan` (`-- --a-blanc`, `-- --mercredi`, en dev `-- --date=AAAA-MM-JJ` avec la fausse météo). Le passage de 02 h 30 ne change pas. Le calcul de la boucle prend le plan OTF gardé par ce passage : **aucun appel à OTF**.
- **Météo** : Open-Meteo, **liste blanche** d'une seule adresse : `GET https://api.open-meteo.com/v1/forecast` avec `daily=et0_fao_evapotranspiration,precipitation_sum`, `timezone=Europe/Paris`, `past_days=7`, `forecast_days=8` ; sans clé ni compte ; une requête par calcul (deux par semaine) ; aucune redirection suivie. Coordonnées `METEO_LATITUDE` / `METEO_LONGITUDE` de `.env`, arrondies à 0,01°, jamais affichées. `SOURCE_METEO=faux` (défaut) lit `exemples/meteo-faux/forecast.json` (inventé). En prod, `SOURCE_METEO=faux` est refusé.
- **Par vanne et par jour** : ETM = ET0 × K_abri × Kc (Kc du jour de l'étape 4 ; « aucune culture » certain : 0 ; Kc inconnu : inconnu). ET0 hors de 0 à 15 mm/j : inconnue (bornes du moteur commun). Pluie utile prévue = pluie prévue × `part_pluie_prevue` (0,5), 0 sous serre (formule `pluieUtilePrevue` du moteur, jeu OTF sans interception).
- **Besoin** (version 1, `methode: brut`) = max(0 ; Σ ETM − Σ pluie utile) sur les jours visés ; un jour inconnu rend le besoin inconnu. Toujours calculé et publié (`besoin_brut_mm`), pour comparer.
- **Besoin version 2** (lot 24, `methode: bilan`, le plan de la boucle, du bouton et de `npm run plan`) = max(0 ; Dr_départ + Σ ETM − Σ pluie utile − cible), cible = `cible_part_raw` × RAW (`config/sol.yaml`). Dr_départ : le manque du bilan du même jour (soir de la veille), projeté avec le moteur commun jusqu'à la veille du premier jour visé (le dimanche du calcul de 18 h ; rien le mercredi), ETM et pluie prévue, **sans arrosage compté** (côté prudent). Plus d'un jour à projeter ainsi (bouton « Recalculer » du lundi au samedi pour la semaine suivante) : manque de départ inconnu (relecture du lot 24). Manque de départ inconnu (bilan inconnu, en erreur, d'un autre jour) : **pas de proposition** (`manque_inconnu`, `raison_manque`), la version 1 publiée pour information. « Aucune culture » certain toute la période : 0 min, comme en version 1.
- **Vérification** (version 2, vanne proposée) : la période rejouée par `suivre()` avec les arrosages proposés (durée × intensité à chaque départ déclaré, `nature: 'proposed'`) : `manque_prevu_mm` (chaque soir), `manque_max_prevu_mm`, `jours_au_dela_raw`, `drainage_prevu_mm`, `plan_juste`. Un manque prévu au-delà de la RAW : alerte « plan juste » ; le plan ne change pas tout seul.
- **Durée par départ** = besoin / (intensité × départs) × 60, arrondie à la minute. Besoin 0, même avec des cultures, ou vanne sans culture certaine tous les jours visés : **0 min** (lot 20, HA ; alerte si cultures). Besoin > 0 : au moins `minutes_min`, au plus `minutes_max` (alerte « besoin non couvert »). Intensité : système du premier jour visé (Q3).
- **`config/solem.yaml`** (privé ; modèle `config/solem.exemple.yaml`) : vanne → interrupteur, programme (nom exact), station ; départs déclarés (heures ; jours `tous`, `{ tous_les: N, depuis: date }` ou jours de la semaine) ; plancher, plafond ; `observation_seulement` ; réglages `part_pluie_prevue` et seuils du mercredi. Validé par le pont ; une erreur = pas de plan, le reste continue.
- **Pas de proposition** (station non citée, Solem garde sa durée) : Kc, ET0 ou pluie inconnus un jour visé, intensité inconnue, vanne absente de `solem.yaml`, programme sans heure de départ, jours d'arrosage inconnus, aucun départ dans la période. Vergers : observation (besoin publié, aucune durée).
- **Mercredi** (FB) : version 2 : le nouveau besoin des jours restants (manque de mardi soir) comparé à ce que les durées du plan du dimanche apportent sur ces jours (durée × intensité × départs ; attribut `besoin_dimanche_mm`) ; version 1 : besoin des jours restants comparé à celui des mêmes jours dans le plan du dimanche (`donnees/plan-dimanche.json`, mêmes sources) ; `a_proposer` vrai si une vanne proposée a un écart > `ecart_pct` % **et** ≥ `ecart_mm` mm (20 % et 3 mm). Sans plan du dimanche de la même semaine : rien à proposer.
- **Publié** (retenu, `expire_after` 5 jours) : `sensor.pont_otf_plan_semaine` (état : stations proposées ; attributs : `type`, `semaine`, `debut`, `fin`, `calcule_le`, `methode` (`bilan` ou `brut`), `meteo` [`et0_mm`, `pluie_mm`, `pluie_utile_mm` : cumuls des jours visés en plein air, `null` si un jour est inconnu], `envois` [`interrupteur`, `programme`, `durations`, `besoins_mm` (besoin par station, mêmes clés), `remplissages_pct` et `manques_mm` (sol au départ par station, version 2 ; vides en version 1), `start_times` vide], `observation`, `sans_proposition`, `alertes`, `resume`, `a_proposer`, `reference`, `erreur`) ; par vanne `…_besoin_semaine` (mm) et `…_duree_proposee` (min), sujet `…/plan/<v>`. Plan en erreur : `stations` inconnu, aucun envoi, `erreur` dit pourquoi. Aucun plan encore calculé : le capteur est annoncé après le premier passage, « inconnu », sans envoi (lot 21, IB). Le pont écrit aussi `donnees/plan-<type>.json`, et `donnees/plan-publie-<env>.json` (le dernier publié).
- **Le pont ne fait rien d'autre** : aucun appel à HA (seule exception : le GET de l'historique des vannes pour le bilan du sol, § 6), aucun service `solem_irrigation.*` ; HA décide et envoie après « Valider » (package `docs/ha/plan_semaine.exemple.yaml`, guide `docs/ha/PLAN-SEMAINE.md`, à blanc par défaut).
- **Bouton** `button.pont_otf_recalculer_plan` (lot 20, HC) : `<racine>/recalculer_plan`, charge `PRESS`, message retenu ignoré. Il relance le calcul et la publication du plan (et, depuis le lot 23, du bilan du sol, § 6), rien d'autre : le mercredi les jours restants, un autre jour la semaine suivante ; plan OTF gardé, une requête Open-Meteo. Pris dans la minute, jamais pendant une autre tâche. Publié par la boucle seulement (`npm run surveiller`), pas à blanc. Du lundi au mercredi, un recalcul de type dimanche ne remplace pas `donnees/plan-dimanche.json` de la semaine en cours.

## 7. Ce que HA reçoit (MQTT discovery)
Préfixe discovery `homeassistant/`, appareil « Pont OTF », un groupe d'entités par vanne `<v>` :
| Entité | Unité | Étape |
| --- | --- | --- |
| `sensor.pont_otf_<v>_kc` | — | 5 |
| `sensor.pont_otf_<v>_culture_principale` | texte | 5 |
| `sensor.pont_otf_<v>_culture_kc_max` (attributs `kc`, `surface_m2`) | texte | 5 |
| `sensor.pont_otf_<v>_part_cultivee` | % | 5 |
| `sensor.pont_otf_<v>_manque` (attributs : § 6) | mm | 6d |
| `sensor.pont_otf_<v>_remplissage` | % | 6d |
| `sensor.pont_otf_<v>_besoin_semaine` | mm | 6b (version 1), 7 (bilan) |
| `sensor.pont_otf_<v>_duree_proposee` | min | 6b |
| `sensor.pont_otf_plan_semaine` (attributs : § 6 bis) | stations | 6b |
| `button.pont_otf_recalculer_plan` (§ 6 bis) | — | 6c |
| `sensor.pont_otf_etat` (dernière lecture, `ok`/`perime`/`erreur`) | texte | 5 |
`expire_after` de 36 h sur tout (5 jours pour le plan de la semaine, recalculé deux fois par semaine ; 8 jours pour le bilan du sol, relu le dimanche) : un pont arrêté se voit dans HA.

**Étape 5 (réalisée)**.
- Environnement `PONT_ENV` : `dev` (défaut) publie sous `pont-otf-dev/`, appareil « Pont OTF (dev) », entités `sensor.pont_otf_dev_…` ; `prod` sous `pont-otf/`, « Pont OTF », `sensor.pont_otf_…`. `<v>` est le nom de la vanne sans `valve.`.
- Sujets : discovery `homeassistant/sensor/<nœud>/<objet>/config` ; états `…/etat`, `…/alertes`, `…/planches_orphelines`, `…/vanne/<v>` (JSON). Aucun autre sujet ne passe (`sujetPermis`), sauf ceux du plan et la discovery du bouton (§ 6 bis). `retain` : discovery et état du pont seulement.
- `culture_kc_max` : la culture (espèce) au Kc le plus haut ce jour, celle qui compte pour l'arrosage. Kc paillage compris, surface de toute l'espèce sur la vanne ; égalité : la plus grande surface, puis l'ordre alphabétique. Verger : `verger`. Sans culture : `aucune` (Kc 0, 0 m²). Kc d'une culture présente inconnu : inconnu. `culture_principale` reste la plus grande surface.
- Capteurs en plus : `pont_otf_alertes` (nombre de lignes **à traiter** ; attributs : `a_traiter`, `informations`, espèces sans Kc, analogies, paillages sans facteur, méthodes inconnues, jardins sans vanne, planches hors plan, saison à vérifier, compteurs d'emplacements) et `pont_otf_planches_orphelines`.
- Attribut `situation` d'une vanne : `ok`, `aucune_culture` (rien à arroser : `kc` publié 0, part cultivée 0 %) ou `kc_inconnu`. Une valeur inconnue apparaît « inconnu » dans HA, jamais 0. `aucune_culture` n'est dit que si c'est certain (aucune série sans date ou inconnue chez la vanne, aucun emplacement au jardin introuvable, jour dans la saison lue).
- `ok` : OTF lu à ce passage (ou, au démarrage, plan de moins de 20 h) ; `perime` : lecture échouée, dernier plan lu republié ; `erreur` : ni l'un ni l'autre, `zones.yaml` en erreur (aucun Kc publié), ou boucle qui abandonne la lecture (les Kc du dernier plan restent publiés). Un jardin sans vanne n'empêche pas de publier (planches orphelines signalées).
- Passage au démarrage puis à 02 h 30 (heure de Paris ; 03 h 30 la nuit du passage à l'heure d'été). Après un 401, plus aucun essai tant que le pont n'est pas relancé.
- Boucle (étape 8) : au démarrage, plan de moins de 20 h repris sans appel à OTF ; 100 appels au plus sur 23 h ; panne passagère d'OTF : 2 nouveaux essais à 30 min ; en prod, broker injoignable : nouvel envoi toutes les 15 min pendant 90 min au moins, et jusqu'à 04 h 00. Une vanne sortie de `zones.yaml` a sa discovery vidée (liste des vannes publiées dans `donnees/`).
- Commandes : `npm start` (un passage ; `-- --a-blanc` sans envoi ; en dev `-- --date=AAAA-MM-JJ`), `npm run surveiller`, `npm run plan` (plan de la semaine, § 6 bis), `npm run ha:retirer` (dev seulement : retire les capteurs de dev, plan compris).
- **Redémarrage de HA** (lot 21, IB) : le pont écoute deux sujets, celui du bouton et `homeassistant/status` (jamais écrit). À « online » (non retenu), ou quand sa connexion au broker revient, il republie discovery et états du dernier passage (moins de 25 h : republier relance les 36 h d'`expire_after`) et le dernier plan publié (moins de 5 jours), dans la minute, ou après la tâche en cours. Rien n'est relu ni recalculé : `calcule_le` garde sa vraie date. Boucle seulement.
- Sujets du plan (lot 19) : `…/plan_semaine` et `…/plan/<v>`, retenus (HA vérifie `calcule_le`). Sujets du bilan du sol (lot 23) : `…/bilan/<v>`, retenus.

## 8. Confidentialité et plan de sortie
- Vraies données uniquement sur le NAS. Le cache `donnees/` est du JSON lisible.
- Si le pont s'arrête : HA et les Solem continuent sans lui (Smart Irrigation reprend son coefficient fixe). Rien à migrer.
