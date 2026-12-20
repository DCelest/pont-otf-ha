# Notes de version

## 0.2.0 (décembre 2026) : plan de la semaine, sans envoi
- **Nouveau : plan de la semaine** (version 1, sans bilan du sol). Le dimanche à 18 h, le pont calcule pour chaque vanne le besoin en eau du lundi au dimanche suivants (ET0 et pluie prévues d'Open-Meteo, Kc du jour) et une **durée par départ** pour chaque station Solem. Le mercredi à 7 h, il recalcule les jours restants et dit s'il faut proposer de nouvelles durées (écart de plus de 20 % et d'au moins 3 mm).
- Nouveaux capteurs : `Plan de la semaine`, et par vanne `besoin de la semaine` (mm) et `durée proposée` (min). **Le pont n'envoie rien à Solem** et n'appelle aucun service de Home Assistant : l'envoi après « Valider » viendra avec l'automatisation de HA (session 6c), à blanc par défaut.
- Nouveau fichier privé `config/solem.yaml` (vanne → programmateur, programme, station ; heures et jours de départ ; plancher et plafond). Modèle : `config/solem.exemple.yaml`.
- Nouveaux réglages dans `.env` : `SOURCE_METEO` (`faux` par défaut), `METEO_LATITUDE`, `METEO_LONGITUDE`. Sans coordonnées : pas de plan, le reste du pont continue.
- Nouvelle commande : `npm run plan` (`-- --a-blanc` sans envoi ; `-- --mercredi` ; en dev `-- --date=2027-06-13` avec la fausse météo).
- Le passage de 02 h 30 (Kc, alertes) ne change pas. Le calcul du plan ne lit pas OTF (il reprend le plan lu la nuit). Une requête Open-Meteo par calcul, deux par semaine.
- `ha:retirer` retire aussi les capteurs du plan (dev).
- **Paquet NAS pas encore publié** : il le sera avec la session 6c.

## 0.1.2 (décembre 2026)
- **Trois saisons lues** : le pont lit les séries, les emplacements et les interventions de la saison demandée **et** de la précédente et de la suivante. Une culture mise en terre à l'automne pour la saison suivante n'est plus invisible (une vanne ne dit plus « aucune culture » à tort). Une saison voisine inconnue d'OTF est seulement signalée.
- Pour un jour donné, seules comptent les cultures présentes ce jour-là. Une série d'une saison passée sans aucune fin connue est « à traiter » (elle n'est pas dite finie).
- Les interventions sont lues par saison : celles qui n'ont pas de série (hors série) ne sont plus lues. La lecture grossit moins d'année en année.
- Les séries « surface libre » ne sont plus silencieuses : une ligne « à traiter » par série, et une vanne qui n'a que cela reste « inconnu » (jamais 0). Leur surface n'est pas encore comptée.
- `npm run otf:verifier` affiche maintenant le nombre d'appels et une mesure (séries des saisons voisines, surface libre, planches partiellement occupées, récoltes prévues par mois).
- Une lecture complète fait 17 appels pour trois saisons (une page par liste).
- Le plan gardé dans `donnees/` par la 0.1.1 est refusé au premier démarrage : le pont relit OTF une fois (17 appels), puis tout est comme avant.
- Retour à 0.1.1 possible : le plan gardé dans `donnees/` reste lisible par la 0.1.1.

## 0.1.1 (décembre 2026)
- Dans `donnees/` : `dernier-passage.json` (état du dernier passage) et `journal.log` (les lignes de la console, tournant).
- Journaux du conteneur : plus de pilote imposé, pour que l'onglet Journal de Container Manager les affiche.
- `ha:retirer` (dev) retire les capteurs des vraies vannes même avec `SOURCE_OTF=faux`.
- `donnees/` reste compatible : retour à 0.1.0 possible.

## 0.1.0 (décembre 2026) : première mise en service
- Kc du jour par vanne, publié dans Home Assistant (appareil « Pont OTF »). Aucune commande d'arrosage.
- Un passage au démarrage, puis chaque nuit à 02 h 30, heure de Paris.
- Au démarrage, un plan lu il y a moins de 20 h est réutilisé sans appeler OTF.
- OTF en panne : deux nouveaux essais à 30 minutes. Broker injoignable : nouvel envoi toutes les 15 minutes, au moins 90 minutes et jusqu'à 04 h 00.
- Une vanne retirée de `config/zones.yaml` voit ses capteurs retirés.
