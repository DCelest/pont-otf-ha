# API-OTF-CONSTATS : ce que dit le code d'Ouvre ta ferme, ce que fait le pont

Lot 16 (20/12/2026). **Lecture seule.** Rien n'a été corrigé : les écarts sont dans `docs/PROPOSITION-API-OTF.md`.

## Méthode et licence
- Code lu : dépôt public d'OTF (licence AGPL-3.0), cloné **hors de ce dépôt** (dossier voisin `otf-source`), au commit **152b3aad8e4d5907f050ab6483934f9f3d9163d2** (export du 16/12/2026). Clone superficiel. Rien n'a été lancé ni installé.
- **Aucun code d'OTF n'entre dans ce dépôt** : ni copie, ni traduction, ni extrait. Ce fichier ne contient que des chemins de fichiers d'OTF (relatifs à la racine de leur dépôt, avec le numéro de ligne vu à ce commit) et des constats écrits avec nos mots. Les noms de champs et de routes de l'API sont le contrat public, pas du code.
- Aucun appel à OTF, au broker, à Home Assistant ni au NAS. Aucune donnée de la ferme lue.
- Les lignes citées valent pour ce commit : elles bougeront.

## Résumé en 8 lignes
| # | Point | Verdict |
| --- | --- | --- |
| 1 | Champs de date, Q14 | **Levée** : formats confirmés. Deux petits écarts (E5, E6 du PROPOSITION). |
| 2 | `methods`, `/actionMethodList` | **Confirmé** : identifiants. Aucun écart. |
| 3 | `withCultivations` | **Confirmé** : `1` accepté, `true` refusé. Repli confirmé. |
| 4 | Pagination | **Confirmé** par `count`. Le code `hydra` du pont ne sert à rien. Dont un écart : `/taskList` lit toutes les saisons (E4). |
| 5 | Limites | Chiffres de notre SPEC **périmés**, nos plafonds restent sûrs (E8). |
| 6 | Portées de la clé | `production:read` suffit pour tout sauf `/me` et `/configuration`, qui exigent `general:read`, plus large que nécessaire (E9). |
| 7 | Saison, Q15 | **Toujours ouverte, et confirmée** : OTF lui-même lit trois saisons (E1). |
| 8 | Jardin entier, `area`, `alleyWidth` | Logique du pont confirmée. Deux écarts : séries « surface libre » ignorées (E2), planche partiellement occupée (E3). |

## 1. Champs de date des tâches (Q14)
- **Code OTF** : l'API des interventions expose `plannedWeek`, `plannedDate`, `doneWeek`, `doneDate` (`crop/series/api/Task_0_1beta.a.php:302`). Types : semaine en texte `AAAA-Www` (même fichier de modèle, `crop/series/module/Task.m.php:81` et `:85`), date en texte `AAAA-MM-JJ` ou vide (`:82`, `:86`). Statut : `todo` ou `done` (`:14-15`).
- Quand l'utilisateur note une réalisation, soit il donne un jour (alors `doneDate` et `doneWeek` sont remplis), soit seulement une semaine (alors `doneDate` reste **vide**) : `crop/series/module/Task.e.php:480-490`.
- Bornes d'une série, `bedStartCalculated` et `bedStopCalculated` : numéro de semaine, plus 100 par année après la saison, moins 100 par année avant. `CONTEXTE-IA.md:143` donne trois exemples (20 → semaine 20 de la saison ; 113 → semaine 13 de l'année suivante ; −65 → semaine 35 de l'année précédente). Le calcul est dans `crop/series/lib/Series.l.php:2107-2108`. Il est refait seulement quand une intervention de semis direct, de plantation, de récolte ou de travail du sol change (`:2085-2095`).
- Les interventions d'une série peuvent tomber de l'année avant à l'année après sa saison (`crop/series/module/Task.e.php:441` et `:508` : écart d'au plus 1 an).
- **Pont** : `src/kc/cultures.ts:40-45` (`semainePrevue`) décode bien ces entiers, y compris les négatifs. `src/kc/methodes.ts:69-74` lit `doneDate`, `plannedDate`, puis les semaines.
- **Écart** : (a) la borne de début vient aussi du travail du sol, donc peut précéder la plantation ; le pont la traite comme une plantation (**E5**). (b) Pour une intervention faite sans jour précis, le pont préfère `plannedDate` à `doneWeek` (**E6**).
- Récoltes prévues : une culture peut avoir ses récoltes prévues **par semaine** (`harvestWeeksExpected`) ou **par mois** (`harvestMonthsExpected`, avec `harvestPeriodExpected` qui dit lequel) ; OTF, pour afficher la frise, retombe sur les mois quand la liste de semaines est vide (`crop/series/module/Cultivation.e.php:491-497`, `Cultivation.m.php:104`). Le pont ne lit que les semaines (`src/kc/cultures.ts:85-86`) : **E12**.
- **Q14 : levée.** Noms et formats des champs confirmés.

## 2. Champ `methods` et `/actionMethodList`
- **Code OTF** : dans une intervention, `methods` est une liste d'identifiants de méthodes (`crop/series/module/Task.m.php:65`, liste JSON ; les relations sont partout exportées en simple identifiant : `framework/core/Api.php:2610-2650`). `/actionMethodList` rend `id`, `name`, `action` (`production/work/api/Method_0_1beta.a.php:21`) : **une méthode appartient à une seule action**. `/actionList` rend aussi la liste des identifiants de méthodes de chaque action (`production/work/api/Action_0_1beta.a.php:21` et `:24`) et le champ `fqn` (`'semis-direct'`, `'plantation'`, `'recolte'`… définis dans `main/Lime.s.php:886-891`).
- **Pont** : `src/kc/methodes.ts:84-125` traduit les identifiants en noms par `/actionMethodList`, accepte aussi des objets, tient compte de l'action. `src/kc/cultures.ts:52-53` reconnaît `semis-direct` et `plantation`.
- **Écart** : aucun. Le « à confirmer » de SPEC § 3 sur la forme de `methods` est **levé**.

## 3. `withCultivations` et le repli
- **Code OTF** : paramètre facultatif de `/seriesList`, filtre de type booléen (`crop/series/api/Series_0_1beta.a.php:23`). Valeurs lues comme vraies ou fausses : vrai, faux, 1, 0, `"1"`, `"0"`, chaîne vide (`framework/core/Filter.php:12`) ; le texte `"true"` est **refusé**, ce qui explique le 400 du 9/12. Avec le paramètre, chaque série porte sa liste `cultivations` (`Series_0_1beta.a.php:333`, `:341`, `:514-518`).
- Champs d'une mise en culture lus par le pont : `plant`, `harvestWeeks`, `harvestWeeksExpected`, `id` : tous exposés (`crop/series/api/Cultivation_0_1beta.a.php:39-48`).
- Repli : la route `/seriesCultivationList` existe (filtres `season`, `series`) : `Cultivation_0_1beta.a.php:14-17`.
- **Pont** : `src/otf/client.ts:20-24` envoie `1`. **Écart : aucun.** Le « à confirmer » est **levé**.
- Les 11 routes de notre liste blanche existent toutes dans le code d'OTF.

## 4. Pagination et routes
- **Code OTF** : une liste rend `count` (total, sans tenir compte de la page) et `list` ; `start` commence à 1 (défaut 1), `limit` vaut 100 par défaut, 500 au plus ; tri par identifiant croissant : `framework/core/Api.php:1516-1550`. `limit=0` ne rend que `count`. Il existe aussi `afterId` et `ids`. **Il n'y a pas de `hydra:next` ni de `hydra:member`** : ce format n'existe pas chez OTF. Texte officiel : `CONTEXTE-IA.md:142`.
- Particularités par route : `/placeList` **exige** `season` (`crop/series/api/Place_0_1beta.a.php:26`) ; `/bedList` et `/plotList` exigent `season` (leur filtre garde les objets dont la plage de saisons contient la saison : `production/map/lib/Season.l.php:26-32`) ; `/seriesList` et `/taskList` l'acceptent en option (`Series_0_1beta.a.php:22`, `Task_0_1beta.a.php:17`) ; `/plantList`, `/actionList`, `/actionMethodList` n'en ont pas. `/me` et `/configuration` rendent un seul objet, pas une liste.
- Les planches « de remplissage » (celles qui portent une culture posée sur un jardin ou une parcelle entière) sont **écartées** de `/bedList` : `production/map/api/Bed_0_1beta.a.php:60-68`.
- **Pont** : `src/otf/client.ts:113-130` envoie `start` et `limit=500`, s'arrête sur `count`. Il marche pour la bonne raison (`count`). Les branches `hydra:*` (`client.ts:256`, `:272`, `src/otf/lecture.ts:71`, `:86`) ne servent à rien. `/taskList` est lu **sans saison** (`src/otf/lecture.ts:45`).
- **Écart** : **E4** (`/taskList` sans filtre), **E10** (code mort, tri stable seulement par `start`).

## 5. Limites d'appels et erreurs
- **Code OTF** : par structure, toutes clés confondues : 8 par seconde, 200 par minute, 500 par jour par défaut (`framework/api/Api.s.php:10-12`). Le plafond du jour dépend de l'offre de la structure (`main/Lime.s.php:853-860` ; le tableau des offres est dans un paquet **absent** du dépôt public). Le texte officiel du dépôt (`CONTEXTE-IA.md:146`) dit : **500 avec l'offre Gestion, 5 000 avec Pilotage**. En test, minute et jour valent dix fois plus (`main/Lime.s.php:323`).
- Comptage : les appels refusés pour dépassement ne sont pas comptés (`framework/api/lib/RateLimit.l.php:75-90`). Un appel avec une clé valide compte avant même la vérification de la portée (`framework/core/Api.php:100`).
- Réponses : **429**, code `rate_limit_second` (en-tête `Retry-After: 1` par défaut, `Api.php:2371`), `rate_limit_minute` (**60** s, `RateLimit.l.php:83`), `rate_limit_day` (secondes restantes jusqu'à minuit, `:87`), et `rate_limit_authentication` (trop d'échecs d'authentification depuis l'adresse, `Api.php:81`). **401** `invalid_token` (`Api.php:309`, `:953`). **403** `scope_not_allowed` (`:982`) ou `scope_not_open`. `CONTEXTE-IA.md:145` : tester le `code`, jamais le `message`.
- **Pont** : 30 appels sur 60 s, 250 ms entre deux départs, pause 1 s puis abandon sur 429, pas de nouvel essai sur 401 (`src/otf/client.ts:132-200`, `:246`) ; 100 appels sur 23 h pour la boucle. Il cherche le texte `rate_limit_day` dans le corps de l'erreur.
- **Écart** : notre SPEC § 3 dit 100/min, 100/jour (Gestion), 500 (sans offre), 2 000 (Pilotage) : **périmé** (**E8**). Nos plafonds restent très en dessous : **aucun risque de quota**.

## 6. Portées de la clé
- **Code OTF** : un seul droit par domaine à l'écran des clés (`CONTEXTE-IA.md:130`) ; les droits plus fins existent mais sont réservés à OAuth2. Un droit de domaine ouvre tous les usages de ce domaine (`framework/api/Api.s.php:497-511`). Routes de la liste blanche : `/me` et `/configuration` → usage `general.structure` ; zones, jardins, planches → `production.parcel` ; espèces → `production.library` ; séries, mises en culture, emplacements → `production.crops` ; actions, méthodes, interventions → `production.tasks` (champ `scopeUsage` de chaque fichier d'API, ex. `production/map/api/Bed_0_1beta.a.php:6-7`).
- Donc `production:read` couvre neuf routes sur onze ; `/me` et `/configuration` demandent `general:read` (`CONTEXTE-IA.md:135`), qui couvre aussi l'équipe, les RH, les notes et les webhooks (`framework/api/Api.s.php:67-88`) : bien plus que nous n'avons besoin.
- Aucune route d'écriture n'est appelée par le pont (liste blanche en GET). Une clé en lecture seule ne peut rien modifier.
- La clé dure un an et n'est affichée qu'une fois (`CONTEXTE-IA.md:129`), ce qui confirme l'échéance de QUESTIONS Q10.
- **Écart** : **E9** (clé plus large que nécessaire à cause de `/me` et `/configuration`). Aussi : `/me` rend **un seul** objet (la structure de la clé : `base/structure/api/Structure_0_1beta.a.php:11-14`) : le contrôle « une seule ferme » du pont (`src/otf/lecture.ts:67-79`) ne peut pas se déclencher.

## 7. Saison et cultures d'automne (Q15)
- **Code OTF** : une série a une seule saison (un entier). Ses interventions peuvent se faire de l'année d'avant à l'année d'après (`Task.e.php:441`, `:508`). À la création, `startYear` vaut 0 ou −1 : la série peut commencer **l'année d'avant sa saison** (`crop/series/api/Series_0_1beta.a.php:39-40` ; `CONTEXTE-IA.md:78` : « une série peut commencer l'automne d'avant »). Une vivace a une série par saison, copiée chaque année (`crop/series/lib/Series.l.php:1085-1106`).
- OTF lui-même, pour dessiner une scène de planches, lit les emplacements de **trois saisons** (précédente, courante, suivante) et garde les séries voisines qui occupent déjà ou encore la planche cette année-là (`crop/series/lib/Series.l.php:2152-2161`).
- `/placeList` exige la saison ; `/taskList` rattache chaque intervention à la saison de sa série (`Task_0_1beta.a.php:600`).
- **Pont** : une seule saison lue (`src/otf/lecture.ts:37-45`, `src/kc/cultures.ts:57`).
- **Écart** : **E1**. Q15 reste **ouverte**, et le code d'OTF **confirme le risque** : une culture plantée en automne 2026 pour la saison 2027 est rangée en saison 2027 et reste invisible.

## 8. Culture sur jardin entier, `area`, `alleyWidth`
- **Jardin entier** : OTF crée, pour chaque jardin et pour chaque parcelle, une planche « de remplissage » cachée (`production/map/lib/Plot.l.php:142`, `:173`). Une culture posée sur un jardin entier est donc une ligne de `/placeList` dont la planche **n'est pas dans** `/bedList` : c'est exactement le critère du pont (`src/otf/lecture.ts:167`). Confirmé. Le jardin de remplissage d'une parcelle entière (`zoneFill`) **n'a pas de nom propre** (`production/map/module/Plot.m.php:61`, nom facultatif ; `production/map/lib/NoteTarget.l.php:36-38`).
- **Unités** : planche et emplacement : `length` en mètres, `width` en centimètres, `area` en m² = longueur × largeur / 100 (`production/map/lib/Bed.l.php:460` ; `crop/series/lib/Place.l.php:321`). Hypothèse du pont (SPEC § 4) **confirmée**.
- **`area`** d'une planche : minimum 0,01 (`production/map/module/Bed.m.php:63`) ; elle n'est pas facultative. `area` d'un emplacement peut être vide (`crop/series/module/Place.m.php:60`). `alleyWidth` : facultatif, en centimètres, minimum 1 (`Bed.m.php:62`). Le pont n'utilise pas `alleyWidth` ; or l'`area` d'un **emplacement de série** inclut le chemin (largeur + chemin) alors que celle de la planche ne l'inclut pas (`Place.l.php:258`, `:321`).
- **Surface libre** : une série peut être d'usage « planche » ou « bloc » (`crop/series/module/Series.m.php:10-11`) ; une série « bloc » (culture sur surface libre) occupe une **surface** d'une planche (`Place.l.php:262-270`). Une série n'occupe souvent qu'une **partie** d'une planche : sa longueur (`Place.l.php:243-258`).
- **Pont** : `src/kc/cultures.ts:57` écarte les séries « bloc » ; `src/kc/cultures.ts:143-156` (`surfacePlanche`) prend la surface de la planche entière.
- **Écart** : **E2** (séries « bloc » ignorées sans le dire), **E3** (planche entière comptée), **E7** (nom du jardin de remplissage), **E11** (`area` à 0).

## Ce que ce fichier ne dit pas
- Les plafonds par offre ne sont pas dans le dépôt public : seul `CONTEXTE-IA.md` les donne.
- Le comportement réel sur la ferme n'a pas été vérifié (aucun appel). Les écarts E1 à E3 dépendent de ce que la ferme a saisi dans OTF : à mesurer par `npm run otf:verifier` quand le maraîcher le décidera (voir PROPOSITION).
