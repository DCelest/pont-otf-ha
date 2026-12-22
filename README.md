# pont-otf-ha

Petit service Node/TypeScript pour une ferme maraîchère. Il lit le plan de culture d'[Ouvre ta ferme](https://ouvretaferme.org) (OTF), calcule chaque jour le coefficient cultural (Kc) puis le besoin en eau de chaque vanne d'irrigation, et publie ces chiffres dans Home Assistant par MQTT.

**Il ne commande jamais une vanne.** Il publie des capteurs et un bouton qui relance son calcul, rien d'autre. C'est une personne qui décide d'arroser.

## État d'avancement
Étapes 0 à 5 faites : squelette, faux plan OTF, client de lecture OTF (lecture seule), correspondance planches → vannes, Kc du jour par vanne, publication MQTT dans Home Assistant (environnement de développement). Le besoin en eau vient ensuite. Détail : `docs/PLAN.md`, spécification : `docs/SPEC.md`.

## Garanties de sécurité
- **OTF en lecture seule** : uniquement des `GET` sur une liste blanche (`docs/SPEC.md` § 3), 4 appels par seconde au plus et 30 appels au plus par minute, arrêt après un 429, aucun nouvel essai après un 401.
- **Aucune commande d'arrosage** : aucun service Home Assistant qui agit n'est appelé.
- **Secrets** uniquement dans `.env` (jamais commité ; modèle : `.env.exemple`).
- Développement et tests sur un **faux plan inventé** (`exemples/otf-faux/`). Aucune donnée réelle dans ce dépôt.

## Essayer avec le faux plan
Node 22.19 ou plus récent est nécessaire. Sous PowerShell, utiliser `npm.cmd` si `npm` est bloqué.
```
npm install
cp .env.exemple .env      # laisser SOURCE_OTF=faux
npm test
npm run typecheck
npm run otf:verifier      # lit le faux plan et affiche les comptes
npm run zones:brouillon   # brouillon de config/zones.yaml (n'écrase jamais un fichier)
npm run zones:valider     # vérifie config/zones.yaml contre le plan
npm run kc -- 2027-06-15  # Kc de chaque vanne ce jour-là (--detail : planche par planche)
npm start -- --a-blanc    # montre les messages MQTT, sans rien envoyer
npm start -- --date=2027-06-15   # publie en dev (broker dans .env)
npm run plan -- --a-blanc --date=2027-06-13   # plan de la semaine (besoin, durée par départ), sans envoi
npm run surveiller        # au démarrage puis chaque nuit à 02 h 30 ; plan le dimanche 18 h et le mercredi 7 h
npm run ha:retirer        # retire les capteurs de dev de Home Assistant
```
`scripts/sources.ps1` (ou `.sh`) récupère les dépôts repris dans `vendor/` (non suivi par git).

## Installer dans une autre ferme
Guide pas à pas : `docs/INSTALLATION.md` (jamais essayé par une autre ferme).

## Mise en service sur un NAS
Petit conteneur Docker (`Dockerfile`, `compose.yaml`), image construite sur le PC par `scripts/publier-nas.ps1`. Guide : `docs/MISE-EN-SERVICE.md`.

## Origine et licence
Ce projet reprend du code de **lechampdelaurore-boop** (module d'irrigation pour OTF, https://github.com/lechampdelaurore-boop/module-irrigation-otf-public) et s'appuie sur le moteur hydrique commun (lechampdelaurore-boop et Jardins Pentus, https://github.com/lechampdelaurore-boop/moteur-hydrique-commun-public). Chaque fichier repris porte en tête son origine. Le code écrit pour ce projet porte la notice de DCelest ; la notice de lechampdelaurore-boop couvre le code repris ou inspiré de ses dépôts (voir `NOTICE`). Les projets de la communauté sont recensés dans le registre `Algoculture/otf-communaute-projets`.

Licence : **PolyForm Shield 1.0.0** (voir `LICENSE` et `NOTICE`). Attention : ce n'est pas une licence « open source » au sens strict ; elle permet d'utiliser, modifier et partager le code, mais interdit d'en faire un produit concurrent de celui de l'auteur.

## Contribuer
Les idées et corrections sont bienvenues (issues, propositions). Avant tout changement, lire `CLAUDE.md` (règles de sécurité) et ne jamais ajouter de donnée réelle (jeton, adresse, nom de vanne ou de jardin) dans un fichier suivi : `npm test` contient un test garde-fou.
