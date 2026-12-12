# QUESTIONS ouvertes

Chaque question a une réponse par défaut, appliquée tant que le maraîcher n'a pas répondu. Quand il répond : ligne dans `DECISIONS.md`, question marquée [tranchée].

| # | Question | Réponse par défaut |
| --- | --- | --- |
| Q1 | Où le maraîcher crée-t-il la clé d'API OTF, et avec quelle portée ? | Portée `production:read` + `general:read`, lecture seule. Chemin exact dans OTF à vérifier par le maraîcher (paramètres de la ferme) ; demander à lechampdelaurore-boop si introuvable. |
| Q2 | Une planche vide compte-t-elle dans le Kc d'une vanne ? | Non : Kc calculé sur les planches cultivées, et part cultivée publiée à côté. Le plan du dimanche décide quoi en faire. |
| Q3 | Une vanne arrose des planches à systèmes différents (goutte-à-goutte et aspersion dans le même jardin) : quelle intensité pour la durée ? | Le système qui couvre la plus grande surface cultivée ; l'écart avec les autres est publié dans un attribut. |
| Q4 | Réserve du sol (θu) et profondeur des racines | θu à reprendre des tables de sol du module OTF (`lib/domain/soil-reserve/`), profondeur par culture du module ; marquées « à confirmer » dans `config/sol.yaml`. Le maraîcher a aussi des fiches de culture privées (profondeur des racines) à reprendre à l'étape 6 : `prive/docs/RETOURS-2026-12-12.md`, lot 8. |
| Q5 | Saison OTF à lire | La saison en cours (`OTF_SAISON` dans `.env`). |
| Q6 | Les vergers (zones de verger) sont-ils dans OTF ? | [tranchée, 2026-12-09] Non : vérification réelle de l'étape 2, aucun verger dans OTF. Kc fixe dans `zones.yaml`. |
| Q7 | Paillage plastique : renseigné où ? | [tranchée, 2026-12-12] Dans OTF, intervention « Protection » de la série (méthode = type de paillage) ; l'exception de planche de `zones.yaml` reste prioritaire (`docs/PROPOSITION-SYSTEMES.md`, SPEC § 4). |
| Q9 | Réserve du sol : Smart Irrigation utilise « eau disponible » 40 mm (jardins) / 80 mm (vergers), alors qu'en logique FAO-56 une RFU de 40 mm correspond à une réserve utile de 80 mm (160 mm vergers). Quelle valeur pour le moteur ? | Le pont suit FAO-56 : réserve utile ≈ 80 mm jardins / 160 mm vergers, RFU = 50 %, marquées « à confirmer » dans `config/sol.yaml` ; même décision à reporter dans Smart Irrigation en phase 2. |
| Q8 | Heure du passage quotidien | 02 h 30, heure de Paris (après l'ET0 de la veille, bien avant le plan du dimanche à 20 h). |
| Q10 | Échéances OTF | Clé OTF en lecture seule : noter sa date d'expiration (dans `prive/`) et la recréer avant. Passage de saison à prévoir (étape 5 : capteur d'alerte si `OTF_SAISON` n'est plus la saison en cours). |
| Q11 | Futurs jardins (sans culture la saison en cours, absents de la liste des jardins d'OTF pour cette saison) : quelle vanne les arrosera ? | Pas de vanne pour l'instant. Dès qu'ils sont cultivés, le pont les signale comme « jardin sans vanne », jamais ignorés ; à revoir au passage de saison. |
| Q12 | Basilic et persil : aucune source ne donne leur Kc de départ ni la durée de leurs stades. | Kc de départ 0,7 (petits légumes, FAO-56) et durées du céleri (25/40/45/15 j), à confirmer (`src/kc/cultures-projet.ts`). |
| Q13 | Engrais vert : Kc 0,7 pendant 21 jours après semis, puis planche hors calcul. Aucune source. | Valeurs gardées, coefficients de ferme à confirmer (`config/especes.yaml`). Les jours partent du lundi de la semaine de semis : un semis en fin de semaine n'a qu'environ 15 jours réels. |
| Q14 | Dates prévues d'une série (`bedStartCalculated` / `bedStopCalculated`) : champs non documentés par OTF. | Format pris dans la lecture du code d'OTF par le module (semaine + (année − saison) × 100). À confirmer à la prochaine lecture réelle : les séries sans tâche doivent sortir de « à traiter » et apparaître en « dates prévues », aux bonnes semaines. |
| Q15 | Une seule saison OTF est lue : une culture de la saison suivante mise en terre à l'automne est invisible, la vanne pourrait dire « aucune culture » (0). | À trancher avant l'automne 2027 : lire aussi la saison suivante, ou ne plus affirmer 0 à cette période. |
| Q16 | Les vannes de serre arrosent-elles bien les jardins OTF proposés, et les vannes rattachées aux vergers sont-elles bien des vergers ? | [tranchée, 2026-12-13] Oui, confirmé par le maraîcher sur place ; correspondance dans `config/zones.yaml` (privé). |
