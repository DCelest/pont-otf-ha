# PROGRESS.md

Version publique, courte et neutre. Le suivi détaillé est privé (`prive/PROGRESS.md`, non suivi par git).

- **Étape en cours** : 5 **terminée** (12/12) : publication MQTT en dev, vérifiée dans Home Assistant par le maraîcher. Étape 5b (carte d'irrigation) ajoutée au PLAN, pas commencée.
- **Étape 8 (mise en service sur le NAS), en cours** (13/12) : en service depuis le 13/12. Retours de la mise en service traités (version 0.1.1) : retrait des capteurs de dev corrigé, journal et dernier passage écrits dans `donnees/`, journaux du conteneur sans pilote imposé. Relecture faite, bloquant corrigé. **Prochaine action exacte** : le maraîcher met à jour le NAS (`docs/MISE-EN-SERVICE.md`, § J) ; fin d'étape après 3 nuits sans erreur.
- **Lot 16 (20/12)** : code d'OTF lu (aucun code repris), constats dans `docs/API-OTF-CONSTATS.md`, écarts proposés (rien corrigé) dans `docs/PROPOSITION-API-OTF.md`. Q14 levée, Q15 toujours ouverte. À valider par le maraîcher avant les corrections.
- **Lot 17 (20/12), version 0.1.2** : trois saisons lues, interventions filtrées par saison, séries « surface libre » signalées, comptage dans `otf:verifier`. Relecture faite, aucun bloquant.
- **Lot 18 (20/12), étape 6a, sans code** : `docs/PROPOSITION-6.md` (bilan du sol par vanne avec le moteur commun, besoin de la semaine, durée par départ, plan du dimanche validé dans HA, découpage en 5 sessions, questions Q-A à Q-J). **Prochaine action exacte** : le maraîcher répond aux questions (ou garde les réponses par défaut) ; la conversation de conception prépare la session 6b. Aucun code avant validation.
- **Dernier commit** : voir `git log -1`.
- **Avant cela (13/12)** : nouveau capteur `culture_kc_max` par vanne et séries finies sans date de début passées en information (13/12, 182 tests, essayé sur le faux plan seulement). Le maraîcher relance un passage en dev et vérifie le capteur, les alertes, les vannes sans culture et les séries à dates prévues (QUESTIONS Q14). Toujours à confirmer : Q12 et Q13 ; Q15 à trancher avant l'automne 2027. Étape 6 pas commencée.
- **Points reportés** : à vérifier sur le NAS (onglet Journal, lecture des fichiers de `donnees/` à distance) ; adresses IPv6 non masquées (aucun message n'en contient) ; l'état du pont, retenu avec `expire_after`, peut réapparaître après un redémarrage de HA (regarder `calcule_le`).
- **Tests** : `npm test`, `npm run typecheck`.
