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
| `/seriesList?season=S&withCultivations=1` | séries et mises en culture (valeur `1`, confirmée le 9/12/2026, voir ci-dessous) |
| `/placeList?season=S` | occupation des planches par les séries |
| `/actionList`, `/taskList` | reconnaître semis et plantation (dates réelles) |

Rythme : 250 ms entre deux départs (4 appels/s) **et 30 appels au plus sur toute fenêtre de 60 s** (limite d'OTF) ; le 31ᵉ appel attend qu'une place se libère. Une lecture complète de plus de 30 appels dure donc jusqu'à environ une minute par tranche de 30. `/me` doit désigner une seule ferme : plusieurs fermes (ou aucune) = lecture refusée, rien n'est rangé.

`withCultivations` : OTF a refusé `true` (400, `withCultivations.check`, 9/12/2026). La documentation officielle (https://ouvretaferme.gitbook.io/ouvretaferme/llms-full.txt, lue le 9/12/2026) type ce paramètre « boolean » sans écrire la valeur : on envoie `1` (constante `VALEUR_AVEC_CULTURES`), **confirmé** par la vérification réelle du 9/12/2026 à 18 h 22 (`/seriesList` passe). Les 10 routes de la liste blanche existent toujours dans cette documentation (API 0.1beta).

**Limites officielles OTF** (page « Limites et journal des appels », même source, 9/12/2026), comptées par structure, toutes clés confondues : 8 appels/s, 100/min, et un **quota par jour** : 100 (offre Gestion), 500 (sans offre), 2 000 (offre Pilotage). Au-delà : 429 avec le code `rate_limit_second`, `rate_limit_minute` ou `rate_limit_day` et l'en-tête `Retry-After` (secondes) ; le pont affiche le code `rate_limit_day` et `Retry-After`. Nos limites (4/s, 30/min) restent bien dessous : on les garde. Une lecture complète ≈ 20 appels (plus si plusieurs pages). Le compteur du jour repart à zéro à minuit. Le maraîcher peut consulter le journal des appels dans OTF : Données → Intégrations. (Le retour du 9/12 parlait de 60/min et de quotas 100/500/2 000 : la page officielle dit 100/min ; cela ne change rien à nos limites.)

**Repli** : les mises en culture existent aussi en route séparée `GET /seriesCultivationList` (filtres `season`, `series`; https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/plan-de-culture/mises-en-culture, lue le 9/12/2026). **Pas dans la liste blanche** : `withCultivations=1` suffit ; à n'envisager que si ce paramètre changeait encore. Cette page ne donne que des périodes de récolte prévues (pas de dates de semis ni de plantation : les dates réelles viennent de `/taskList`) et **aucun champ de paillage** : le paillage reste dans `config/zones.yaml` (QUESTIONS Q7 confirmée).

Pagination, 401 et 429 : reprendre la logique de `vendor/module-otf/lib/adapters/otf/read-client.ts` et `docs/otf-contract.md` en la simplifiant (une seule ferme, pas de base de données). Une lecture partielle ou invalide ne remplace pas le cache.

## 4. Correspondance planches → vannes
Fichier `config/zones.yaml` (modèle : `config/zones.exemple.yaml`), relu par le maraîcher. Pour chaque vanne :
- l'entité HA (`valve.exemple_serre_1`…), le programmateur, le type (`serre`, `plein_champ`, `verger`) ;
- les jardins OTF qu'elle arrose (par nom OTF) ;
- le système d'arrosage par défaut et ses exceptions par planche (goutte-à-goutte, aspersion, micro-aspersion, pendulaire), avec leur intensité en mm/h (mesures de la ferme, fichier privé) ;
- les coefficients de la ferme : K_abri (0,8 par défaut sous serre, réglable 0,6 à 1).

Une planche OTF non rattachée est listée dans un capteur d'alerte `pont_otf_planches_orphelines`, jamais ignorée en silence.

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
- **Par planche** : Kc du stade de chaque culture en place ce jour-là (tables CRIIAM / FAO-56 du module OTF, `vendor/module-otf/drizzle/0023_crop_water_need.sql` et la logique de `lib/domain/crop-water/`; Kc de Jardins Pentus dans `vendor/moteur/banc/donnees/kc-stades-tlaloc.json` en second choix). Paillage plastique : Kc × 0,9 si renseigné.
- **Par vanne** : Kc pondéré par la surface des planches cultivées ; on publie aussi la part de surface cultivée. Planche vide : voir `docs/QUESTIONS.md` Q2.
- **Espèce sans Kc connu** : Kc inconnu pour cette planche, signalé (capteur d'alerte), jamais remplacé par une valeur inventée.
- Vergers (zones de verger) : pas dans OTF a priori → Kc fixe de `config/zones.yaml` (valeur propre à la ferme).

## 6. Moteur hydrique (étape 6)
`suivre(entree, jeu)` de `vendor/moteur/dist/moteur-hydrique.mjs` (v0.3.0), une unité = une vanne, jeu `JEU_OTF` (journalier) au départ.
- ETM du jour = ET0 × K_abri × Kc vanne. ET0 : capteurs HA `sensor.exemple_et0_exterieur` / `sensor.exemple_et0_serre` (déjà calculés par Smart Irrigation), sinon Open-Meteo.
- Pluie : station de la ferme (MQTT `<station>/meteo/state`, champ `rain_total`, cumul depuis toujours : pluie du jour = différence entre deux jours civils, heure de Paris ; `null` = inconnue, jamais 0), `abri: true` sous serre.
- Sol : argile limoneuse, `theta_u_mm_m` et profondeur de racines dans `config/sol.yaml` (valeurs à sourcer, voir QUESTIONS Q4).
- Arrosages : historique HA des vannes (ouverture → fermeture) × intensité mm/h du système.

## 7. Ce que HA reçoit (MQTT discovery)
Préfixe discovery `homeassistant/`, appareil « Pont OTF », un groupe d'entités par vanne `<v>` :
| Entité | Unité | Étape |
| --- | --- | --- |
| `sensor.pont_otf_<v>_kc` | — | 5 |
| `sensor.pont_otf_<v>_culture_principale` | texte | 5 |
| `sensor.pont_otf_<v>_part_cultivee` | % | 5 |
| `sensor.pont_otf_<v>_manque` | mm | 6 |
| `sensor.pont_otf_<v>_remplissage` | % | 6 |
| `sensor.pont_otf_<v>_besoin_semaine` | mm | 7 |
| `sensor.pont_otf_<v>_duree_proposee` | min | 7 |
| `sensor.pont_otf_etat` (dernière lecture, `ok`/`perime`/`erreur`) | texte | 5 |
`expire_after` de 36 h sur tout : un pont arrêté se voit dans HA.

## 8. Confidentialité et plan de sortie
- Vraies données uniquement sur le NAS. Le cache `donnees/` est du JSON lisible.
- Si le pont s'arrête : HA et les Solem continuent sans lui (Smart Irrigation reprend son coefficient fixe). Rien à migrer.
