# CLAUDE.md : pont-otf-ha

Règles permanentes. Lis ce fichier puis `PROGRESS.md` au début de chaque session.

## Le projet en une phrase
Un petit service Node/TypeScript qui lit le plan de culture d'Ouvre ta ferme (OTF), calcule chaque jour le Kc puis le besoin en eau de chaque vanne Solem de la ferme, et publie ces chiffres dans Home Assistant (HA) par MQTT. **Il ne commande jamais une vanne.** Détail : `docs/SPEC.md`. Étapes : `docs/PLAN.md`.

## Qui fait quoi
- **Le maraîcher** (pas informaticien) décide, teste, tape lui-même toute commande `sudo` ou tout mot de passe, dans un terminal à part.
- **La conversation de conception** (claude.ai) conçoit et prépare les messages de session.
- **Toi, Claude Code**, tu codes, testes, commites et tiens `PROGRESS.md` à jour.

## Langue et ton
Réponds en français, phrases courtes, mots simples. À la fin de chaque session : ce que le maraîcher doit vérifier, en 3 à 6 points.

## Rythme
- Une étape de `docs/PLAN.md` par session, découpée en sous-étapes commitées.
- Après chaque sous-étape : `PROGRESS.md` à jour (étape, dernier commit, **prochaine action exacte**, points reportés).
- Fin d'étape : arrête-toi. Ne commence jamais l'étape suivante sans qu'on te le demande.
- Bloqué : écris le blocage dans `PROGRESS.md`, arrête-toi, explique.
- Une décision prise avec le maraîcher : une ligne datée dans `docs/DECISIONS.md` avec la raison.

## Registre de la communauté
(Consigne de `Algoculture/otf-communaute-projets`, fichier `CLAUDE-CONNECTER-UN-PROJET.md` § 5.)
Quand une étape importante est terminée (fonction livrée, projet mis en pause ou repris), proposer au maraîcher de mettre à jour la fiche du projet dans le registre : étape, avancement (une phrase de 200 caractères au plus, prête à copier), date. Ne rien envoyer : c'est lui qui le fait.

## Économie d'usage
- Tests ciblés pendant le travail, suite complète une fois en fin d'étape.
- Journaux longs redirigés dans `journaux/` ; ne lis que les 15 dernières lignes sauf échec.
- Ne relis pas tout `vendor/` : cherche (grep) ce dont tu as besoin.
- Sous-agent unique : `relecteur`, seulement pour les étapes marquées « relecture » dans le PLAN.

## Interdits (sécurité de la ferme)
1. **Aucune commande d'arrosage.** Le pont n'appelle aucun service `solem_irrigation.*`, `valve.*`, `switch.*` ni aucun service HA qui agit. Il publie des capteurs, point. Sont notamment interdits : `solem_irrigation.push_programs`, `solem_irrigation.set_program_schedule`, `solem_irrigation.create_backup`, `smart_irrigation.*` (dont `set_bucket`), `number.set_value`, `select.select_option`, `button.press` sur une entité Solem. Le pont n'écrit jamais sur les sujets MQTT `garden/#` (ancienne installation, messages `retain` possibles) ni le préfixe MQTT de la station météo.
2. **OTF en lecture seule** : uniquement des `GET` sur la liste blanche de `docs/SPEC.md` § 3, 4 appels par seconde au plus (250 ms entre deux départs) **et 30 appels au plus sur toute fenêtre de 60 s** (limite d'OTF : le 31ᵉ attend), arrêt d'une seconde après un 429, aucun nouvel essai après un 401.
3. **Secrets** : jeton OTF, mots de passe MQTT et jeton HA uniquement dans `.env` (jamais commité, jamais affiché, jamais écrit dans un journal ni dans un test). Tu ne remplis jamais `.env` toi-même : c'est le maraîcher.
4. **Données réelles** : développement et tests avec le faux plan `exemples/otf-faux/` uniquement. Le vrai plan n'est lu que quand le maraîcher met `SOURCE_OTF=vrai`. Aucune donnée réelle dans un commit, un test ou un exemple.
5. **Dépôt public** : la publication est faite par le maraîcher seulement. Tu ne fais aucun `git push`, aucune connexion authentifiée à GitHub, aucun `git clone` d'un dépôt distant ; seule exception : `scripts/sources.ps1` (ou `.sh`), qui récupère en lecture les dépôts publics listés, figés sur leur commit. Les infos privées de la ferme sont dans `prive/` (ignoré par git, lecture seule sauf demande) : **rien de `prive/` n'entre jamais dans un commit, un test, un exemple ni un message.** Jamais de prénom, de nom de ferme, de village ni d'adresse mail dans un fichier suivi.
6. **vendor/** (code de lechampdelaurore-boop et Jardins Pentus) : lecture seule, jamais modifié, jamais commité. Ce qu'on reprend est copié dans `src/repris/` avec en tête l'origine (dépôt, commit, fichier) et la mention de licence PolyForm Shield 1.0.0. Dans les fichiers suivis, désigner les auteurs repris par leur pseudo ; les lignes `Required Notice:` se recopient telles quelles ; à l'étape 6, ajouter à `NOTICE` la ligne `Required Notice:` du moteur hydrique (`vendor/moteur/NOTICE`) mot pour mot.
7. Pas de `sudo`, rien hors du dossier du projet, aucune suppression de fichier du maraîcher.
8. **Cartes ESP32** (si jamais branchées) : jamais d'`erase_flash`, toujours `esptool read_flash` avant de flasher. Hors périmètre de ce projet de toute façon.

## Calculs
- Chaque formule a un test chiffré, et un test par cas piège (planche vide, culture sans Kc connu, ET0 manquante, deux cultures sur une planche, serre).
- Formules et coefficients viennent d'une source citée (module OTF, moteur commun, FAO-56, CRIIAM). Une valeur inconnue reste **inconnue** (`null`), jamais 0.
- Tout coefficient propre à la ferme est dans `config/` (ou `donnees/config/` après la migration de la session 9a), jamais en dur dans le code. Lire la config par `cheminConfig`, jamais un chemin écrit à la main.

## Technique
- Node 26 LTS installé sur le PC (code compatible Node >=22.19, exigence des dépôts repris), TypeScript strict, `vitest` pour les tests, paquet `mqtt` pour MQTT. Le moins de dépendances possible.
- Commandes : `npm test`, `npm run typecheck`, `npm run lint` si configuré, `npm start` (un passage), `npm run surveiller` (boucle quotidienne).
- Environnements nommés : `dev` (faux plan, broker MQTT local ou aucun), `prod` (NAS). Les sujets MQTT de dev commencent par `pont-otf-dev/`, ceux de prod par `pont-otf/`.
- Machine du maraîcher : **PC fixe Windows 11** (i7, 32 Go), Claude Code lancé **depuis PowerShell** pour ce projet, Docker Desktop installé. Écris des scripts npm qui marchent sous Windows (pas de `rm -rf`, `export VAR=` ; scripts Node ou `cross-env` si besoin). Chemins avec `path.join`, fins de ligne LF (`.gitattributes`).
- Récupérer les sources : `scripts/sources.ps1` (ou `.sh`) : lecture des dépôts publics listés, sans connexion à un compte (exception de la règle 5).
- **Copie du privé** : en fin d'étape, copier `prive/` vers `Y:\irrigation-ferme\prive\` (copie simple, en plus du bundle). Le suivi détaillé et les infos de la ferme sont dans `prive/PROGRESS.md` et `prive/docs/`.
- **Le dépôt vit sur le disque local** (jamais sur `Y:` : git y échoue). Sauvegarde sur le NAS en fin de chaque étape : `git bundle create Y:\irrigation-ferme\pont-otf-ha.bundle --all` (créer le dossier `Y:\irrigation-ferme` s'il manque). Rien d'autre n'est écrit sur `Y:`.
- **Trois emplacements** : développement = dépôt git sur `C:` (local) ; sauvegarde = bundle sur `Y:` (partage NAS `Dev`) ; mise en service (étape 8 seulement) = `D:\pont-otf-ha` (partage NAS `Docker`, `/volume1/Docker/pont-otf-ha` vu du NAS : `compose.yaml`, `.env` créé par le maraîcher, `donnees/`). Jamais de dépôt git sur `Y:` ni sur `D:`. Avant l'étape 8, rien n'est écrit sur `D:`.
- **Bibliothèque d'expérience** : `Y:\bibliotheque-projets` (sommaire `INDEX.md`), en **lecture seule**. Relis la fiche utile avant une étape du même genre (Docker sur le NAS, sauvegarde, pièges). Ne modifie aucun autre dossier de `Y:`.

## Relecteur
Sous-agent `.claude/agents/relecteur.md` (créé en session 0) : lecture seule + tests. Lancé avant le commit final des étapes marquées « relecture ». Bloquants corrigés avant commit ; le reste noté dans `PROGRESS.md`.
