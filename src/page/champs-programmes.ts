// L'écran « Programmes et ordre » (session 9e, docs/PROPOSITION-9.md § 4.3) : qui choisit les jours, l'ordre du jour et de la nuit,
// et chaque programme (nom, programmateur, stations, durées, heures déclarées) ; en ajouter, en retirer. Fonctions pures.
// Une vanne n'a qu'une station : lui donner un numéro ici l'enlève de son ancien programme. Rien n'est envoyé à Solem.
import { isDeepStrictEqual } from 'node:util';
import { nomLisible } from '../plan/calcul.ts';
import { JOURS_SEMAINE, type Departs, type JourSemaine } from '../plan/departs.ts';
import { ORDRE_JOURS, trierJours } from '../plan/frequence.ts';
import { MINUTES_MAX_PERMIS, type RefProgramme } from '../plan/solem.ts';
import { MARGE_OUVERTURE_MIN } from '../reglages/definitions.ts';
import { isValidDateKey } from '../repris/dates.ts';
import { estObjet } from '../zones/commun.ts';
import { cle, nomDEntite, type Ou } from './champs-vannes.ts';
import { choix, nombre, ouiNon, virgule, type Champ, type Cible, type EnService, type Liste } from './champs.ts';

/** Un programme tel qu'écrit dans solem.yaml (déjà contrôlé). */
type Brut = {
  interrupteur: string; programme: string; departs?: Departs | null; minutes_min?: number | null; minutes_max?: number | null; ouverture_max_min?: number | null;
  observation_seulement?: boolean; capteur_programmation?: string | null; stations: Array<{ vanne: string; station: number }>;
};
type Bloc = Record<string, unknown>;
const programmesDe = (c: Cible) => c.solem.programmes as Brut[];
const chaineDe = (c: Cible): Bloc | null => (estObjet(c.solem.enchainement) ? c.solem.enchainement : null);
const nuitDe = (ch: Bloc | null): Bloc | null => (estObjet(ch?.nuit) ? ch.nuit : null);
const refs = (v: unknown) => (Array.isArray(v) ? (v as RefProgramme[]) : []);
const meme = (a: RefProgramme) => (b: RefProgramme) => a.interrupteur === b.interrupteur && a.programme === b.programme;
const ref = (p: RefProgramme): RefProgramme => ({ interrupteur: p.interrupteur, programme: p.programme });
/** Solem retrouve un nom sans regarder les majuscules : « programme a » et « Programme A » seraient confondus. */
const memeNom = (a: RefProgramme, b: RefProgramme) => a.interrupteur === b.interrupteur && [a, b].map((x) => x.programme.trim().replace(/\s+/g, ' ').toLowerCase()).every((x, _, l) => x === l[0]);
const NUIT_EN_ATTENTE = 'la nuit ne sert que si le pont choisit les jours : en attendant, le pont ne propose rien pour ces programmes, et Solem continue avec leurs derniers jours, heures et durées : les vérifier dans l’application Solem';
export const nomDeProgramme = (p: RefProgramme) => `${nomLisible(p.interrupteur)}, « ${p.programme} »`;
const RIEN: Champ['poser'] = () => {};

const JOURS = 'Qui choisit les jours ?';
const PLACES = 'La place de chaque programme';
const LE_JOUR = 'Le jour';
const LA_NUIT = 'La nuit';
const PROGRAMME = 'Le programme dans Solem';
const STATIONS = 'Stations : quelle sortie ouvre quelle vanne';
const DUREES = 'Durées permises';
/** « Plus : » devant un titre : la partie est repliée. */
const DECLARES = 'Plus : heures et jours notés dans Solem';
const TECHNIQUE = 'Plus : réglages techniques';
const RETIRER = 'Plus : retirer ce programme';

/** Sous le titre de chaque partie, sans mot technique. */
export const AIDES_PROGRAMMES: Record<string, string[]> = {
  [JOURS]: [
    '« Le pont » : chaque semaine, il choisit les jours, les heures et les minutes, puis te les propose. Rien ne part sans ton « Valider ».',
    '« Moi » : tu gardes les jours réglés dans l’application Solem ; le pont calcule seulement les minutes et, si les programmes se suivent, les heures.',
  ],
  [PLACES]: [
    'La pompe est commune : les programmes partent l’un après l’autre, jamais deux ensemble. Le n° 1 part en premier.',
    'Pour échanger deux programmes, change les deux, puis « Vérifier ». Un numéro sauté ne gêne pas.',
    '« Jamais touché » : le pont ne propose rien pour lui, et Solem continue avec ses propres réglages.',
  ],
  [LE_JOUR]: ['Tous les programmes du jour doivent tenir entre ces deux heures. S’ils ne tiennent pas, le pont le dit et ne propose pas d’heures.'],
  [LA_NUIT]: [
    'Souvent pour les vergers : de longs arrosages au goutte-à-goutte, à la suite, sans gêner la journée. La nuit commence après la fin du jour, et finit avant son début.',
    'Elle ne sert que si « Le pont » choisit les jours.',
  ],
  [PROGRAMME]: ['Le pont retrouve le programme par son nom. S’il n’est pas écrit exactement comme dans l’application Solem, Home Assistant refuse l’envoi.'],
  [STATIONS]: [
    'Chaque sortie du programmateur a un numéro, la « station ». Écris à côté de chaque vanne le numéro de la sortie où elle est branchée. L’application Solem montre ces numéros.',
    'Vide : la vanne n’est pas dans ce programme. Une erreur ici arrose le mauvais jardin : après l’enregistrement, ouvre la station à la main et regarde ce qui est mouillé.',
  ],
  [DUREES]: ['Des limites de sécurité, pour chaque station et chaque arrosage. Le pont reste toujours entre les deux. S’il faut plus d’eau, il ajoute un jour s’il le peut, et dit ce qui manque.'],
  [DECLARES]: ['Recopie ici ce que montre l’application Solem. Quand le pont choisit les jours, cela sert seulement à vérifier l’eau déjà donnée, si Home Assistant ne montre pas les programmes de Solem.'],
  [TECHNIQUE]: ['À laisser tel quel, sauf si le pont ou Home Assistant le demande.'],
  [RETIRER]: ['Le pont oublie ce programme. Il n’est pas effacé dans Solem : là-bas, il continue d’arroser tant que tu ne l’arrêtes pas.'],
};

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const enHeures = (t: string) => [...new Set(t.split(/[\s,;]+/).filter(Boolean))].sort();
/** Une ou plusieurs heures dans la même case ; gardées en texte. */
const heures = (texte: string) => {
  const l = enHeures(texte);
  if (!l.every((h) => HEURE.test(h))) return { raison: 'écrire chaque heure avec quatre chiffres, comme 09:00, et une virgule entre deux heures' };
  return { valeur: l.length ? l.join(', ') : null };
};
const uneHeure = (texte: string) => (texte.trim() === '' ? { valeur: null } : HEURE.test(texte.trim()) ? { valeur: texte.trim() } : { raison: 'une heure est attendue, comme 09:00' });
const texteDebut = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '');
const enTexte = (v: unknown) => (typeof v === 'number' ? virgule(v) : typeof v === 'string' ? v : '');

/** La place d'un programme : `jour_2`, `nuit_1`, `heures` (garde ses heures, durée proposée) ou `jamais`. */
function placeDe(c: Cible, p: Brut): string {
  const ch = chaineDe(c);
  const rang = (l: RefProgramme[]) => l.findIndex(meme(p)) + 1;
  const [jour, nuit] = [rang(refs(ch?.ordre)), rang(refs(nuitDe(ch)?.ordre))];
  if (jour) return `jour_${jour}`;
  if (nuit) return `nuit_${nuit}`;
  return p.observation_seulement === true || c.solem.choix_jours === 'pont' ? 'jamais' : 'heures';
}
const JAMAIS = { valeur: 'jamais', libelle: 'jamais touché' };
const HEURES = { valeur: 'heures', libelle: 'garde ses heures' };
const dansLaChaine = (place: string) => /^(jour|nuit)/.test(place);
const SANS_DUREE = 'ses durées ne sont pas réglées : ouvrir ce programme plus haut, remplir « Durées permises », enregistrer, puis revenir ici';
const DUREES_ABSENTES = (p: Brut) => typeof p.minutes_min !== 'number' || typeof p.minutes_max !== 'number';

function liste(s: EnService): Liste {
  const brut = programmesDe(s.cible);
  const ch = chaineDe(s.cible);
  const nuit = nuitDe(ch);
  const pont = s.cible.solem.choix_jours === 'pont';
  const places = brut.map((p) => placeDe(s.cible, p));
  const rangs = brut.map((_, k) => k + 1);
  const options = [
    ...rangs.map((n) => ({ valeur: `jour_${n}`, libelle: `le jour, n° ${n}` })), ...rangs.map((n) => ({ valeur: `nuit_${n}`, libelle: `la nuit, n° ${n}` })),
    ...(pont ? [] : [HEURES]), JAMAIS,
  ];
  const libelle = (x: string) => options.find((o) => o.valeur === x)?.libelle ?? x;
  const modes = [{ valeur: 'pont', libelle: 'le pont' }, { valeur: 'declare', libelle: 'moi, dans Solem' }];
  const bloc = (c: Cible) => (c.solem.enchainement ??= {}) as Bloc;
  const blocNuit = (c: Cible) => (bloc(c).nuit ??= {}) as Bloc;
  const pause = nombre({ min: 0, max: 60, pas: 1 });
  const NOTE_PAUSE = '0 : sans pause, la pompe tourne d’une traite. Quelques minutes : si les programmateurs sont en retard l’un sur l’autre. Attention, une pause peut arrêter la pompe';
  const champs: Champ[] = [
    { id: 'jours', section: JOURS, genre: 'select', nom: 'Les jours sont choisis par', texte: pont ? 'pont' : 'declare', options: modes, lire: choix(modes), poser: (c, v) => { c.solem.choix_jours = v; } },
    {
      id: 'chaine', section: JOURS, genre: 'switch', nom: 'Faire partir les programmes à la suite', texte: ch && ch.actif !== false ? 'oui' : 'non', note: 'non : chaque programme garde ses heures dans Solem. Obligatoire si le pont choisit les jours',
      lire: ouiNon, poser: (c, v) => { bloc(c).actif = v; },
    },
    ...brut.map((p, k): Champ => ({ id: `place_${k}`, section: PLACES, genre: 'select', nom: nomDeProgramme(p), texte: places[k]!, options, muet: true, lire: choix(options), poser: RIEN })),
    {
      id: 'debut', section: LE_JOUR, genre: pont ? 'time' : 'text', nom: 'Premier départ', texte: texteDebut(ch?.debut), note: pont ? 'le n° 1 part à cette heure' : 'le n° 1 part à cette heure. Deux tours dans la journée : écrire les deux heures, comme 09:00, 13:00',
      vide: 'les heures du premier programme', lire: pont ? uneHeure : heures, poser: (c, v) => { const l = enHeures(String(v ?? '')); bloc(c).debut = l.length > 1 ? l : (l[0] ?? null); },
    },
    { id: 'heure_limite', section: LE_JOUR, genre: 'time', nom: 'Tout doit être fini à', texte: enTexte(ch?.heure_limite), note: 'par exemple 20:00, ou plus tôt en cas de restriction d’eau', vide: 'pas de limite, sauf minuit', lire: uneHeure, poser: (c, v) => { bloc(c).heure_limite = v; } },
    { id: 'pause', section: LE_JOUR, genre: 'number', nom: 'Pause entre deux programmes', texte: enTexte(ch?.marge_min ?? 2), unite: 'min', note: NOTE_PAUSE, lire: pause, poser: (c, v) => { bloc(c).marge_min = v; } },
    { id: 'debut_nuit', section: LA_NUIT, genre: 'time', nom: 'Premier départ, le soir', texte: enTexte(nuit?.debut), note: 'par exemple 22:00', vide: 'pas réglé', lire: uneHeure, poser: (c, v) => { blocNuit(c).debut = v; } },
    { id: 'fin_nuit', section: LA_NUIT, genre: 'time', nom: 'Tout doit être fini, le matin, à', texte: enTexte(nuit?.fin), note: 'par exemple 05:30', vide: 'pas réglé', lire: uneHeure, poser: (c, v) => { blocNuit(c).fin = v; } },
    { id: 'pause_nuit', section: LA_NUIT, genre: 'number', nom: 'Pause entre deux programmes', texte: enTexte(nuit?.marge_min ?? 2), unite: 'min', note: NOTE_PAUSE, lire: pause, poser: (c, v) => { blocNuit(c).marge_min = v; } },
  ];
  return {
    champs,
    finir(c, valeurs) {
      const refus: Record<string, string> = {};
      const change = (id: string) => valeurs[id] !== champs.find((x) => x.id === id)!.texte;
      const apres = chaineDe(c);
      const pontApres = c.solem.choix_jours === 'pont';
      const actif = apres !== null && apres.actif !== false;
      const pris = new Map<string, number>();
      const demandes = brut.map((_, k) => valeurs[`place_${k}`]!);
      for (const [k, x] of demandes.entries()) {
        if (!dansLaChaine(x)) continue;
        const autre = pris.get(x);
        if (autre !== undefined) refus[`place_${k}`] = `« ${libelle(x)} » est déjà la place de ${nomDeProgramme(brut[autre]!)}`;
        else pris.set(x, k);
      }
      // Les trous sont resserrés : n° 1 et n° 3 donnent n° 1 et n° 2.
      const ranger = (q: 'jour' | 'nuit') => demandes.flatMap((x, k) => (x.startsWith(`${q}_`) ? [{ k, n: Number(x.slice(5)) }] : [])).sort((a, b) => a.n - b.n).map((x) => x.k);
      const [jours, nuits] = [ranger('jour'), ranger('nuit')];
      const nouvelles = demandes.map((x, k) => (x.startsWith('jour_') ? `jour_${jours.indexOf(k) + 1}` : x.startsWith('nuit_') ? `nuit_${nuits.indexOf(k) + 1}` : x));
      const bouge = nouvelles.some((x, k) => x !== places[k]) || pontApres !== pont;
      if (!actif && pontApres) refus.chaine = 'quand le pont choisit les jours, les programmes partent toujours à la suite : cocher cette case';
      else if (!actif && nouvelles.some((x, k) => dansLaChaine(x) && x !== places[k])) refus.chaine = 'cocher cette case pour que la place des programmes serve';
      if (actif && !jours.length) refus.place_0 ??= 'il faut au moins un programme le jour';
      for (const [k, x] of nouvelles.entries()) {
        if (x === 'heures' && pontApres) refus[`place_${k}`] ??= 'quand le pont choisit les jours, un programme a un numéro (le jour ou la nuit), ou il n’est jamais touché';
        else if (bouge && x !== 'jamais' && DUREES_ABSENTES(brut[k]!)) refus[`place_${k}`] ??= SANS_DUREE;
      }
      const [debut, limite] = [enHeures(texteDebut(apres?.debut)), apres?.heure_limite];
      if (actif && pontApres) {
        if (debut.length !== 1) refus.debut = debut.length ? 'une seule heure quand le pont choisit les jours' : 'à remplir quand le pont choisit les jours';
        else if (typeof limite === 'string' && limite <= debut[0]!) refus.heure_limite = `doit venir après le premier départ (${debut[0]})`;
      }
      const n = nuitDe(apres);
      if (nuits.length) {
        for (const [id, k] of [['debut_nuit', 'debut'], ['fin_nuit', 'fin']] as const) if (typeof n?.[k] !== 'string') refus[id] = 'à remplir : un programme est placé la nuit';
        if (pontApres && typeof limite !== 'string') refus.heure_limite ??= 'à remplir : la nuit commence après la fin du jour';
        else if (pontApres && typeof n?.debut === 'string' && n.debut < (limite as string)) refus.debut_nuit = `la nuit doit commencer après la fin du jour (${String(limite)})`;
        if (pontApres && typeof n?.debut === 'string' && typeof n.fin === 'string' && debut.length === 1) {
          if (n.fin === n.debut) refus.fin_nuit = 'le début et la fin de la nuit sont les mêmes';
          else if (n.fin < n.debut && n.fin > debut[0]!) refus.fin_nuit = `la nuit doit finir avant le premier départ du jour (${debut[0]})`;
        }
      } else for (const id of ['debut_nuit', 'fin_nuit', 'pause_nuit']) if (change(id)) refus[id] = 'aucun programme n’est placé la nuit : en choisir un plus haut, ou remettre cette case comme avant';
      if (Object.keys(refus).length) return { changes: [], refus };
      const changes = nouvelles.flatMap((x, k) => (x === places[k] ? [] : [{
        id: `place_${k}`, texte: `${nomDeProgramme(brut[k]!)} : ${libelle(places[k]!)} → ${libelle(x)}`,
        ...(x === 'jamais' ? { consequence: 'un programme jamais touché continue dans Solem avec ses derniers jours, heures et durées : les vérifier dans l’application Solem' }
          : x.startsWith('nuit') && !pontApres ? { consequence: NUIT_EN_ATTENTE } : {}),
      }]));
      // Déjà la nuit, mais le pont ne choisit plus les jours : elle s'arrête, il faut le dire.
      const attendent = pont && !pontApres ? nuits.filter((k) => nouvelles[k] === places[k]) : [];
      if (attendent.length) changes.push({ id: 'jours', texte: `La nuit n’est plus conduite par le pont : ${attendent.map((k) => nomDeProgramme(brut[k]!)).join(', ')}`, consequence: NUIT_EN_ATTENTE });
      if (bouge) {
        for (const [k, p] of programmesDe(c).entries()) {
          if (nouvelles[k] !== 'jamais') { if (p.observation_seulement === true) delete p.observation_seulement; } else if (!pontApres) p.observation_seulement = true;
        }
        if (apres) {
          apres.ordre = jours.map((k) => ref(brut[k]!));
          if (nuits.length) n!.ordre = nuits.map((k) => ref(brut[k]!));
          else if (n) {
            delete apres.nuit;
            changes.push({ id: 'debut_nuit', texte: 'Plus aucun programme la nuit : ses heures sont oubliées' });
          }
          const dehors = brut.filter((_, k) => !dansLaChaine(nouvelles[k]!));
          const gardes = refs(apres.exclus).filter((r) => dehors.some(meme(r)));
          apres.exclus = [...gardes, ...dehors.filter((p) => !gardes.some(meme(p))).map(ref)];
        }
      }
      return { changes, refus };
    },
  };
}

/** « 09:00, 13:00, chaque jour ». */
function departsLisibles(d: Departs | null | undefined): string {
  if (!d) return 'pas notés';
  const j = d.jours;
  return `${d.heures.join(', ') || 'aucune heure'}, ${j === 'tous' ? 'chaque jour' : Array.isArray(j) ? trierJours(j).join(', ') : `un jour sur ${j.tous_les}${j.depuis ? ` depuis le ${j.depuis}` : ' (premier jour inconnu)'}`}`;
}

const AUTRE = 'autre';
/** `i` `null` : un programme de plus. */
function programme(s: EnService, i: number | null): Liste {
  const brut = programmesDe(s.cible);
  const p = i === null ? null : brut[i]!;
  const pont = s.cible.solem.choix_jours === 'pont';
  const ch = chaineDe(s.cible);
  const siennes = p?.stations ?? [];
  const ailleurs = (vanne: string) => brut.find((x) => x !== p && x.stations.some((y) => y.vanne === vanne));
  const { vannes } = s.zones;
  const rangees = [...vannes.filter((v) => siennes.some((x) => x.vanne === v.entite)), ...vannes.filter((v) => !siennes.some((x) => x.vanne === v.entite) && !ailleurs(v.entite)), ...vannes.filter((v) => ailleurs(v.entite))];
  const programmateurs = [...new Set(brut.map((x) => x.interrupteur))].map((x) => ({ valeur: x, libelle: nomLisible(x) })).concat({ valeur: AUTRE, libelle: 'un autre, écrit ci-dessous' });
  const d = p?.departs ?? null;
  const j = d?.jours;
  const periode = estObjet(j) ? (j as { tous_les: number; depuis: string | null }) : null;
  const joursNotes = [...(pont || (p && !d) ? [{ valeur: 'absent', libelle: 'pas notés' }] : []), { valeur: 'tous', libelle: 'chaque jour' }, { valeur: 'semaine', libelle: 'certains jours de la semaine' }, { valeur: 'periode', libelle: 'un jour sur plusieurs' }];
  const debutSol = s.sol.ouverture_max_min;
  const minutes = nombre({ min: 1, max: MINUTES_MAX_PERMIS, pas: 1, vide: true });
  const minutesDe = (k: 'minutes_min' | 'minutes_max' | 'ouverture_max_min'): Pick<Champ, 'poser' | 'muet'> => (i === null ? { muet: true, poser: RIEN } : { poser: (c, v) => { const q = programmesDe(c)[i]!; if (v === null) delete q[k]; else q[k] = v as number; } });
  const VIDE_DUREE = 'pas réglé, permis seulement pour un programme jamais touché';
  const endroits = [...(ch && ch.actif !== false ? [{ valeur: 'jour', libelle: 'le jour, en dernier' }] : []), ...(nuitDe(ch) ? [{ valeur: 'nuit', libelle: 'la nuit, en dernier' }] : []), ...(pont ? [] : [HEURES]), JAMAIS];
  const muet = { muet: true, poser: RIEN } as const;
  const idStation = (vanne: string) => `station_${cle(vanne)}`;
  const champs: Champ[] = [
    { id: 'programme', section: PROGRAMME, genre: 'text', nom: 'Nom du programme', texte: p?.programme ?? '', note: 'exactement comme dans l’application Solem, majuscules comprises. Exemple : Programme A', ...muet, lire: (t) => (t.trim() === '' ? { raison: 'le nom du programme est attendu' } : t !== t.trim() ? { raison: 'il y a un espace avant ou après le nom : l’enlever' } : /^[\d\s]+$/.test(t) ? { raison: 'seulement des chiffres : Solem le prendrait pour un numéro de programme. Lui donner un nom avec des lettres' } : { valeur: t }) },
    { id: 'programmateur', section: PROGRAMME, genre: 'select', nom: 'Programmateur', texte: p?.interrupteur ?? programmateurs[0]!.valeur, options: programmateurs, note: 'le boîtier Solem qui ouvre ces vannes', ...muet, lire: choix(programmateurs) },
    {
      id: 'interrupteur', section: PROGRAMME, genre: 'text', nom: 'Autre programmateur : son interrupteur', texte: '', note: 'seulement avec « un autre ». C’est l’interrupteur « arrosage activé » de ce boîtier dans Home Assistant. Exemple : switch.programmateur_c_arrosage_active', vide: 'rien à écrire', ...muet,
      lire: (t) => (t.trim() === '' ? { valeur: null } : /^switch\.[a-z0-9_]{1,80}$/.test(t.trim()) ? { valeur: t.trim() } : { raison: 'le nom exact dans Home Assistant est attendu, il commence par « switch. »' }),
    },
    ...(p ? [] : [{ id: 'place', section: PROGRAMME, genre: 'select' as const, nom: 'Sa place', texte: endroits[0]!.valeur, options: endroits, note: 'se change ensuite dans « Programmes et ordre »', ...muet, lire: choix(endroits) }]),
    ...rangees.map((v): Champ => {
      const [ici, autre] = [siennes.find((x) => x.vanne === v.entite), ailleurs(v.entite)];
      const la = autre ? `aujourd’hui station ${autre.stations.find((x) => x.vanne === v.entite)!.station} de ${nomDeProgramme(autre)} : écrire un numéro ici l’enlève de là-bas` : ici ? '' : 'aujourd’hui dans aucun programme';
      return {
        id: idStation(v.entite), section: STATIONS, genre: 'number', nom: nomDEntite(v.entite), texte: ici ? String(ici.station) : '', note: [v.jardins_otf.join(', ') || (v.type === 'verger' ? 'verger' : ''), la].filter(Boolean).join(' ; '),
        vide: 'pas dans ce programme', ...muet, lire: nombre({ min: 1, max: 99, pas: 1, vide: true }),
      };
    }),
    { id: 'minutes_min', section: DUREES, genre: 'number', nom: 'Au moins', texte: p ? enTexte(p.minutes_min) : '2', unite: 'min', note: 'en dessous, l’eau remplit seulement les tuyaux. Par exemple 2. S’il n’y a besoin de rien, le pont propose quand même 0', vide: VIDE_DUREE, lire: minutes, ...minutesDe('minutes_min') },
    { id: 'minutes_max', section: DUREES, genre: 'number', nom: 'Au plus', texte: enTexte(p?.minutes_max), unite: 'min', note: `protège d’un arrosage bien trop long. Par exemple 40 pour des jardins, 150 pour un verger au goutte-à-goutte ; jamais plus de ${MINUTES_MAX_PERMIS}`, vide: VIDE_DUREE, lire: minutes, ...minutesDe('minutes_max') },
    { id: 'heures', section: DECLARES, genre: 'text', nom: 'Heures de départ', texte: d?.heures.join(', ') ?? '', note: 'comme 09:00, ou 09:00, 18:00', vide: 'aucune heure', ...muet, lire: heures },
    { id: 'jours', section: DECLARES, genre: 'select', nom: 'Jours', texte: !d ? (joursNotes[0]!.valeur) : j === 'tous' ? 'tous' : Array.isArray(j) ? 'semaine' : 'periode', options: joursNotes, ...muet, lire: choix(joursNotes) },
    ...trierJours(ORDRE_JOURS).map((x): Champ => ({ id: `le_${x}`, section: DECLARES, genre: 'switch', nom: x.charAt(0).toUpperCase() + x.slice(1), texte: Array.isArray(j) && j.includes(x) ? 'oui' : 'non', note: 'avec « certains jours »', ...muet, lire: ouiNon })),
    { id: 'tous_les', section: DECLARES, genre: 'number', nom: 'Un jour sur', texte: enTexte(periode?.tous_les), note: 'avec « un jour sur plusieurs ». Exemple : 3', vide: 'ne sert pas', ...muet, lire: nombre({ min: 1, max: 31, pas: 1, vide: true }) },
    { id: 'depuis', section: DECLARES, genre: 'date', nom: 'Un jour où il a arrosé', texte: periode?.depuis ?? '', note: 'avec « un jour sur plusieurs » : pour savoir quels jours tombent', vide: 'inconnu', ...muet, lire: (t) => (t.trim() === '' ? { valeur: null } : isValidDateKey(t.trim()) ? { valeur: t.trim() } : { raison: 'une date est attendue, comme 2027-06-15' }) },
    { id: 'ouverture_max_min', section: TECHNIQUE, genre: 'number', nom: 'Vanne crue bloquée après', texte: enTexte(p?.ouverture_max_min), unite: 'min', note: `une vanne ouverte plus longtemps est prise pour une panne, et son eau n’est pas comptée. Au moins ${MARGE_OUVERTURE_MIN} min de plus que « Au plus »`, vide: `comme l’écran « Sol » : ${debutSol} min`, lire: nombre({ min: 1, max: 1440, pas: 1, vide: true }), ...minutesDe('ouverture_max_min') },
    {
      id: 'capteur', section: TECHNIQUE, genre: 'text', nom: 'Capteur des programmes', texte: p?.capteur_programmation ?? '', note: 'l’entité de Home Assistant qui montre les programmes de ce boîtier. Exemple : sensor.programmateur_c_programmation', vide: 'trouvé tout seul d’après l’interrupteur', ...muet,
      lire: (t) => (t.trim() === '' ? { valeur: null } : /^sensor\.[a-z0-9_]{1,80}$/.test(t.trim()) ? { valeur: t.trim() } : { raison: 'le nom exact dans Home Assistant est attendu, il commence par « sensor. »' }),
    },
    ...(p ? [{ id: 'retirer', section: RETIRER, genre: 'switch' as const, nom: 'Retirer ce programme', texte: 'non', ...muet, lire: ouiNon }] : []),
  ];

  return {
    champs,
    finir(c, valeurs) {
      const refus: Record<string, string> = {};
      const changes: Array<{ id: string; texte: string; consequence?: string }> = [];
      const change = (id: string) => valeurs[id] !== champs.find((x) => x.id === id)!.texte;
      const lu: Record<string, unknown> = {};
      for (const x of champs) {
        // Une case pas touchée garde ce que dit le fichier, même si la page ne l'accepterait pas aujourd'hui.
        if (p && !change(x.id)) continue;
        const r = x.lire(valeurs[x.id]!);
        if ('raison' in r) refus[x.id] = r.raison;
        else lu[x.id] = r.valeur;
      }
      if (Object.keys(refus).length) return { changes, refus };
      const tous = programmesDe(c);
      const chaine = chaineDe(c);
      const n = nuitDe(chaine);

      if (p && valeurs.retirer === 'oui') {
        if (champs.some((x) => x.id !== 'retirer' && change(x.id))) return { changes: [], refus: { retirer: 'remettre les autres cases comme avant : retirer un programme se fait seul' } };
        if (tous.length === 1) return { changes: [], refus: { retirer: 'c’est le seul programme : il en faut au moins un' } };
        const sans = (v: unknown) => refs(v).filter((r) => !meme(p)(r));
        if (chaine) {
          if (chaine.actif !== false && refs(chaine.ordre).length && !sans(chaine.ordre).length) return { changes: [], refus: { retirer: 'c’est le seul programme du jour : en placer un autre le jour d’abord' } };
          if (Array.isArray(chaine.ordre)) chaine.ordre = sans(chaine.ordre);
          if (Array.isArray(chaine.exclus)) chaine.exclus = sans(chaine.exclus);
          if (n) { n.ordre = sans(n.ordre); if (!refs(n.ordre).length) delete chaine.nuit; }
        }
        tous.splice(i!, 1);
        return {
          changes: [
            { id: 'retirer', texte: `${nomDeProgramme(p)} : retiré`, consequence: `Solem continue de faire tourner ce programme : l’arrêter dans l’application Solem. ${pont ? 'Tant qu’il y est actif, Home Assistant retient l’envoi de tous les programmes qui partent à la suite avec ce boîtier' : 'Quand tu choisis les jours, Home Assistant ne vérifie pas s’il tourne encore'}` },
            ...(n && !refs(n.ordre).length ? [{ id: 'retirer', texte: 'Plus aucun programme la nuit : ses heures sont oubliées' }] : []),
          ],
          refus,
        };
      }

      // Le nom et le programmateur.
      const autre = valeurs.programmateur === AUTRE;
      const tape = lu.interrupteur as string | null | undefined;
      if (autre && !tape) refus.interrupteur = 'à remplir avec « un autre »';
      if (!autre && tape) refus.interrupteur = 'cette case ne sert qu’avec « un autre » : la vider, ou changer le programmateur';
      const interrupteur = autre ? (tape ?? '') : valeurs.programmateur!;
      const vers: RefProgramme = { interrupteur, programme: valeurs.programme! };
      if ((!p || !meme(p)(vers)) && tous.some((x, k) => k !== i && memeNom(vers, x))) refus.programme = 'ce programmateur a déjà un programme de ce nom (majuscules et espaces ne comptent pas)';
      if (Object.keys(refus).length) return { changes: [], refus };
      const q: Brut = p ? tous[i!]! : { ...vers, stations: [] };
      if (p && !meme(p)(vers)) {
        const renommer = (v: unknown) => refs(v).map((r) => (meme(p)(r) ? { ...r, ...vers } : r));
        for (const [o, k] of [[chaine, 'ordre'], [chaine, 'exclus'], [n, 'ordre']] as const) if (o && Array.isArray(o[k])) o[k] = renommer(o[k]);
        Object.assign(q, vers);
        changes.push({ id: 'programme', texte: `${nomDeProgramme(p)} → ${nomDeProgramme(vers)}`, consequence: 'le programme doit exister sous ce nom dans l’application Solem ; dans Home Assistant, sa durée max change de nom, et la ligne du tableau de bord est à changer. Un plan recalculé cette semaine peut choisir d’autres jours' });
      }
      // Autre boîtier : le capteur de l'ancien ferait vérifier le mauvais. Celui des autres programmes du nouveau, sinon trouvé tout seul.
      if (lu.capteur == null && (!p || (interrupteur !== p.interrupteur && lu.capteur === undefined))) {
        const connu = tous.find((x) => x !== q && x.interrupteur === interrupteur && x.capteur_programmation)?.capteur_programmation;
        if (connu) q.capteur_programmation = connu;
        else delete q.capteur_programmation;
        if (p && (p.capteur_programmation ?? null) !== (connu ?? null)) changes.push({ id: 'capteur', texte: `Capteur des programmes, celui du nouveau boîtier : ${p.capteur_programmation ?? 'trouvé tout seul'} → ${connu ?? 'trouvé tout seul'}` });
      }
      if (lu.capteur !== undefined && (p || lu.capteur !== null)) {
        if (lu.capteur === null) delete q.capteur_programmation;
        else q.capteur_programmation = lu.capteur as string;
        if (p) changes.push({ id: 'capteur', texte: `Capteur des programmes : ${p.capteur_programmation ?? 'trouvé tout seul'} → ${q.capteur_programmation ?? 'trouvé tout seul'}` });
      }

      // Les stations. Une vanne n'en a qu'une : son ancienne place est libérée.
      const touchees = vannes.filter((v) => (p ? change(idStation(v.entite)) : valeurs[idStation(v.entite)] !== ''));
      for (const v of touchees) {
        const numero = lu[idStation(v.entite)] as number | null;
        const [ancienne, ancien] = [siennes.find((x) => x.vanne === v.entite), ailleurs(v.entite)];
        const dAvant = ancienne ? `station ${ancienne.station}` : ancien ? `station ${ancien.stations.find((x) => x.vanne === v.entite)!.station} de ${nomDeProgramme(ancien)}` : 'dans aucun programme';
        if (ancienne?.station === numero) continue;
        if (ancien) {
          const w = tous.find(meme(ancien))!;
          w.stations = w.stations.filter((x) => x.vanne !== v.entite);
          if (!w.stations.length) refus[idStation(v.entite)] = `${nomDeProgramme(ancien)} n’aurait plus aucune vanne : lui en laisser une, ou le retirer d’abord`;
        }
        const k = q.stations.findIndex((x) => x.vanne === v.entite);
        if (numero === null) q.stations.splice(k, 1);
        else if (k >= 0) q.stations[k]!.station = numero;
        else q.stations.push({ vanne: v.entite, station: numero });
        changes.push({
          id: idStation(v.entite), texte: `${nomDEntite(v.entite)} : ${dAvant} → ${numero === null ? 'plus dans ce programme' : `station ${numero}${p ? '' : ' du nouveau programme'}`}`,
          ...(ancienne || ancien ? { consequence: 'le pont n’efface rien dans Solem : dans l’ancien programme, mettre l’ancienne station à 0 dans l’application Solem, sinon elle arrose encore. Si tu as limité l’envoi à certaines stations dans Home Assistant, relire cette liste' } : {}),
        });
      }
      // Dans l'ordre des sorties, comme Solem les ouvre.
      if (touchees.length) q.stations.sort((x, y) => x.station - y.station);
      if (!q.stations.length) refus[idStation((siennes[0] ?? { vanne: rangees[0]!.entite }).vanne)] ??= p ? 'il faut garder au moins une vanne. Pour enlever tout le programme : « Retirer ce programme », en bas' : 'écrire le numéro de station d’au moins une vanne';
      // Une même sortie du boîtier n'ouvre qu'une vanne, quel que soit le programme.
      for (const x of q.stations) {
        if (p && meme(p)(vers) && !touchees.some((v) => v.entite === x.vanne)) continue;
        for (const w of tous.includes(q) ? tous : [...tous, q]) {
          const pris = w.interrupteur === interrupteur ? w.stations.find((y) => y.station === x.station && y.vanne !== x.vanne) : undefined;
          if (pris) refus[idStation(x.vanne)] ??= `la station ${x.station} de ce programmateur ouvre déjà ${nomDEntite(pris.vanne)}${w === q ? '' : ` (${nomDeProgramme(w)})`}`;
        }
      }

      // Les durées. Celles d'un programme qui existe sont déjà posées, et dites, case par case.
      if (!p) for (const k of ['minutes_min', 'minutes_max', 'ouverture_max_min'] as const) if (typeof lu[k] === 'number') q[k] = lu[k];
      const observe = p ? q.observation_seulement === true : valeurs.place === 'jamais';
      for (const k of ['minutes_min', 'minutes_max'] as const) if (!observe && typeof q[k] !== 'number') refus[k] = 'à remplir';
      if (typeof q.minutes_min === 'number' && typeof q.minutes_max === 'number' && q.minutes_min > q.minutes_max) refus.minutes_max = `plus petit que « Au moins » (${q.minutes_min} min)`;
      const bloquee = q.ouverture_max_min ?? debutSol;
      if (typeof q.minutes_max === 'number' && q.minutes_max > bloquee - MARGE_OUVERTURE_MIN && (!p || change('minutes_max') || change('ouverture_max_min'))) {
        refus[p && change('ouverture_max_min') && !change('minutes_max') ? 'ouverture_max_min' : 'minutes_max'] ??= `« Au plus » doit rester à ${MARGE_OUVERTURE_MIN} min au moins sous « Vanne crue bloquée après » (${bloquee} min, réglages techniques), sinon un arrosage normal serait pris pour une panne`;
      }

      // Les heures et les jours notés.
      const NOTES = ['heures', 'jours', 'tous_les', 'depuis', ...JOURS_SEMAINE.map((x) => `le_${x}`)];
      if (!p || NOTES.some(change)) {
        const sorte = valeurs.jours!;
        const semaine = trierJours(JOURS_SEMAINE.filter((x) => valeurs[`le_${x}`] === 'oui')) as JourSemaine[];
        const inutile = (id: string, vide: string) => { if (valeurs[id] !== vide && (!p || change(id))) refus[id] = 'cette case ne compte pas avec le choix fait dans « Jours »'; };
        if (sorte !== 'semaine') for (const x of JOURS_SEMAINE) inutile(`le_${x}`, 'non');
        if (sorte !== 'periode') { inutile('tous_les', ''); inutile('depuis', ''); }
        if (sorte === 'absent') { inutile('heures', ''); if (!pont) refus.jours = 'à choisir : tu as gardé le choix des jours, le pont doit les connaître'; }
        if (!p && !pont && valeurs.place !== 'jamais' && !enHeures(valeurs.heures!).length) refus.heures ??= 'à remplir : sans heure de départ, le pont ne propose pas de durée';
        if (sorte === 'semaine' && !semaine.length) refus.jours = 'cocher au moins un jour';
        const tousLes = champs.find((x) => x.id === 'tous_les')!.lire(valeurs.tous_les!);
        if (sorte === 'periode' && !('valeur' in tousLes && typeof tousLes.valeur === 'number')) refus.tous_les ??= 'à remplir avec « un jour sur plusieurs »';
        if (!Object.keys(refus).length) {
          const nouveau: Departs | null = sorte === 'absent' ? null : {
            heures: enHeures(valeurs.heures!),
            jours: sorte === 'tous' ? 'tous' : sorte === 'semaine' ? semaine : { tous_les: (tousLes as { valeur: number }).valeur, depuis: valeurs.depuis!.trim() || null },
          };
          if (!isDeepStrictEqual(nouveau, d)) {
            if (nouveau) q.departs = nouveau;
            else delete q.departs;
            if (p) changes.push({ id: 'heures', texte: `Heures et jours notés : ${departsLisibles(d)} → ${departsLisibles(nouveau)}`, ...(pont ? {} : { consequence: 'le pont ne change pas les jours dans Solem : ils doivent être les mêmes là-bas' }) });
          }
        }
      }
      if (Object.keys(refus).length) return { changes: [], refus };
      if (p) return { changes, refus };

      // Un programme de plus : à sa place.
      const { place } = valeurs as { place: string };
      if (place === 'jamais' && (!pont || DUREES_ABSENTES(q))) q.observation_seulement = true;
      tous.push(q);
      if (chaine) {
        const [o, k] = place === 'jour' ? [chaine, 'ordre'] : place === 'nuit' ? [n!, 'ordre'] : [chaine, 'exclus'];
        o[k] = [...refs(o[k]), ref(q)];
      }
      return {
        changes: [{
          id: 'programme', texte: `Nouveau programme ${nomDeProgramme(q)} : ${endroits.find((o) => o.valeur === place)!.libelle}${typeof q.minutes_max === 'number' ? `, ${q.minutes_min ?? '?'} à ${q.minutes_max} min` : ''}`,
          consequence: 'le programme doit déjà exister sous ce nom dans l’application Solem, le pont ne le crée pas ; pour le voir dans le tableau de bord, y ajouter sa ligne',
        }, ...(place === 'nuit' && !pont ? [{ id: 'place', texte: `${nomDeProgramme(q)} : pas encore conduit par le pont`, consequence: NUIT_EN_ATTENTE }] : []), ...changes],
        refus,
      };
    },
  };
}

export function champsProgrammes(s: EnService, ou: Ou): Liste {
  return ou.sorte === 'programme' ? programme(s, ou.i) : ou.sorte === 'programme_neuf' ? programme(s, null) : liste(s);
}
