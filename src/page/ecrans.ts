// Les écrans de la page « Réglages » (docs/PROPOSITION-9.md § 4, session 9b) : aucun script. En lecture seule ici ; quand la
// personne peut modifier (session 9c), `formulaires.ts` donne le contenu de l'écran à la place.
// Fonction pure sur ce que `lireReglages` a lu. Tout texte passe par `e()`. Une valeur inconnue s'écrit « inconnu », jamais 0.
import type { ExceptionZones, VanneZones, Zones } from '../kc/calcul.ts';
import type { Especes } from '../kc/especes.ts';
import { lireHeuresPlan } from '../plan/heures-plan.ts';
import type { RefProgramme, Solem } from '../plan/solem.ts';
import type { InfoVersion } from '../reglages/depot.ts';
import type { ReglageEffectif } from '../reglages/memoire.ts';
import type { ConfigSol } from '../sol/config.ts';
import { erreursDuSol, reserveCommune, reserveDeVanne } from '../sol/reserve.ts';
import { intensiteSysteme } from '../zones/intensite.ts';

export type Lecture = {
  source: 'vrai' | 'faux';
  saison: string | null;
  ou: 'config' | 'donnees';
  /** Ce qui n'a pas pu être lu, et les alertes des réglages. */
  aVerifier: string[];
  interdictions: string | null;
  zones: (Zones & { jardins_sans_vanne?: unknown }) | null;
  solem: Solem | null;
  effectifs: ReglageEffectif[];
  sol: ConfigSol | null;
  especes: Especes | null;
  /** Espèces du plan OTF gardé qui n'ont pas de culture de référence ; `null` : aucun plan gardé. */
  sansReference: string[] | null;
  versions: Array<InfoVersion & { actuelle: boolean }>;
  /** Un plan OTF est gardé ici : les noms des jardins sont vérifiés. */
  planLu: boolean;
  /** Application d'essai : jour de la copie importée (« aucune » : rien d'importé) ; `null` : les réglages du pont lui-même. */
  copie: string | null;
};

export const e = (v: unknown): string => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const chiffre = (v: number | null | undefined, unite = '') => (typeof v === 'number' ? `${String(Math.round(v * 100) / 100).replace('.', ',')}${unite ? ` ${unite}` : ''}` : 'inconnu');
const nomSysteme = (s: string) => s.replaceAll('_', ' ');
const nomVanne = (entite: string) => entite.replace(/^valve\./, '').replaceAll('_', ' ');
const programmateur = (i: string) => i.replace(/^switch\./, '').replace(/_arrosage_active$/, '').replaceAll('_', ' ');
const nomProgramme = (r: RefProgramme) => `${programmateur(r.interrupteur)} « ${r.programme} »`;

/** Une ligne : intitulé, valeur, précision. */
const ligne = (nom: string, valeur: string, note = '') => `<li><div><b>${e(nom)}</b>${note ? `<small>${e(note)}</small>` : ''}</div><span>${e(valeur)}</span></li>`;
const liste = (lignes: string[], vide: string) => (lignes.length ? `<ul>${lignes.join('')}</ul>` : `<p class="vide">${e(vide)}</p>`);
export const bloc = (titre: string, contenu: string) => `<section><h2>${e(titre)}</h2>${contenu}</section>`;
const PAS_LU = '<p class="vide">Pas lisible : voir « À vérifier » sur l’accueil.</p>';

const PAGES = {
  semaine: 'Cette semaine', vannes: 'Vannes et zones', programmes: 'Programmes et ordre', types: "Types d'arrosage",
  sol: 'Sol', cultures: 'Cultures', saison: 'Saison', ha: 'Home Assistant', versions: 'Versions et sauvegarde',
} as const;
export type NomPage = keyof typeof PAGES;
export const estPage = (n: string): n is NomPage => Object.hasOwn(PAGES, n);

const reglages = (l: Lecture, filtre: RegExp) => l.effectifs.filter((r) => filtre.test(r.id)).map((r) => ligne(r.nom, r.valeur));
const jardinsSansVanne = (z: Lecture['zones']) => (Array.isArray(z?.jardins_sans_vanne) ? z.jardins_sans_vanne.map(String) : []);

const exception = (x: ExceptionZones) => {
  const { jardin, planche, systeme, paillage } = x as { jardin?: string; planche?: unknown; systeme?: string; paillage?: unknown };
  return ligne(`${jardin ? `${jardin} · ` : ''}planche ${String(planche ?? '?')}`, [systeme ? nomSysteme(systeme) : '', paillage ? 'paillée' : ''].filter(Boolean).join(', ') || 'à part');
};
function vanne(z: Zones, v: VanneZones, station: number | null): string {
  const mesure = typeof v.intensites?.[v.systeme] === 'number';
  const intensite = intensiteSysteme(v, z.systemes, v.systeme);
  return `<ul>${ligne(`${station === null ? '' : `${station} · `}${nomVanne(v.entite)}`, nomSysteme(v.systeme), v.jardins_otf.join(', ') || 'aucun jardin')}`
    + ligne('Débit', chiffre(intensite, 'mm/h'), `${mesure ? 'mesuré sur cette vanne' : 'comme le type'}${v.type === 'verger' ? ' ; sur toute la bande, plus fort sur les lignes' : ''}`)
    + (v.type === 'verger' ? ligne('Surface des lignes', chiffre(v.surface_lignes_m2, 'm²')) : '')
    + `${(v.exceptions ?? []).map(exception).join('')}</ul>`;
}

const ECRANS: Record<NomPage, (l: Lecture) => string> = {
  semaine: (l) => (!l.solem ? PAS_LU : bloc('Ce que le pont interdit', `<p>${e(l.interdictions ?? 'inconnu : pas de plan possible')}</p>`)
    + bloc('Heures', liste(reglages(l, /^(debut|fin)_|^heure_limite$/), 'Aucune heure réglée.'))
    + bloc('Interdictions', liste(reglages(l, /^(plage|interdit)_/), 'Les jours sont choisis à la main dans Solem.'))
    + bloc('Durées max', liste(reglages(l, /^duree_max_/), 'Aucune.'))),
  vannes: (l) => {
    const { zones: z, solem } = l;
    if (!z || !solem) return PAS_LU;
    const faites = new Set<string>();
    const parProgramme = solem.programmes.map((p) => bloc(nomProgramme(p), p.stations.map((s) => {
      const v = z.vannes.find((x) => x.entite === s.vanne);
      if (v) faites.add(v.entite);
      return v ? vanne(z, v, s.station) : '';
    }).join('')));
    const reste = z.vannes.filter((v) => !faites.has(v.entite));
    return parProgramme.join('') + (reste.length ? bloc('Dans aucun programme', reste.map((v) => vanne(z, v, null)).join('')) : '')
      + bloc('Jardins sans vanne', liste(jardinsSansVanne(z).map((j) => ligne(j, 'pas arrosé')), 'Aucun.'));
  },
  programmes: ({ solem }) => {
    if (!solem) return PAS_LU;
    const ch = solem.enchainement;
    const rang = (r: RefProgramme, i: number) => {
      const p = solem.programmes.find((x) => x.interrupteur === r.interrupteur && x.programme === r.programme);
      return ligne(`${i + 1} · ${nomProgramme(r)}`, p ? `max ${chiffre(p.minutes_max, 'min')}` : 'inconnu', p ? `${p.stations.length} station(s)` : '');
    };
    return bloc('Qui choisit les jours', `<p>${solem.choix_jours === 'pont' ? 'Le pont.' : 'Toi, dans Solem.'}</p>`)
      + (ch ? bloc('Le jour', liste([...ch.ordre.map(rang), ligne('Début', ch.debut?.join(', ') ?? 'celui du premier programme'), ligne('Fin au plus tard', ch.heure_limite ?? 'aucune'), ligne('Pause entre deux', chiffre(ch.marge_min, 'min'))], ''))
        : bloc('Le jour', '<p class="vide">Pas d’enchaînement : chaque programme garde ses heures.</p>'))
      + (ch?.nuit ? bloc('La nuit', liste([...ch.nuit.ordre.map(rang), ligne('De', ch.nuit.debut), ligne('À', ch.nuit.fin), ligne('Pause entre deux', chiffre(ch.nuit.marge_min, 'min'))], '')) : '')
      + bloc('Jamais touchés', liste([...(ch?.exclus ?? []).map((r) => ligne(nomProgramme(r), 'exclu')), ...solem.programmes.filter((p) => p.observation_seulement).map((p) => ligne(nomProgramme(p), 'en observation'))], 'Aucun.'));
  },
  types: ({ zones: z, solem }) => (z ? bloc('Débits et fréquence', liste(Object.entries(z.systemes).map(([s, mm]) => {
    const f = solem?.frequence?.systemes[s];
    const dose = f as { dose_min_mm?: number; dose_max_mm?: number | null } | undefined;
    return ligne(nomSysteme(s), chiffre(mm, 'mm/h'), f ? `au plus tous les ${f.ecart_max_jours} jours ; dose min ${chiffre(dose?.dose_min_mm, 'mm')}, max ${typeof dose?.dose_max_mm === 'number' ? chiffre(dose.dose_max_mm, 'mm') : 'calculée'}` : '');
  }), 'Aucun type.') + '<p class="note">Toutes les durées dépendent de ces débits. Des pots droits, 15 minutes d’arrosage : la hauteur d’eau en mm × 4 donne le débit.</p>') : PAS_LU),
  sol: ({ sol, zones: z }) => (sol ? bloc('Réserve commune', liste([
    ...([['Jardins', 'plein_champ'], ['Vergers', 'verger']] as const).map(([nom, type]) => { const r = reserveCommune(sol, type); return ligne(`${nom} : réserve d'eau`, chiffre(r.ru_mm, 'mm'), r.source); }),
    ligne('Jardins : eau facile à prendre', chiffre(sol.part_facile * reserveCommune(sol, 'plein_champ').ru_mm, 'mm'), `part facile ${chiffre(sol.part_facile)}`), ligne('Début du suivi', sol.debut_suivi ?? 'date du premier calcul'),
  ], '')) + (z ? bloc('Réserve de chaque jardin', liste(z.vannes.map((v) => {
    const faux = v.sol ? erreursDuSol(v.sol) : [];
    const r = faux.length ? null : reserveDeVanne(sol, v);
    return ligne(v.jardins_otf.join(', ') || nomVanne(v.entite), r ? `${Math.round(r.ru_mm)} mm` : 'inconnu', r?.source ?? faux.join(' '));
  }), '')) : '') + bloc('Expert', liste([ligne('Cible', chiffre(sol.cible_part_raw)), ligne('Vanne figée après', chiffre(sol.ouverture_max_min, 'min')), ligne('Jour inconnu si vanne injoignable plus de', chiffre(sol.indisponible_max_min, 'min'))], '')) : PAS_LU),
  cultures: ({ especes, sansReference }) => (especes ? bloc('Cultures sans Kc', sansReference ? liste(sansReference.map((x) => ligne(x, 'à rattacher')), 'Aucune.') : '<p class="vide">Pas vérifié : aucun plan OTF lisible ici.</p>')
    + bloc('Cultures connues', liste([...especes.parNom].sort(([a], [b]) => a.localeCompare(b, 'fr')).map(([n, r]) => (r.kind === 'engrais_vert' ? ligne(n, 'engrais vert') : ligne(n, r.culture.name, r.analogie ? 'par analogie, à valider' : ''))), 'Aucune.')) : PAS_LU),
  saison: (l) => bloc('Saison OTF', `<p>${e(l.saison ?? 'pas réglée')}</p>`)
    + (!l.zones || !l.solem ? PAS_LU : bloc("Type d'arrosage", liste(reglages(l, /^type_arrosage_/), 'Aucun choix.'))
    + bloc('Levée des semis directs', l.zones.semis_direct ? liste([...reglages(l, /^semis_jours$/), ligne('Type', nomSysteme(l.zones.semis_direct.systeme))], '') : '<p class="vide">Rien n’est déduit des semis.</p>')
    + bloc('Engrais verts et vergers', liste(reglages(l, /^(arroser_engrais_verts|surface_lignes_)/), 'Aucun.'))),
  ha: ({ solem }) => {
    if (!solem) return PAS_LU;
    const { heures: h } = lireHeuresPlan({ reglages: solem.reglages });
    return bloc('Quand le plan est calculé et proposé', liste([ligne('Dimanche : calcul', h.calcul_dimanche), ligne('Dimanche : proposition', h.proposition_dimanche), ligne('Mercredi : calcul et proposition', h.mercredi)], ''))
      + bloc('Le téléphone à prévenir', `<p>${e(solem.reglages.telephone ?? 'pas choisi')}</p>`);
  },
  versions: (l) => (l.ou === 'config' ? bloc('Versions', '<p>Les réglages sont dans les fichiers de config/. Les versions commencent avec la migration.</p>')
    : bloc('Versions', liste([...l.versions].reverse().map((v) => ligne(`${v.numero} · ${v.quoi.join(' ; ')}`, v.actuelle ? 'sert' : '', `${v.le.slice(0, 16).replace('T', ' ')} UTC · ${v.qui}${v.par ? ` · ${v.par}` : ''}`)), 'Aucune.'))),
};

const resumes: Record<NomPage, (l: Lecture) => string> = {
  semaine: () => 'heures, interdits', vannes: (l) => (l.zones ? `${l.zones.vannes.length} vannes` : '?'), programmes: (l) => (l.solem ? String(l.solem.programmes.length) : '?'),
  types: (l) => (l.zones ? String(Object.keys(l.zones.systemes).length) : '?'), sol: (l) => (l.sol ? `${chiffre(reserveCommune(l.sol, 'plein_champ').ru_mm)} / ${chiffre(reserveCommune(l.sol, 'verger').ru_mm)} mm` : '?'),
  cultures: (l) => (l.especes ? `${l.especes.parNom.size} espèces` : '?'), saison: (l) => l.saison ?? '?', ha: () => 'heures, téléphone, fichiers', versions: (l) => (l.ou === 'donnees' ? String(l.versions.length) : ''),
};

export const STYLE = `:root{color-scheme:light dark;--f:#f4f6f3;--c:#fff;--t:#1d2a20;--d:#5b6b5f;--b:#d9e0d9;--v:#2f7d4f}
@media(prefers-color-scheme:dark){:root{--f:#131814;--c:#1d241f;--t:#e6ece7;--d:#9fb0a4;--b:#323d35;--v:#7cc99a}}
*{box-sizing:border-box}body{margin:0;background:var(--f);color:var(--t);font:16px/1.45 system-ui,sans-serif}main{max-width:640px;margin:auto;padding:16px}
h1{font-size:1.3rem;margin:4px 0 12px}h2{font-size:1rem;margin:0 0 6px;color:var(--v)}section{background:var(--c);border:1px solid var(--b);border-radius:12px;padding:12px 14px;margin:0 0 12px}
ul{list-style:none;margin:0 0 8px;padding:0}li{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid var(--b)}li:first-child{border-top:0}li div{min-width:0;overflow-wrap:anywhere}li span{text-align:right;overflow-wrap:break-word;max-width:50%;flex-shrink:0}
small{display:block;color:var(--d)}p{margin:4px 0;overflow-wrap:anywhere}.vide,.note{color:var(--d)}a{color:var(--v)}
li.case{align-items:center;flex-wrap:wrap}.cultures{flex:1 1 100%}.cultures small{display:block}li label{flex:1 1 45%;min-width:0;overflow-wrap:anywhere}input,select,button{font:inherit;color:inherit;background:var(--f);border:1px solid var(--d);border-radius:8px;min-height:44px;padding:6px 10px;max-width:100%}
li input[type=text]{width:6.5em;text-align:right}li input.long{width:100%;text-align:left}li select{flex:0 1 auto;max-width:55%}li select.long{flex:1 1 100%;max-width:100%}input[type=checkbox]{width:26px;height:26px;min-height:0}button{background:var(--v);color:var(--f);border:0;font-weight:600;padding:10px 18px;margin:0 8px 8px 0}button.second{background:none;color:var(--v);border:1px solid var(--v)}
.alerte{border-color:#c0392b}.alerte h2,.refus{color:#c0392b}.refus{flex-basis:100%;font-size:.9rem}@media(prefers-color-scheme:dark){.alerte h2,.refus{color:#ff9d8f}}
nav a{display:flex;justify-content:space-between;align-items:center;min-height:48px;gap:12px;text-decoration:none;color:var(--t);border-top:1px solid var(--b)}nav a:first-child{border-top:0}nav span{color:var(--d)}nav .sol{color:var(--t);min-width:0}nav .sol+span{flex-shrink:0}summary{color:var(--v);font-weight:700;min-height:32px;cursor:pointer}.retour{display:inline-block;padding:10px 12px 10px 0}`;

/** Ce que la page dit en bas, et ce qui remplace ou précède l'écran (session 9c). */
export type Modification = { bas: string; avant: string; contenu: string | null };
const LECTURE_SEULE: Modification = { bas: 'Lecture seule : rien ne se change ici, rien n’est envoyé à Solem.', avant: '', contenu: null };

/** Une page entière. */
export const page = (titre: string, contenu: string, bas: string) => `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(titre)}</title><style>${STYLE}</style></head>
<body><main>${contenu}<p class="note">${e(bas)}</p></main></body></html>
`;

export function rendre(l: Lecture, nom: NomPage | 'accueil', m: Modification = LECTURE_SEULE): string {
  // Liens relatifs, sans « / » devant : la page marche sous n'importe quel préfixe donné par Home Assistant.
  if (nom !== 'accueil') return page(PAGES[nom], `<a class="retour" href="./">‹ Accueil</a><h1>${e(PAGES[nom])}</h1>${m.avant}${m.contenu ?? ECRANS[nom](l)}`, m.bas);
  return page('Pont OTF · Réglages', `<h1>Pont OTF · Réglages</h1>${m.avant}`
    + bloc(l.aVerifier.length ? `À vérifier (${l.aVerifier.length})` : 'Tout est lisible', (l.aVerifier.length ? `<ul>${l.aVerifier.map((a) => `<li><div>${e(a)}</div></li>`).join('')}</ul>` : '')
      + (l.planLu ? '' : '<p class="note">Aucun plan OTF gardé ici : les noms des jardins ne sont pas vérifiés.</p>')
      + (l.copie ? `<p><b>${l.copie === 'aucune' ? 'Aucune copie des réglages de la ferme n’est importée.' : `Copie importée le ${e(l.copie)}.`}</b> Le pont qui arrose ne lit pas cette copie.</p>` : '')
      + `<p class="note">${l.source === 'faux' ? 'Essai avec le faux plan : données inventées.' : 'Réglages de la ferme.'} À blanc ou en réel : c’est Home Assistant qui le dit.</p>`)
    + `<section><nav>${(Object.keys(PAGES) as NomPage[]).map((n) => `<a href="./${n}"><b>${e(PAGES[n])}</b><span>${e(resumes[n](l))} ›</span></a>`).join('')}</nav></section>`, m.bas);
}
