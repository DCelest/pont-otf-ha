# Proposition : système d'arrosage et paillage selon la saison et la culture

12 décembre 2026. **Proposition seulement : rien n'est codé.** À lire et corriger par le maraîcher avant l'étape 4. Les noms et exemples sont ceux du faux plan.

## 1. Le problème
`config/zones.yaml` fixe un système par vanne, avec des exceptions fixes par planche. Or le système change :
- avec la **saison** (sous serre : pendulaire l'hiver, parfois goutte-à-goutte ou micro-aspersion) ;
- avec la **culture** (surtout en plein champ) ;
- avec l'**âge** de la culture : à la plantation, quand c'est possible, aspersion de reprise pendant environ une semaine, puis le système habituel.

Le paillage change aussi : dans un même jardin, des planches sont paillées et d'autres non.

## 2. Ce que je propose : le noter dans OTF, sur la série
Une **série** sait sur quelles planches elle est posée (emplacements, `/placeList`). Ce qu'on note sur la série vaut donc pour ses planches, et seulement pour elles. Une note faite une fois dans l'itinéraire technique (ITK) se retrouve sur chaque série créée ensuite à partir de lui.

### 2.1 Le système d'arrosage
Une intervention **« Irrigation »** datée, avec une **méthode** qui dit le système. Il faut créer les méthodes une fois :

| Méthode à créer (noms à votre choix) | Système dans `zones.yaml` |
| --- | --- |
| Goutte-à-goutte | `goutte_planche` |
| Aspersion | `aspersion` |
| Micro-aspersion | `micro_aspersion` |
| Pendulaire | `pendulaire` |
| Reprise aspersion | `aspersion`, pendant 7 jours |

Le pont ne devine pas d'après le nom : une petite table dans `config/` dit quel nom correspond à quel système.

**La règle, pour un jour donné et une série :**
1. Une intervention « Reprise » commencée depuis moins de 7 jours : système de reprise.
2. Sinon, la dernière intervention « Irrigation » avec un système habituel, datée de ce jour ou d'avant.
3. Sinon, le repli (§ 4).

L'intervention ne porte qu'une date, pas de fin. Elle veut donc dire « **à partir de** ce jour ». Pour la reprise, la durée par défaut (7 jours) est réglable. Pour la prolonger, on ajoute une deuxième intervention « Reprise ». Ainsi une reprise ne reste jamais active par oubli.

Date retenue : date de réalisation ; sinon date prévue ; sinon le lundi de la semaine prévue.

Exemple, une série de salade sur les planches 1 à 4 de « Sureau 1 » :

| Date | Intervention | Système retenu |
| --- | --- | --- |
| 3 mai (plantation) | Irrigation, Reprise aspersion | aspersion jusqu'au 9 mai |
| 3 mai | Irrigation, Goutte-à-goutte | goutte-à-goutte à partir du 10 mai |

### 2.2 Le paillage
Une intervention **« Protection »** ou **« Préparation de sol »** (celle qui vous est naturelle), avec une méthode **« Paillage plastique »**. Elle vaut de sa date jusqu'à la fin de la série. Aucun retrait à noter, sauf si le paillage est enlevé en cours de culture (méthode « Retrait paillage »).

Si le paillage reste en place pour la culture suivante, il faut le noter aussi sur la série suivante.

Je préfère la méthode au **matériel** : même geste que pour l'arrosage, et une seule route en plus à lire.

### 2.3 Une série sur des planches paillées et non paillées
La série seule ne suffit pas ici : une intervention n'a pas de champ « planche ». Trois choix :

| Choix | Pour | Contre |
| --- | --- | --- |
| **A. Faire deux séries** dans OTF (une paillée, une non). Recommandé. | Exact, tout reste dans OTF. | Une série de plus à gérer. La façon de scinder dans l'écran OTF est à vérifier. |
| B. Exception par planche dans `zones.yaml` (`paillage: true` ou `false`, prioritaire sur OTF). | Rapide, pour un cas rare. | À penser à retirer après la culture. |
| C. Ne rien faire. | Rien à saisir. | Besoin surestimé de 10 % au plus sur les planches concernées. |

Le même raisonnement vaut si une série a deux systèmes d'arrosage selon les planches.

Deux séries en même temps sur une même planche : le pont prend le système de l'intervention la plus récente, considère la planche paillée si l'une des deux l'est, et le signale.

## 3. Lire cela dans OTF
`/taskList` est déjà lue : elle donne pour chaque intervention la série, l'action, les méthodes, le matériel et les dates. `/actionList` (déjà lue) donne le nom des actions.

| Route à ajouter à la liste blanche | Pour quoi | Nécessaire ? |
| --- | --- | --- |
| `GET /actionMethodList` | nom de chaque méthode et son action | oui |
| `GET /toolList` | nom du matériel | seulement si vous préférez noter avec du matériel |

`/sequenceFlowList` (interventions des ITK) n'est pas nécessaire : le pont lit les séries réelles.

La clé actuelle (`production:read`) couvre ces routes. Coût : environ un appel de plus par passage.

Documentation officielle OTF, lue le 12/12/2026 :
- Méthodes de travail : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/actions-et-materiel/methodes-de-travail
- Matériel : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/actions-et-materiel/materiel
- Actions : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/actions-et-materiel/actions
- Interventions : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/plan-de-culture/interventions
- Interventions d'un ITK : https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/itineraires-techniques/interventions-dun-itineraire

**Pas encore vérifié :**
- la forme exacte des champs `methods` et `tools` (la documentation dit « liste » sans dire de quoi). À contrôler à la première lecture réelle ;
- dans l'écran OTF : créer ses propres méthodes, les choisir dans un ITK ;
- je suppose qu'un ITK modifié ne change **pas** les séries déjà créées : pour elles, il faudrait ajouter les interventions à la main.

## 4. Repli : si rien n'est noté
| Information | Ordre de priorité |
| --- | --- |
| Système | intervention de la série → exception de planche dans `zones.yaml` → système par défaut de la vanne |
| Paillage | exception de planche dans `zones.yaml` → intervention de la série → non paillé |

Rien à saisir pour que le pont marche : on ne note que ce qui **diffère** du défaut de la vanne. Les interventions « Irrigation » sans méthode sont ignorées pour le système. Méthode inconnue de la table, ou deux systèmes sur une même intervention : repli, et signalement dans le capteur d'alerte.

## 5. Effet sur le calcul
- **Kc (étape 4)** : le système ne change pas le Kc. Le paillage multiplie le Kc par 0,9, **planche par planche**, avant la moyenne de la vanne.
- **Eau apportée (étape 6)** : durée d'ouverture × intensité (mm/h) du système **du jour de l'arrosage**, et non du jour du calcul. Les interventions datées le permettent.
- **Durée proposée (étape 7)** : intensité du système du jour.
- **Vanne avec plusieurs systèmes le même jour** : on garde la règle Q3 (le système qui couvre la plus grande surface cultivée), et l'écart est publié. L'apport est alors inégal entre planches : le chiffre de la vanne est une moyenne, moins fiable ces jours-là.
- **Reprise** : les jeunes plants ont peu de racines et la surface du sol sèche vite. Le besoin réel est plus fréquent, et souvent plus fort. Je propose de **ne pas inventer de coefficient** : publier un attribut « en reprise » sur la vanne, et revoir ce point à l'étape 6 avec une source (FAO-56 traite l'effet d'arrosages fréquents sur le Kc de début de culture).

## 6. Questions pour le maraîcher
Chaque question a une réponse par défaut.

1. La saisie dans OTF sur les séries vous convient-elle ? *Défaut : oui.*
2. Pouvez-vous créer les méthodes dans OTF et les choisir dans un ITK ? *À essayer avant l'étape 4.*
3. Paillage : sur « Protection » ou « Préparation de sol » ? *Défaut : peu importe, le pont reconnaît le nom de la méthode.*
4. Paillage mélangé dans une série : choix A, B ou C ? *Défaut : A, et C tant que ce n'est pas fait.*
5. La toile tissée et le paillage organique existent-ils chez vous ? Le 0,9 ne vaut que pour le plastique. *Défaut : les autres paillages sont ignorés tant qu'il n'y a pas de source.*
6. La reprise : 7 jours par défaut ? *Défaut : oui.*
7. L'aspersion de reprise passe-t-elle par la **même vanne** que le système habituel ? Si non, le calcul doit le savoir. *Défaut : même vanne.*
8. Pendant une reprise, les autres planches de la vanne reçoivent-elles aussi l'aspersion ? *Défaut : on applique la règle Q3.*
9. Saisirez-vous les séries déjà en place, ou seulement les nouvelles ? *Défaut : les nouvelles ; repli pour les autres.*

## 7. Si vous validez
Avant le code de l'étape 4 : une ligne dans `docs/DECISIONS.md`, puis mise à jour de `docs/SPEC.md` (§ 3 à 6). Le faux plan recevra des méthodes et des interventions inventées, avec un test par règle et par cas piège.
