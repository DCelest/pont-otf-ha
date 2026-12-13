# PROGRESS.md

Version publique, courte et neutre. Le suivi détaillé est privé (`prive/PROGRESS.md`, non suivi par git).

- **Étape en cours** : 5 **terminée** (12/12) : publication MQTT en dev, vérifiée dans Home Assistant par le maraîcher. Étape 5b (carte d'irrigation) ajoutée au PLAN, pas commencée.
- **Étape 8 (mise en service sur le NAS), en cours** (13/12) : 8a faite (protection du quota OTF, nouveaux essais, vanne retirée, arrêt propre). 8b faite (image et compose essayés sur le PC avec le faux plan : mémoire 45 Mo). 8c faite (script de publication, guide), relecture sans bloquant, corrections faites. **Prochaine action exacte** : le maraîcher suit `docs/MISE-EN-SERVICE.md` ; fin d'étape après 3 nuits sans erreur sur le NAS.
- **Dernier commit** : voir `git log -1`.
- **Avant cela (13/12)** : nouveau capteur `culture_kc_max` par vanne et séries finies sans date de début passées en information (13/12, 182 tests, essayé sur le faux plan seulement). Le maraîcher relance un passage en dev et vérifie le capteur, les alertes, les vannes sans culture et les séries à dates prévues (QUESTIONS Q14). Toujours à confirmer : Q12 et Q13 ; Q15 à trancher avant l'automne 2027. Étape 6 pas commencée.
- **Points reportés** : l'état du pont, retenu avec `expire_after`, peut réapparaître après un redémarrage de HA (regarder `calcule_le`).
- **Tests** : `npm test`, `npm run typecheck`.
