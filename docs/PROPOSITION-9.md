# PROPOSITION-9 : tout régler sans toucher un fichier

22/12/2026, lot 30. **Proposition, sans code. À valider par le maraîcher.** Suite de `docs/PROPOSITION-8.md`. Tout exemple est inventé (faux plan).
But : un maraîcher qui reprend le projet installe, règle et corrige tout depuis un écran, téléphone compris.

## 0. En bref
- Aujourd'hui, les réglages de la semaine sont déjà dans Home Assistant (HA). Le reste (vannes, programmes, sol, espèces, secrets) est dans 5 fichiers et `.env`.
- **Recommandation** : une page « Réglages » servie par le pont et affichée **dans** HA, avec un assistant au premier démarrage. Le pont devient une **application HA** (ex-« add-on ») : HA s'occupe de la connexion, de l'accès à distance et de la sauvegarde.
- Les entités actuelles restent pour les gestes de tous les jours. Page et entités modifient **la même valeur**.
- Pour qui n'a pas HA OS : la même page, avec le conteneur actuel et un mot de passe.
- Les fichiers YAML ne disparaissent pas : ils deviennent la **sauvegarde** et la porte de sortie.
- 9 sessions, dont 4 avec relecture. Le pont ne commande toujours aucune vanne.

## 1. Inventaire

### 1.1 Combien
Le modèle fourni (4 vannes, 3 programmes) contient déjà 145 valeurs : `solem` 62, `zones` 54, `methodes` 12, `especes` 10, `sol` 7. S'y ajoutent les 13 lignes de `.env`. Le nombre grandit avec les vannes, les programmes et les espèces.

### 1.2 Par fréquence de changement
« HA » : déjà réglable par une entité (0.11.0).

**Une fois, à l'installation** (puis quand le matériel change)

| Réglage | Où | HA | Erreur possible |
| --- | --- | --- | --- |
| Jeton OTF | `.env` `OTF_API_TOKEN` | non | pas de plan |
| Broker : adresse, nom, mot de passe | `.env` `MQTT_*` | non | rien n'arrive dans HA |
| Adresse et jeton de HA | `.env` `HA_URL`, `HA_JETON` | non | bilan du sol inconnu |
| Position de la ferme | `.env` `METEO_LATITUDE`, `METEO_LONGITUDE` | non | mauvaise météo, **sans que cela se voie** |
| Vrai ou faux plan, environnement | `.env` `SOURCE_*`, `PONT_ENV` | non | données inventées |
| Vannes : entité, programmateur, type, jardins OTF | `zones: vannes` | non | **eau comptée au mauvais endroit** |
| Jardins sans vanne | `zones: jardins_sans_vanne` | non | alerte |
| Programmes : interrupteur, nom exact, stations, capteur | `solem: programmes` | non | **durée envoyée à la mauvaise vanne** |
| Intensités par système et par vanne, débits par planche | `zones: systemes`, `intensites`, `debits_l_h` | non | **toutes les durées fausses** |
| Verger : `kc_fixe`, `surface_m2` | `zones` | non | durée fausse |
| Verger : surface des lignes | `zones: surface_lignes_m2` | oui | durée fausse |
| Sol : réserve, part facile, cible | `sol` | non | arrosages trop rares ou trop fréquents |
| Sol : infiltration, eau en surface | `solem: frequence` | non | flaques |
| Seuils de vanne figée ou indisponible, début du suivi | `sol`, `ouverture_max_min` | non | jours « inconnus » |
| Qui choisit les jours (`choix_jours`), enchaînement actif | `solem` | non | change toute la méthode |
| Espèces → culture de référence | `especes: especes` | non | Kc inconnu (signalé) |
| Méthodes OTF → système, paillage | `methodes` | non | système non reconnu (signalé) |
| Coefficients `k_abri`, `paillage_plastique`, `kc_engrais_vert`, `jours_engrais_vert` | `zones`, `especes` | non | besoin décalé |

**Par saison**

| Réglage | Où | HA |
| --- | --- | --- |
| Saison OTF | `.env` `OTF_SAISON` | non |
| Type d'arrosage, par programme | `zones: systeme` | oui |
| Type d'arrosage, par vanne ou par planche | `zones: systeme`, `exceptions` | non |
| Paillage d'une planche | `zones: exceptions` | non |
| Espèces nouvelles | `especes` | non |
| Programmes en observation ou exclus | `solem` | non |
| Ordre des programmes, chaîne de nuit | `solem: enchainement` | ordre oui ; ajouter ou retirer un programme non |
| Heures et jours déclarés (`departs`) | `solem` | non |
| Écart max par système | `solem: frequence` | oui |
| Dose min et max par système | `solem: frequence` | non |
| Levée : durée | `zones: semis_direct` | oui |
| Levée : système, lieux, excès permis | `zones: semis_direct` | non |
| Engrais verts arrosés | `zones` | oui |
| Part de pluie prévue, seuils du mercredi | `solem: reglages` | non |
| Durée min, marges entre programmes | `solem` | non |

**Par semaine**

| Réglage | HA |
| --- | --- |
| Heures de jour et de nuit, heure limite | oui |
| Jours interdits, plage interdite | oui |
| Durée max par programme | oui |
| Levée forcée ou coupée à la main, par vanne (`semis_direct`) | non |

**Constat** : la semaine est presque couverte. La saison l'est à moitié. L'installation ne l'est pas du tout, et c'est là que les erreurs coûtent le plus.

### 1.3 Ce qui n'est dans aucun réglage
- Écrit dans le code : passage à 02 h 30, calcul le dimanche à 18 h et le mercredi à 7 h.
- Écrit dans le package HA : envoi des propositions (dimanche 20 h, mercredi 7 h), rappel du lundi 9 h, **nom du téléphone à prévenir**.
- Écrit à la main dans le tableau de bord : la liste des programmes et des réglages.
- Ces heures se tiennent : en changer une seule casse la proposition.

## 2. Comparaison

### 2.1 Les quatre manières

**A. Entités MQTT natives**, comme au lot 29.
- Types utiles : `number`, `select`, `switch`, `time`, `text`. HA 2026.5 pour `time` [1].
- Un texte est limité à **255 caractères** [2]. Pas de type « liste » ni « tableau » : chaque case devient une entité.
- Ajouter une vanne, chercher une espèce parmi des dizaines, voir deux lignes ensemble : impossible ou pénible.
- Aucun secret ne doit y passer.

**B. Page web du pont, port ouvert, affichée par un tableau de bord « page web ».**
- HA sait afficher une page dans un tableau de bord [3].
- Limite écrite dans la doc : **pas de page en HTTP si HA est ouvert en HTTPS** [4].
- C'est le téléphone qui ouvre la page, pas HA : hors réseau, il doit aussi joindre la machine du pont.
- HA ne protège pas la page. Il faut un mot de passe à nous, et ouvrir un port (aujourd'hui : aucun).

**C. La même page, le pont étant une application HA (« ingress »).**
- HA affiche la page **et vérifie la connexion** : pas de second mot de passe, pas de port ouvert [5].
- Même adresse que HA : à distance, si HA s'ouvre, la page s'ouvre. Pas de souci de HTTPS.
- La page n'accepte que le Supervisor, qui lui dit quel utilisateur est là [5]. Le menu peut être réservé aux administrateurs (c'est le défaut) [6].
- Le broker déclaré dans HA est donné tout seul : adresse, nom et mot de passe MQTT n'ont plus à être saisis [7].
- Le dossier de données entre dans la sauvegarde de l'application [8].
- Limite : **HA OS seulement**. Pas possible avec HA en simple conteneur [9].

**D. Intégration HA personnalisée, avec ses formulaires (« config flow »).**
- Formulaires natifs, réglables après coup ; chaque vanne peut être un sous-élément qu'on ajoute, change et retire [10]. Une liste de lignes est possible dans un formulaire [11].
- Pas de vue d'ensemble ni d'aperçu du résultat : une suite de formulaires.
- À écrire **en Python**, à l'intérieur de HA. Le pont est en TypeScript : deux programmes à tenir, et un échange entre eux.
- S'installe par le Marketplace de HA ; contenu ni testé ni soutenu par le projet HA ; redémarrage de HA à chaque mise à jour [12].

**L'assistant d'installation** n'est pas une cinquième manière : c'est un mode de B, C ou D. En A, il est impossible.

### 2.2 En chiffres
Les gestes (téléphone en main, HA ouvert), les parts et les sessions sont **mes estimations**, pas des mesures.

| | A. Entités | B. Page, port ouvert | C. Page dans HA | D. Intégration |
| --- | --- | --- | --- | --- |
| Part des réglages du § 1.2 possible | environ la moitié | tous, sauf secrets | tous | tous |
| Changer l'heure limite | 3 gestes | 5 | 5 | 6 |
| Mettre 3 planches en goutte-à-goutte | pas prévu | 7 | 7 | 15 et plus |
| Ajouter une vanne et sa station | impossible | 10 | 10 | 12, en 2 formulaires |
| Entités en plus dans HA | des dizaines à des centaines | 0 | 0 | 0 |
| Mots de passe à saisir | tous dans `.env` | tous, **plus un** | 2 jetons (OTF, HA) | 1 ou 2 |
| Port ouvert | 0 | 1 | 0 | 0 |
| Marche à distance | oui | seulement si la machine du pont est joignable | oui | oui |
| Marche sans HA OS | oui | oui | non | oui |
| Langages à entretenir | 1 | 1 | 1 | 2 |
| Effort (sessions) | 3 | 8 | 8, et 9 avec B en secours | 12 et plus |
| Risque principal | illisible | page mal protégée | déménagement du pont | HA change, l'intégration casse |

### 2.3 Lecture
- A est le meilleur pour **un** chiffre, le pire pour une liste.
- D est le plus « HA », mais double l'entretien. Un maraîcher qui reprend le projet hériterait de deux programmes.
- B et C sont **la même page**. Seule change la porte d'entrée.

## 3. Recommandation
**C, avec A gardé pour la semaine, et B en secours pour qui n'a pas HA OS.**

| Fréquence | Où l'on règle |
| --- | --- |
| Semaine | entités HA actuelles, tableau de bord ; aussi dans la page |
| Saison | la page |
| Installation | l'assistant (première ouverture), puis la page |
| Secrets | formulaire « Configuration » de l'application HA ; **jamais dans la page** |

Règles de conception :
1. **Une seule valeur par réglage.** Aujourd'hui il y en a deux (fichier, puis HA devant). La page et l'entité écriront au même endroit. « Revenir au fichier » devient « Revenir à une version d'avant ».
2. **Choisir, ne pas taper.** Jardins, planches et espèces viennent d'OTF ; vannes, interrupteurs et noms de programmes viennent de HA.
3. **Brouillon, contrôle, puis enregistrer.** Les contrôles sont ceux d'aujourd'hui (`validerZones`, `validerSolem`, `validerSol`, `lireEspeces`, `lireMethodes`). Une erreur : rien n'est enregistré, l'ancien réglage sert.
4. **Montrer l'effet avant.** « Jardin Sureau 1 : 14 min → 41 min par arrosage. »
5. **Dire d'où vient un chiffre** : mesuré, source citée, ou valeur prudente à confirmer. Une valeur inconnue reste inconnue, jamais 0.
6. **Trois niveaux** : l'essentiel visible ; « Plus de réglages » replié ; « Expert » (coefficients, seuils) avec un avertissement.
7. **Rien ne part vers Solem.** « Valider » reste dans la notification.

### Le point sensible : dire où va l'eau
PROPOSITION-8 laissait vannes, stations et intensités dans les fichiers, car une erreur y est grave et peu visible. Les ouvrir demande quatre protections :
- un écran de relecture en toutes lettres avant d'enregistrer (« la station 2 du Programmateur B arrose Sureau 1 à 4 ») ;
- le plan en attente devient périmé : « Valider » le refuse, comme pour une nouvelle interdiction (lot 29, 8d) ;
- **retour au mode à blanc imposé** par HA tant que le maraîcher n'a pas confirmé un premier plan avec les nouvelles vannes ;
- un essai conseillé, à la main dans l'appli Solem : ouvrir la station, voir quel jardin est mouillé, cocher « vu sur place ».

### Ce que je ne recommande pas
- `homeassistant_api: true` : cet accès facile rend l'application **administrateur de HA** [13]. Garder le jeton d'un utilisateur non administrateur, en lecture.
- Écrire dans le dossier de configuration de HA pour poser le package : trop de pouvoir pour un confort.

### Ce qui restera un fichier
Le package HA et le tableau de bord sont encore à déposer à la main, **une fois**. La page les produira avec les bons noms (téléphone, programmes) : on télécharge et on dépose, sans rien modifier.

## 4. Maquettes (largeur téléphone)
`›` ouvre, `▾` choisit dans une liste, `≡` se glisse (avec des flèches ↑ ↓ en plus, pour le téléphone).

### 4.1 Accueil
```
┌──────────────────────────────────────┐
│ Pont OTF · Réglages                  │
│ ● Tout est réglé    Mode : À BLANC   │
├──────────────────────────────────────┤
│ ⚠ 1 à vérifier                       │
│   Aspersion : débit pas mesuré     › │
├──────────────────────────────────────┤
│ Cette semaine   heures, interdits  › │
│ Vannes et zones 4 vannes           › │
│ Programmes      3, dont 1 la nuit  › │
│ Types d'arrosage 5                 › │
│ Sol             80 mm / 160 mm     › │
│ Cultures        7 espèces, 1 sans Kc›│
│ Saison          2027               › │
├──────────────────────────────────────┤
│ Versions et sauvegarde             › │
└──────────────────────────────────────┘
```

### 4.2 Vannes et zones
```
┌──────────────────────────────────────┐
│ ‹ Vannes et zones          + Ajouter │
├──────────────────────────────────────┤
│ PROGRAMMATEUR A                      │
│  1 · Serre 1    Érable 1-4, Frêne 1-4│
│      Pendulaire · 14 mm/h          › │
│ PROGRAMMATEUR B                      │
│  1 · Champ 1    Sureau, Genêt      › │
│      Aspersion · 8 mm/h              │
│  2 · Champ 2    Bruyère 4 (vide)   › │
│  5 · Verger 1   40 m² de lignes    › │
├──────────────────────────────────────┤
│ Jardins sans vanne : 3             › │
└──────────────────────────────────────┘

┌──────────────────────────────────────┐
│ ‹ Champ 1                            │
│ Vanne (HA)   [ exemple_champ_1    ▾] │
│ Arrose       [ Sureau 1-4, Genêt 1-4]│
│ Type         [ Aspersion          ▾] │
│ Débit        (•) comme le type  8    │
│              ( ) mesuré ici [    ]   │
│ Levée        [ Automatique        ▾] │
│                                      │
│ PLANCHES À PART                      │
│ Sureau 1 · pl. 5  Micro-aspersion  › │
│ [ + Choisir des planches ]           │
│                                      │
│ Effet : 22 min → 22 min (inchangé)   │
│ [ Annuler ]            [ Vérifier ]  │
└──────────────────────────────────────┘
```
« Choisir des planches » : une grille de cases à cocher, puis **un seul** choix de type et de paillage pour toutes.

### 4.3 Programmes et ordre
```
┌──────────────────────────────────────┐
│ ‹ Programmes et ordre                │
│ Les jours : (•) le pont  ( ) moi     │
├──────────────────────────────────────┤
│ LE JOUR   début 09:00  fin max 20:00 │
│ ≡ 1  A · Programme A   max 40 min  › │
│ ≡ 2  B · Programme A   max 40 min  › │
│ Pause entre deux : 2 min             │
├──────────────────────────────────────┤
│ LA NUIT   22:00 → 05:30              │
│ ≡ 1  B · Programme B   max 240 min › │
├──────────────────────────────────────┤
│ JAMAIS TOUCHÉS : aucun               │
├──────────────────────────────────────┤
│ Journée la plus longue : 1 h 22      │
│ Fin à 10:22 · tient avant 20:00  ✓   │
│                       [ Vérifier ]   │
└──────────────────────────────────────┘
```
L'ordre s'enregistre **d'un coup** : plus d'état « incomplet » entre deux gestes.

### 4.4 Types d'arrosage
```
┌──────────────────────────────────────┐
│ ‹ Types d'arrosage                   │
│              débit     au plus tous  │
│ Pendulaire   14 mm/h   les 2 jours › │
│ Aspersion    8 mm/h ⚠  les 3 jours › │
│ Micro-asp.   25 mm/h   les 3 jours › │
├──────────────────────────────────────┤
│ ASPERSION                            │
│ Débit   [ 8   ] mm/h   pas mesuré    │
│ [ M'aider à mesurer ]                │
│   Litres dans la minute [      ]     │
│   ou mm dans un pot en [ 15 ] min    │
│ ▸ Plus : dose min 5 mm, dose max     │
│   calculée                           │
└──────────────────────────────────────┘
```

### 4.5 Sol
```
┌──────────────────────────────────────┐
│ ‹ Sol                                │
│ Ma terre   [ Limon argileux       ▾] │
│ Jardins : réserve d'eau  [ 80  ] mm  │
│ Vergers : réserve d'eau  [ 160 ] mm  │
│   Valeur FAO-56, à confirmer         │
│ Vitesse d'absorption     [ 7,5 ] mm/h│
│                                      │
│ On arrose quand il manque 20 mm      │
│ ▸ Expert : part facile, cible,       │
│   flaques, vanne figée               │
└──────────────────────────────────────┘
```
« Ma terre » propose des valeurs avec leur source ; aucune n'est posée sans l'accord du maraîcher.

### 4.6 Saison et cultures
```
┌──────────────────────────────────────┐
│ ‹ Saison                             │
│ Saison OTF     [ 2027             ▾] │
│ Changer pour la saison suivante    › │
│                                      │
│ SERRES  aujourd'hui : Pendulaire     │
│ [ Passer en micro-aspersion... ]     │
│                                      │
│ LEVÉE DES SEMIS DIRECTS              │
│ Micro-aspersion pendant [ 14 ] jours │
│ Où : [x] plein champ  [ ] serres     │
│ Eau en trop permise     [ 20 ] %     │
│ Engrais verts arrosés   [ non ]      │
├──────────────────────────────────────┤
│ CULTURES SANS KC (1)                 │
│ Plante-sans-Kc    [ choisir       ▾] │
│   Courge : comme « Potiron »  (à     │
│   valider)                         › │
└──────────────────────────────────────┘
```

### 4.7 Vérifier avant d'enregistrer
```
┌──────────────────────────────────────┐
│ Vérifier                             │
│ 2 changements                        │
│ • Champ 1 : Aspersion → Micro-asp.   │
│     durée 22 min → 7 min             │
│ • Champ 2 : station 2 → station 3    │
│     ⚠ change où va l'eau             │
│                                      │
│ Après cela :                         │
│ • le plan proposé ne vaut plus       │
│ • retour au mode À BLANC             │
│ Rien n'est envoyé à Solem.           │
│ [ Annuler ]         [ Enregistrer ]  │
└──────────────────────────────────────┘
```

### 4.8 Assistant (première ouverture)
```
1/7 Où prendre les données ?  Essai (faux plan) / Ma ferme
2/7 Connexions      OTF ✓   MQTT ✓   Home Assistant ✓   Météo ✓
2b  Où est la ferme ? position de HA proposée, à confirmer
3/7 Mes vannes      18 trouvées : cocher celles du jardin
4/7 Qui arrose quoi ?  un jardin OTF par ligne, vanne à choisir
5/7 Types et débits    « je ne sais pas » est permis (pas de durée)
6/7 Programmes Solem   lus dans HA : cocher, puis ranger
7/7 Relecture, premier calcul, à blanc
```
On peut s'arrêter et reprendre. Reprise d'une ferme déjà réglée : « Importer une sauvegarde » saute aux étapes 2 et 7.

## 5. Comment ça marche
- **Un seul endroit** : `donnees/config/`, avec **les mêmes fichiers YAML** qu'aujourd'hui. Les contrôles, le calcul et les exemples restent valables. Rien de nouveau à apprendre pour en sortir.
- **Chaque enregistrement** crée une version datée (qui, quand, quoi). Les 50 dernières sont gardées.
- **Serveur** : le module HTTP de Node, sans bibliothèque de plus. Page en HTML simple, sans rien charger d'Internet.
- **Deux portes, choisies au démarrage** :
  - application HA : n'accepte que le Supervisor ; refuse une demande sans utilisateur ;
  - conteneur seul : éteinte par défaut ; mot de passe obligatoire, tentatives limitées, réseau local seulement.
- **Lire les vannes** : un `GET /api/states` de plus [14], avec le jeton non administrateur. Il renvoie tout ce que l'utilisateur peut lire : le pont ne garde que `valve.*`, les interrupteurs et les capteurs des programmateurs, et n'écrit rien d'autre sur le disque.
- **À écrire dans `CLAUDE.md` et `SPEC.md` si c'est validé** : le pont sert une page (il n'ouvrait aucun port) ; la config vit dans `donnees/config/` ; une route HA de plus en lecture. La règle 1 ne bouge pas.

## 6. Migration, sauvegarde, sortie

### Passer des fichiers à la page, sans perte
1. Au premier démarrage, le pont **copie** `config/*.yaml` dans `donnees/config/`, puis y pose les réglages faits dans HA (`reglages-*.json`).
2. Il calcule la config avant et après, et les compare. **Une seule différence : il s'arrête et garde l'ancienne méthode**, en le disant.
3. Les originaux ne sont ni modifiés ni effacés. Les commentaires restent dans ces originaux.
4. `config/` n'est plus lu ensuite. S'il change : une alerte propose de l'importer, jamais tout seul.

### Passer du conteneur à l'application HA
1. Ancien pont : « Exporter » (réglages **et** journal du sol, sans secret).
2. **Arrêter** l'ancien pont.
3. Installer l'application, saisir les 2 jetons, « Importer ».
4. Mêmes identifiants : les entités, le package et le tableau de bord ne changent pas.
5. Retour : arrêter l'application, relancer le conteneur, qui n'a pas été modifié.

Deux ponts allumés ensemble publieraient l'un par-dessus l'autre : le second doit le détecter, refuser de publier et le dire.

### Sauvegarde
- Application HA : ses données sont dans la sauvegarde de HA [8]. **Les jetons aussi** : garder ces sauvegardes privées, avec une copie hors de la machine.
- Bouton « Exporter » : un fichier avec les YAML, les réglages et le journal du sol, **sans aucun secret**.
- Rappel dans l'accueil si aucun export depuis 3 mois.

### Plan de sortie
- L'export contient les YAML **au format d'aujourd'hui**. Remis dans `config/`, ils font marcher la version 0.11.0.
- Un test le garantit : exporter, relire avec les contrôles des fichiers, obtenir le même plan.
- Page en panne : le pont continue de calculer avec les derniers réglages, et les entités HA marchent toujours.

## 7. Découpage

| Session | Contenu | Touche l'envoi | Relecture |
| --- | --- | --- | --- |
| **9a** | Socle : `donnees/config/`, migration comparée, versions, export et import en ligne de commande. Une seule valeur par réglage | non | **oui** |
| **9b** | Page en **lecture seule** (accueil et tous les écrans), application HA, essai réel sur téléphone et à distance | non | **oui** (sécurité) |
| **9c** | Écrans simples : semaine, types et débits, sol, saison. « Vérifier », effet avant et après | non | non |
| **9d** | Vannes, zones, planches, jardins sans vanne. Plan périmé et retour à blanc (repris de 9e). Reporté : lecture des vannes dans HA | **oui** (des refus de plus) | **oui** |
| **9e** | Programmes, stations, ordre, nuit. Plan périmé et retour à blanc après un changement de vannes | **oui** (des refus de plus) | **oui** |
| **9f** | Cultures et méthodes OTF : recherche, analogies à valider | non | non |
| **9g** | Assistant, avec le faux plan puis avec une ferme vide | non | non |
| **9h** | Package et tableau de bord produits par la page ; heures de calcul et de proposition réglées ensemble ; téléphone choisi dans la page | **oui** (package) | **oui** |
| **9i** | Conteneur seul avec mot de passe, guide d'installation, essai par quelqu'un qui ne connaît pas le projet | non | non |

- **Arrêt possible après chaque session** : le pont marche à chaque étape.
- **9b avant les écrans** : si la page ne marche pas bien dans HA sur le téléphone, on le sait avant d'avoir tout écrit. On choisit alors B.
- **Avant 9a** : la mise en service de la 0.11.0 et la semaine à blanc. Sinon, en cas d'écart, on ne saura pas si c'est le calcul ou le nouveau rangement.
- 9i peut attendre qu'une autre ferme le demande.

## 8. Risques

| Risque | Parade |
| --- | --- |
| Une vanne reliée au mauvais jardin | choix dans une liste, relecture en toutes lettres, retour à blanc (§ 3) |
| Deux ponts allumés | détection au démarrage ; ordre des étapes dans le guide |
| Réglage perdu à la migration | copie, comparaison avant et après, arrêt au premier écart |
| Page ouverte à quelqu'un du réseau | application HA : la connexion de HA ; conteneur : éteinte par défaut, mot de passe |
| Tout utilisateur de HA change les vannes | menu réservé aux administrateurs, et contrôle de l'utilisateur dans le pont |
| Page et entité changées en même temps | la page dit « changé depuis », et recharge |
| La machine de HA porte aussi le pont | conteneur limité à 128 Mo aujourd'hui ; à mesurer en 9b |
| HA en panne : le pont aussi | déjà vrai en pratique : le pont n'affiche et n'envoie rien sans HA |
| Une application installée sans dépôt public se reconstruit sur la machine de HA [6] | mesurer en 9b ; sinon image publiée par le maraîcher |
| Champ « mot de passe » d'une application : HA compare son empreinte à une base publique de mots de passe volés [15] | c'est l'empreinte, pas le jeton ; à dire dans le guide |
| Trop de réglages : on se perd | trois niveaux, valeurs de départ sourcées, « à vérifier » en tête |
| L'écran grossit, le projet devient lourd | aucune bibliothèque d'affichage ; mêmes contrôles que les fichiers |

## 9. Questions au maraîcher

| N° | Question | Réponse par défaut |
| --- | --- | --- |
| 1 | Une page « Réglages » dans HA, avec les entités gardées pour la semaine ? | oui |
| 2 | Le pont déménage dans HA (application), à la place du conteneur ? | oui, après un essai réussi en 9b |
| 3 | Pouvoir changer aussi vannes, stations et débits dans la page ? | oui, avec relecture et retour à blanc |
| 4 | Qui peut ouvrir la page ? | les administrateurs de HA seulement |
| 5 | Les jetons (OTF, HA) se saisissent où ? | dans le formulaire de l'application HA, par le maraîcher, jamais dans la page |
| 6 | Le pont peut-il lire la liste des entités de HA pour proposer les vannes ? | oui, en lecture, avec le jeton non administrateur |
| 7 | Garder le conteneur seul pour les fermes sans HA OS ? | oui, mais en dernier (9i) |
| 8 | Heures de calcul et de proposition réglables ? | oui, ensemble, en 9h |
| 9 | Commencer quand ? | après la mise en service de la 0.11.0 et une semaine à blanc |
| 10 | S'arrêter à une étape utile ? | oui : après 9e, tout ce qui touche l'eau est réglable |

## 10. Sources
Documentation de Home Assistant, lue sur le web le 22/12/2026 (lecture seule).
1. `home-assistant.io/integrations/time.mqtt` (depuis HA 2026.5), `number.mqtt`, `select.mqtt`
2. `home-assistant.io/integrations/text.mqtt` : « max », 255 au plus
3. `home-assistant.io/dashboards/dashboards` : « Webpage dashboard »
4. `home-assistant.io/dashboards/iframe` : HTTP dans HTTPS refusé
5. `contributors.home-assistant.io/apps/guides/ingress` : connexion, en-têtes de l'utilisateur, aucun port
6. `contributors.home-assistant.io/apps/reference/configuration` : `panel_admin` (oui par défaut), `image` (absente : construite sur la machine)
7. `contributors.home-assistant.io/apps/guides/services-discovery` : service `mqtt`
8. `contributors.home-assistant.io/apps/how-apps-work` : dossier `/data`, sauvegardes
9. `home-assistant.io/apps` : HA OS seulement
10. `contributors.home-assistant.io/core/integrations/subentries`, `reauth-reconfigure`, `options-flow`
11. `home-assistant.io/docs/blueprint/selectors` : sélecteur « object », `fields` et `multiple`
12. `home-assistant.io/integrations/marketplace`
13. `contributors.home-assistant.io/apps/guides/communication` : « your app acts as an administrator »
14. `contributors.home-assistant.io/core/internals/rest-api` : `GET /api/states`
15. `contributors.home-assistant.io/apps/guides/options` : contrôle des valeurs « password »

Code du pont : `src/reglages/`, `src/zones/valider.ts`, `src/plan/solem.ts`, `src/sol/config.ts`, `src/publication/boucle.ts`, `compose.yaml`, `.env.exemple`.
Pas vérifié : la page dans l'application HA du téléphone (à faire en 9b), le nombre de gestes, la mémoire prise sur la machine de HA.
