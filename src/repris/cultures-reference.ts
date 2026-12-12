// FICHIER GÉNÉRÉ par scripts/generer-cultures-reference.ts : ne pas modifier à la main.
// Origine : lechampdelaurore-boop/module-irrigation-otf-public, commit 3982748e3e7e8bf49321109040d91d2cdab23dbb,
// fichier drizzle/0023_crop_water_need.sql (jeu commun : 32 cultures de référence,
// CRIIAM Sud relevé le 29/10/2026, FAO-56 tableaux 11 et 12 relus le 31/10/2026).
// Licence : PolyForm Shield 1.0.0 (voir LICENSE et NOTICE).
// Chaque culture garde l'adresse de sa source (sourceUrl), la date du relevé et la source des dates de stade.
import type { ReferenceCrop } from './reference.ts';

export type CultureReference = ReferenceCrop & { sourceUrl: string; surveyedOn: string; datesSource: string };

export const CULTURES_REFERENCE: readonly CultureReference[] = [
  {
    "id": "criiam-ail",
    "name": "Ail",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Fin levée → Formation bulbe",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "Formation bulbe → Grossissement maxi",
          "kc": 0.9
        },
        {
          "rank": 3,
          "label": "Grossissement maxi → 20 j avant récolte",
          "kc": 0.6
        },
        {
          "rank": 4,
          "label": "20 j avant récolte → Récolte",
          "kc": 0
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 45
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 25
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 20
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 30,
      "planting": 30
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Bulletins de santé du végétal Ail, Occitanie, 2016-2026 ; CTEM, 2021 ; levée : bulletins Ail, 2016-2022"
  },
  {
    "id": "criiam-artichaut-remontant",
    "name": "Artichaut remontant",
    "source": "criiam",
    "curve": {
      "shape": "calendar",
      "stages": [
        {
          "rank": 3,
          "label": "Montée des capitules → 15 j avant 1re récolte",
          "kc": 0.8,
          "start": "08-01",
          "estimated": true
        },
        {
          "rank": 4,
          "label": "15 j avant 1re récolte → Fin 1re récolte",
          "kc": 1.1,
          "start": "08-15",
          "estimated": false
        },
        {
          "rank": 5,
          "label": "Fin 1re → Fin 2e récolte",
          "kc": 0.6,
          "start": "01-01",
          "estimated": false
        }
      ],
      "end": "05-31",
      "establishment": {
        "rank": 1,
        "label": "Plantation-reprise → 2 mois après",
        "kc": 0.5,
        "months": 2
      }
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Cahier des charges de l'IGP Artichaut du Roussillon ; montée des capitules estimée"
  },
  {
    "id": "criiam-artichaut-non-remontant",
    "name": "Artichaut non remontant",
    "source": "criiam",
    "curve": {
      "shape": "calendar",
      "stages": [
        {
          "rank": 3,
          "label": "Montée des capitules → 15 j avant 1re récolte",
          "kc": 0.8,
          "start": "02-01",
          "estimated": true
        },
        {
          "rank": 4,
          "label": "15 j avant 1re récolte → Fin 1re récolte",
          "kc": 1.1,
          "start": "02-15",
          "estimated": false
        }
      ],
      "end": "05-31",
      "establishment": {
        "rank": 1,
        "label": "Plantation-reprise → 2 mois après",
        "kc": 0.5,
        "months": 2
      }
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Cahier des charges de l'IGP Artichaut du Roussillon ; montée des capitules estimée"
  },
  {
    "id": "criiam-asperge",
    "name": "Asperge",
    "source": "criiam",
    "curve": {
      "shape": "calendar",
      "stages": [
        {
          "rank": 1,
          "label": "Fin récolte → Débuttage",
          "kc": 0.5,
          "start": "05-31",
          "estimated": true
        },
        {
          "rank": 2,
          "label": "Débuttage → 1 mois après",
          "kc": 0.9,
          "start": "06-07",
          "estimated": false
        },
        {
          "rank": 3,
          "label": "1 → 2 mois après",
          "kc": 0.7,
          "start": "07-07",
          "estimated": false
        },
        {
          "rank": 4,
          "label": "2 → 3 mois après",
          "kc": 0.5,
          "start": "08-07",
          "estimated": false
        }
      ],
      "end": "09-07",
      "establishment": null
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Chambre d'agriculture des Bouches-du-Rhône, 2015 ; Chambre de la Gironde, 2024 ; semaine avant le débuttage estimée"
  },
  {
    "id": "criiam-aubergine",
    "name": "Aubergine",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Début floraison",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "Début floraison → Croissance 3e étage",
          "kc": 0.6
        },
        {
          "rank": 3,
          "label": "Croissance 3e étage → Mi-récolte",
          "kc": 0.9
        },
        {
          "rank": 4,
          "label": "Mi-récolte → Fin culture",
          "kc": 0.6
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 21
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 45
              },
              "estimated": true
            },
            {
              "anchor": {
                "from": "mid-harvest"
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Université du Missouri, guide G 6369 ; 3e étage : estimation sans source"
  },
  {
    "id": "criiam-betterave",
    "name": "Betterave",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Semis → 30 j après",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "30 j → Début tubérisation",
          "kc": 0.7
        },
        {
          "rank": 3,
          "label": "Début tubérisation → Récolte",
          "kc": 1
        }
      ],
      "sets": [
        {
          "months": [
            4,
            5,
            6,
            7,
            8
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 60
              },
              "estimated": false
            }
          ]
        },
        {
          "months": [
            1,
            2,
            3,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 80
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 10,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "FAO-56, Méditerranée, avril-mai et février-mars ; levée : Harrington, 15 °C"
  },
  {
    "id": "criiam-carotte",
    "name": "Carotte",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Semis → 30 j après",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "30 j → Récolte",
          "kc": 1
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 10,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "CRIIAM ; levée : Harrington, 15 °C"
  },
  {
    "id": "criiam-chou-fleur",
    "name": "Chou-fleur",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Apparition inflorescences",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "Apparition inflorescences → Début formation des choux",
          "kc": 1
        },
        {
          "rank": 3,
          "label": "Début formation des choux → Récolte",
          "kc": 1.3
        }
      ],
      "sets": [
        {
          "months": [
            3,
            4,
            5,
            6,
            7,
            8
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 35
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 50
              },
              "estimated": true
            }
          ]
        },
        {
          "months": [
            1,
            2,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 155
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Booij, 1987 (J50 estimé) ; FAO-56 « Crucifères », octobre-novembre"
  },
  {
    "id": "criiam-courgette",
    "name": "Courgette",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Floraison",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "Floraison → Mi-récolte",
          "kc": 1
        },
        {
          "rank": 3,
          "label": "Mi-récolte → Fin récolte",
          "kc": 0.7
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 20
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "mid-harvest"
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "FAO-56, mai-juin ; Chambre d'agriculture PACA, 2018"
  },
  {
    "id": "criiam-fraisier",
    "name": "Fraisier non remontant",
    "source": "criiam",
    "curve": {
      "shape": "calendar",
      "stages": [
        {
          "rank": 1,
          "label": "Départ végétation → Début floraison",
          "kc": 0.4,
          "start": "02-15",
          "estimated": true
        },
        {
          "rank": 2,
          "label": "Début floraison → Floraison",
          "kc": 0.6,
          "start": "03-20",
          "estimated": true
        },
        {
          "rank": 3,
          "label": "Floraison → Grossissement fruits",
          "kc": 0.9,
          "start": "04-10",
          "estimated": true
        },
        {
          "rank": 4,
          "label": "Grossissement fruits → Récolte",
          "kc": 0.7,
          "start": "05-01",
          "estimated": true
        }
      ],
      "end": "06-30",
      "establishment": null
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Estimation sans source"
  },
  {
    "id": "criiam-fraisier-remontant",
    "name": "Fraisier remontant",
    "source": "criiam",
    "curve": {
      "shape": "calendar",
      "stages": [
        {
          "rank": 1,
          "label": "Départ végétation → Début floraison",
          "kc": 0.4,
          "start": "02-15",
          "estimated": true
        },
        {
          "rank": 2,
          "label": "Début floraison → Floraison",
          "kc": 0.6,
          "start": "03-20",
          "estimated": true
        },
        {
          "rank": 3,
          "label": "Floraison → Grossissement fruits",
          "kc": 0.9,
          "start": "04-10",
          "estimated": true
        },
        {
          "rank": 4,
          "label": "Grossissement fruits → Récolte",
          "kc": 0.7,
          "start": "05-01",
          "estimated": true
        }
      ],
      "end": "09-30",
      "establishment": null
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "Estimation sans source"
  },
  {
    "id": "criiam-haricot",
    "name": "Haricot",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "30 j après levée → Floraison",
          "kc": 0.6
        },
        {
          "rank": 2,
          "label": "Floraison → Formation gousses",
          "kc": 0.8
        },
        {
          "rank": 3,
          "label": "Formation gousses → Récolte",
          "kc": 1
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 40
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 50
              },
              "estimated": true
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 16,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "SUAMME, 2012 ; CROPTIME, Oregon State, 2020 ; J50 estimé ; levée : Harrington, 15 °C"
  },
  {
    "id": "criiam-melon",
    "name": "Melon",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Début floraison",
          "kc": 0.4
        },
        {
          "rank": 2,
          "label": "Début floraison → Nouaison",
          "kc": 0.6
        },
        {
          "rank": 3,
          "label": "Nouaison → Grossissement fruits",
          "kc": 1
        },
        {
          "rank": 4,
          "label": "Grossissement fruits → En cours de récolte",
          "kc": 0.65
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 25
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 45
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "first-harvest"
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "FAO-56, mai ; Civam Bio 66, 2025 ; Utah State, 2020"
  },
  {
    "id": "criiam-oignon",
    "name": "Oignon",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Levée → 30 j",
          "kc": 0.6
        },
        {
          "rank": 2,
          "label": "30 → 60 j",
          "kc": 0.8
        },
        {
          "rank": 3,
          "label": "60 j → Début maturité",
          "kc": 1
        },
        {
          "rank": 4,
          "label": "Début maturité → 20 j avant récolte",
          "kc": 1.1
        },
        {
          "rank": 5,
          "label": "20 j avant récolte → Récolte",
          "kc": 0.5
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "emergence",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "emergence",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "emergence",
                "days": 60
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 40
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 20
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 7,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "CRIIAM ; FAO-56, phase de fin de 40 j ; levée : Harrington, 15 °C"
  },
  {
    "id": "criiam-poireau",
    "name": "Poireau",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Reprise → Récolte",
          "kc": 0.7
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "CRIIAM"
  },
  {
    "id": "criiam-poivron",
    "name": "Poivron",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Début floraison",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "Début floraison → Croissance 3e étage",
          "kc": 0.6
        },
        {
          "rank": 3,
          "label": "Croissance 3e étage → Mi-récolte",
          "kc": 0.7
        },
        {
          "rank": 4,
          "label": "Mi-récolte → Fin récolte",
          "kc": 0.6
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 50
              },
              "estimated": true
            },
            {
              "anchor": {
                "from": "mid-harvest"
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "FAO-56, avril-juin ; 3e étage : estimation sans source"
  },
  {
    "id": "criiam-pomme-de-terre",
    "name": "Pomme de terre",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Levée → 20 j",
          "kc": 0.5
        },
        {
          "rank": 2,
          "label": "20 j → Fin tubérisation",
          "kc": 1.1
        },
        {
          "rank": 3,
          "label": "Fin tubérisation → 20 j avant récolte",
          "kc": 0.6
        },
        {
          "rank": 4,
          "label": "20 j avant récolte → Récolte",
          "kc": 0
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "emergence",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "emergence",
                "days": 20
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 30
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "before-harvest",
                "days": 20
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 25,
      "planting": 25
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "CRIIAM ; FAO-56, phase de fin de 30 j ; Chambre d'agriculture du Rhône, 2013 ; levée : Université de l'Idaho, bulletin 789"
  },
  {
    "id": "criiam-salade-ete",
    "name": "Salade d'été",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Début croissance active",
          "kc": 0.4
        },
        {
          "rank": 2,
          "label": "Début croissance active → Récolte",
          "kc": 0.7
        }
      ],
      "sets": [
        {
          "months": [
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 20
              },
              "estimated": false
            }
          ]
        },
        {
          "months": [
            1,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": false
            }
          ]
        },
        {
          "months": [
            2
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 35
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 4,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "FAO-56 laitue, Méditerranée, avril, novembre-janvier, février ; levée : Harrington, 15 °C"
  },
  {
    "id": "criiam-tomate",
    "name": "Tomate",
    "source": "criiam",
    "curve": {
      "shape": "steps",
      "stages": [
        {
          "rank": 1,
          "label": "Plantation → Reprise",
          "kc": 0.2
        },
        {
          "rank": 2,
          "label": "Reprise → Floraison 3e bouquet",
          "kc": 0.6
        },
        {
          "rank": 3,
          "label": "Floraison 3e bouquet → Mi-récolte",
          "kc": 0.9
        },
        {
          "rank": 4,
          "label": "Mi-récolte → Fin culture",
          "kc": 0.7
        }
      ],
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": [
            {
              "anchor": {
                "from": "implantation",
                "days": 0
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 15
              },
              "estimated": false
            },
            {
              "anchor": {
                "from": "implantation",
                "days": 30
              },
              "estimated": true
            },
            {
              "anchor": {
                "from": "mid-harvest"
              },
              "estimated": false
            }
          ]
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.criiamsud.fr/coefficients_culturaux",
    "surveyedOn": "2026-10-29",
    "datesSource": "de Koning, Wageningen, 1994 ; J30 estimé"
  },
  {
    "id": "fao-brocoli",
    "name": "Brocoli",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 1.05,
      "kcEnd": 0.95,
      "abatement": 1,
      "sets": [
        {
          "months": [
            3,
            4,
            5,
            6,
            7,
            8
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 20,
            "late": 10
          }
        },
        {
          "months": [
            1,
            2,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 30,
            "development": 35,
            "mid": 90,
            "late": 40
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56 « Crucifères », Méditerranée, avril et octobre-novembre"
  },
  {
    "id": "fao-celeri",
    "name": "Céleri",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 1.05,
      "kcEnd": 1,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 25,
            "development": 40,
            "mid": 45,
            "late": 15
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, avril, Méditerranée"
  },
  {
    "id": "fao-concombre",
    "name": "Concombre",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.6,
      "kcMid": 1,
      "kcEnd": 0.75,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 40,
            "late": 15
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, juin-août, région aride seulement"
  },
  {
    "id": "fao-cruciferes",
    "name": "Crucifères (choux)",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 1.05,
      "kcEnd": 0.95,
      "abatement": 1,
      "sets": [
        {
          "months": [
            3,
            4,
            5,
            6,
            7,
            8
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 20,
            "late": 10
          }
        },
        {
          "months": [
            1,
            2,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 30,
            "development": 35,
            "mid": 90,
            "late": 40
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56 « Crucifères », Méditerranée, avril et octobre-novembre"
  },
  {
    "id": "fao-epinard",
    "name": "Épinard",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 1,
      "kcEnd": 0.95,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 20,
            "development": 20,
            "mid": 15,
            "late": 5
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 7,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, avril ou septembre-octobre, Méditerranée ; levée : Harrington, 15 °C"
  },
  {
    "id": "fao-feve",
    "name": "Fève",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.5,
      "kcMid": 1.15,
      "kcEnd": 1.1,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 90,
            "development": 45,
            "mid": 40,
            "late": 0
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, novembre, Europe"
  },
  {
    "id": "fao-navet",
    "name": "Navet",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.5,
      "kcMid": 1.1,
      "kcEnd": 0.95,
      "abatement": 1,
      "sets": [
        {
          "months": [
            4,
            5,
            6,
            7,
            8
          ],
          "value": {
            "initial": 15,
            "development": 25,
            "mid": 20,
            "late": 10
          }
        },
        {
          "months": [
            1,
            2,
            3,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 25,
            "development": 30,
            "mid": 25,
            "late": 10
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 3,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, durées de la betterave potagère, avril-mai et février-mars (D-054) ; levée : Harrington, 15 °C"
  },
  {
    "id": "fao-oignon-vert",
    "name": "Oignon vert",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 1,
      "kcEnd": 1,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 25,
            "development": 30,
            "mid": 10,
            "late": 5
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, avril-mai, Méditerranée"
  },
  {
    "id": "fao-pasteque",
    "name": "Pastèque",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.4,
      "kcMid": 1,
      "kcEnd": 0.75,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 30,
            "late": 30
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, avril, Italie"
  },
  {
    "id": "fao-patate-douce",
    "name": "Patate douce",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.5,
      "kcMid": 1.15,
      "kcEnd": 0.65,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 60,
            "late": 40
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, avril, Méditerranée"
  },
  {
    "id": "fao-petit-pois",
    "name": "Petit pois",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.5,
      "kcMid": 1.15,
      "kcEnd": 1.1,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 15,
            "development": 25,
            "mid": 35,
            "late": 15
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 9,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, mai, Europe ; levée : Harrington, 15 °C"
  },
  {
    "id": "fao-potiron",
    "name": "Potiron, courge d'hiver",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.5,
      "kcMid": 1,
      "kcEnd": 0.8,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 20,
            "development": 30,
            "mid": 30,
            "late": 20
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 0,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, mars ou août, Méditerranée"
  },
  {
    "id": "fao-radis",
    "name": "Radis",
    "source": "fao56",
    "curve": {
      "shape": "trapezoid",
      "kcInitial": 0.7,
      "kcMid": 0.9,
      "kcEnd": 0.85,
      "abatement": 1,
      "sets": [
        {
          "months": [
            1,
            2,
            3,
            4,
            5,
            6,
            7,
            8,
            9,
            10,
            11,
            12
          ],
          "value": {
            "initial": 5,
            "development": 10,
            "mid": 15,
            "late": 5
          }
        }
      ]
    },
    "emergenceDelayDays": {
      "direct-sowing": 6,
      "planting": 0
    },
    "sourceUrl": "https://www.fao.org/4/X0490E/x0490e0b.htm",
    "surveyedOn": "2026-10-31",
    "datesSource": "FAO-56, mars-avril, Méditerranée et Europe ; levée : Harrington, 15 °C"
  }
];
