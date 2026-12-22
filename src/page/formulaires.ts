// Les formulaires de la page « Réglages » (session 9c) : saisir, vérifier l'effet, enregistrer. HTML simple, sans script.
// Fonctions pures. Tout texte passe par `e()`.
import type { CultureDuJardin } from './apercu.ts';
import type { Champ, PageModifiable } from './champs.ts';
import { adresse, cle, nomDEntite, sansVanne, type Ou } from './champs-vannes.ts';
import { nomLisible } from '../plan/calcul.ts';
import { AIDES_PROGRAMMES, nomDeProgramme } from './champs-programmes.ts';
import { AIDES_CULTURES, duPlan, kcParStade, methodesDoubles, nomDeLaCle, rattachementLisible } from './champs-cultures.ts';
import { AIDES_HA, telephoneDe } from './champs-ha.ts';
import { AIDES_SOL, nomDuSol, reserveLisible } from './champs-sol.ts';
import { reserveDeVanne } from '../sol/reserve.ts';
import { bloc, e } from './ecrans.ts';
import type { Service, Verification } from './modifier.ts';

export type Tete = { page: PageModifiable; jeton: string; version: string; /** Écran « vannes » : lequel. */ ou?: Ou };
const lien = (t: Tete) => (t.page === 'vannes' || (t.ou && t.ou.sorte !== 'liste') ? adresse(t.ou ?? { sorte: 'liste' }) : `./${t.page}`);
/** Une case du formulaire : `f.` devant l'identifiant. */
export const PREFIXE = 'f.';

const cachees = (t: Tete) => `<input type="hidden" name="jeton" value="${e(t.jeton)}"><input type="hidden" name="version" value="${e(t.version)}">`;
export const bouton = (action: string, texte: string, second = false) => `<button name="action" value="${action}"${second ? ' class="second"' : ''}>${e(texte)}</button>`;
export const alerte = (titre: string, contenu: string) => `<section class="alerte"><h2>${e(titre)}</h2>${contenu}</section>`;
export const puces = (l: string[]) => `<ul>${l.map((x) => `<li><div>${e(x)}</div></li>`).join('')}</ul>`;

export function saisir(c: Champ, valeur: string): string {
  const nom = `name="${e(PREFIXE + c.id)}" id="${e(c.id)}"`;
  // Case à cocher vide : le navigateur n'envoie rien. Le « non » caché devant distingue « pas cochée » de « absente ».
  if (c.genre === 'switch') return `<input type="hidden" name="${e(PREFIXE + c.id)}" value="non"><input type="checkbox" ${nom} value="oui"${valeur === 'oui' ? ' checked' : ''}>`;
  if (c.genre === 'select') return `<select${c.options!.some((o) => o.libelle.length > 30) ? ' class="long"' : ''} ${nom}>${c.options!.map((o) => `<option value="${e(o.valeur)}"${o.valeur === valeur ? ' selected' : ''}>${e(o.libelle)}</option>`).join('')}</select>`;
  if (c.genre === 'time' || c.genre === 'date') return `<input type="${c.genre}" ${nom} value="${e(valeur)}">`;
  if (c.genre === 'text') return `<input class="long" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="100" ${nom} value="${e(valeur)}">`;
  return `<span><input type="text" inputmode="decimal" autocomplete="off" ${nom} value="${e(valeur)}">${c.unite ? ` ${e(c.unite)}` : ''}</span>`;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « Tomate (Kc 1,15, vers juillet) ». */
export function cultureLisible(j: CultureDuJardin | undefined): string {
  if (!j) return 'cultures inconnues';
  const max = j.max ? `${j.max.culture} (Kc ${String(Math.round(j.max.kc * 100) / 100).replace('.', ',')}, vers ${MOIS[Number(j.max.semaine.slice(5, 7)) - 1]})` : j.sansKc.length ? 'inconnue' : 'aucune culture cette saison';
  return `${max}${j.sansKc.length ? ` ; sans Kc : ${j.sansKc.join(', ')}` : ''}`;
}

/** Sous chaque vanne : la culture la plus gourmande de chacun de ses jardins (HTML). */
function notesDesJardins(s: Service, cultures: Map<string, CultureDuJardin> | null): Map<string, string> {
  return new Map(s.reglages.zones.vannes.map((v, i) => {
    const vides = v.jardins_otf.filter((j) => { const c = cultures?.get(j); return c && !c.max && !c.sansKc.length; });
    const lignes = !cultures ? ['Cultures inconnues : aucun plan OTF gardé ici.'] : [
      ...v.jardins_otf.filter((j) => !vides.includes(j)).map((j) => `${j} : ${cultureLisible(cultures.get(j))}`),
      ...(vides.length ? [`Aucune culture cette saison : ${vides.join(', ')}`] : []),
    ];
    return [`type_${i}`, `<div class="cultures">${cultures ? 'Culture au Kc le plus haut :' : ''}${lignes.map((x) => `<small>${e(x)}</small>`).join('')}</div>`];
  }));
}

/** L'écran « Vannes et zones » : chaque vanne s'ouvre. */
function listeDesVannes(s: Service): string {
  const { vannes } = s.reglages.zones;
  const une = (i: number, station: number | null) => { const v = vannes[i]!; return `<a href="${adresse({ sorte: 'vanne', i })}"><b>${station === null ? '' : `${station} · `}${e(nomDEntite(v.entite))}</b><span>${e(v.jardins_otf.join(', ') || 'verger')} ›</span></a>`; };
  const faites = new Set<number>();
  const programmes = s.reglages.solem.programmes.map((p) => bloc(`${nomLisible(p.interrupteur)}, « ${p.programme} »`, `<nav>${p.stations.map((x) => { const i = vannes.findIndex((v) => v.entite === x.vanne); faites.add(i); return i < 0 ? '' : une(i, x.station); }).join('')}</nav>`));
  const reste = vannes.flatMap((_, i) => (faites.has(i) ? [] : [une(i, null)]));
  const sans = sansVanne(s.reglages.cible.zones);
  return programmes.join('') + (reste.length ? bloc('Dans aucun programme', `<nav>${reste.join('')}</nav>`) : '')
    + bloc('Ajouter', `<nav><a href="${adresse({ sorte: 'nouvelle' })}"><b>Une vanne de jardin</b><span>›</span></a><a href="${adresse({ sorte: 'verger' })}"><b>Un verger hors d’OTF</b><span>›</span></a></nav>`)
    + bloc('Jardins sans vanne', sans.length ? `${puces(sans)}<p class="note">Pour en arroser un : ouvrir sa vanne et le cocher.</p>` : '<p class="vide">Aucun.</p>');
}
/** 0.16.0, l'écran « Sol » : la réserve de chaque vanne et d'où elle vient ; chacune s'ouvre. */
function listeDesSols(s: Service): string {
  const { zones, sol } = s.reglages;
  return bloc('Réserve d’eau de chaque jardin', `<p class="note">${e(AIDES_SOL_LISTE)}</p><nav>${zones.vannes.map((v, i) => { const r = reserveDeVanne(sol, v); return `<a href="${adresse({ sorte: 'sol', i })}"><span class="sol"><b>${e(nomDuSol(v))}</b><small>${e(r.source)}</small></span><span>${Math.round(r.ru_mm)} mm ›</span></a>`; }).join('')}</nav>`);
}
const AIDES_SOL_LISTE = 'La réserve, c’est l’eau que la terre garde pour les racines, comme un réservoir. Ouvre un jardin pour décrire son sol : au toucher, avec une analyse, ou en mm. Une vanne qui arrose plusieurs jardins a une seule réserve : prends le sol le plus léger.';
/** 9e, l'écran « Programmes et ordre » : chaque programme s'ouvre. */
function listeDesProgrammes(s: Service): string {
  const nom = (entite: string) => { const v = s.reglages.zones.vannes.find((x) => x.entite === entite); return v?.jardins_otf.join(', ') || nomDEntite(entite); };
  return bloc('Les programmes', `<p class="note">Un programme Solem ouvre plusieurs vannes, l’une après l’autre. Ouvre-le pour changer son nom, ses stations ou ses durées.</p><nav>${s.reglages.solem.programmes.map((p, i) => `<a href="${adresse({ sorte: 'programme', i })}"><span class="sol"><b>${e(nomDeProgramme(p))}</b><small>${e(p.stations.map((x) => `${x.station} : ${nom(x.vanne)}`).join(' · '))}</small></span><span>${p.minutes_max === null ? '' : `max ${p.minutes_max} min `}›</span></a>`).join('')}<a href="${adresse({ sorte: 'programme_neuf' })}"><b>+ Ajouter un programme</b><span>›</span></a></nav>`);
}
/** 9f, l'écran « Cultures » : ce qui reste à valider d'abord, puis tout le reste ; chaque culture s'ouvre. */
function listeDesCultures(s: Service): string {
  const connues = duPlan(s.plan);
  const toutes = [...s.reglages.especes.parNom].sort(([a], [b]) => a.localeCompare(b, 'fr'));
  const une = ([nom, r]: (typeof toutes)[number]) => `<a href="${adresse({ sorte: 'culture', k: cle(nom) })}"><span class="sol"><b>${e(nom)}</b><small>${e(rattachementLisible(r))}${connues && !connues.includes(nom) ? ' ; pas dans le plan OTF lu ici' : ''}</small></span><span>›</span></a>`;
  const douteux = ([, r]: (typeof toutes)[number]) => r.kind === 'reference' && r.analogie;
  const [aValider, reste] = [toutes.filter(douteux), toutes.filter((x) => !douteux(x))];
  return (connues ? '' : `<p class="note">${s.plan ? 'Une espèce du plan OTF n’a pas de nom' : 'Aucun plan OTF gardé ici'} : les cultures sans Kc ne sont pas connues.</p>`)
    + (aValider.length ? bloc(`Ressemblances à valider (${aValider.length})`, `<p class="note">Ces cultures n’ont pas leur propre ligne dans les tables : elles suivent une culture proche. Ouvre-les pour dire si tu es d’accord.</p><nav>${aValider.map(une).join('')}</nav>`) : '')
    + bloc('Cultures connues', `<nav>${reste.map(une).join('')}<a href="${adresse({ sorte: 'culture_neuve' })}"><b>+ Ajouter une culture</b><span>›</span></a></nav>`)
    + bloc('Méthodes notées dans OTF', `<nav><a href="${adresse({ sorte: 'methodes' })}"><b>Arrosage, reprise, paillage</b><span>›</span></a></nav>`);
}
/** 9h, l'écran « Home Assistant » : les deux fichiers à télécharger, avec ce qui est ENREGISTRÉ. */
function fichiersHa(s: Service): string {
  const pret = telephoneDe(s.reglages.cible.solem) !== null;
  return bloc('Les fichiers à poser dans Home Assistant', `<p class="note">Préparés avec les réglages enregistrés : rien à modifier dedans. À faire sur un ordinateur. Ils ne contiennent aucun mot de passe.</p><nav>${pret ? '<a href="./ha?v=package"><span class="sol"><b>Le package</b><small>prévient ton téléphone, envoie le plan après « Valider »</small></span><span>télécharger ›</span></a>' : ''}<a href="./ha?v=tableau"><span class="sol"><b>Le tableau de bord</b><small>affiche le plan et les réglages</small></span><span>télécharger ›</span></a></nav>${pret ? '' : '<p><b>Le package :</b> choisir d’abord le téléphone, plus haut, puis enregistrer.</p>'}`)
    + bloc('Où les poser', puces([
      'Le package : dans le dossier « packages » de Home Assistant, à la place de l’ancien (en garder une copie), puis redémarrer Home Assistant. Le mode à blanc reste comme il était. Détail : docs/ha/PLAN-SEMAINE.md.',
      'Le tableau de bord : le coller dans l’éditeur de texte d’un tableau. Tu as arrangé le tien à ta main ? Ne le remplace pas : prends seulement l’onglet « Réglages ». Détail : docs/ha/CARTE-IRRIGATION.md.',
      'À refaire après un changement de téléphone (package), ou de programme, de type d’arrosage ou de verger (tableau). Pas pour un changement d’heure.',
    ]));
}
/** Au-dessus du formulaire d'une vanne, d'un programme ou d'une culture. */
function titreDeVanne(t: Tete, s: Service): string {
  const { ou } = t;
  if (!ou || ou.sorte === 'liste') return '';
  if (ou.sorte === 'sol') {
    const v = s.reglages.zones.vannes[ou.i]!;
    return `<p><a href="./sol">‹ Tous les sols</a></p><p><b>${e(nomDuSol(v))}</b></p><p>Aujourd’hui : ${e(reserveLisible(reserveDeVanne(s.reglages.sol, v)))}.</p>`;
  }
  if (ou.sorte === 'programme' || ou.sorte === 'programme_neuf') {
    return `<p><a href="./programmes">‹ Tous les programmes</a></p>${ou.sorte === 'programme' ? `<p><b>${e(nomDeProgramme(s.reglages.solem.programmes[ou.i]!))}</b></p>` : '<p class="note">Crée d’abord le programme dans l’application Solem, puis décris-le ici. Le pont ne crée rien dans Solem.</p>'}`;
  }
  if (ou.sorte === 'culture' || ou.sorte === 'culture_neuve' || ou.sorte === 'methodes') {
    const haut = '<p><a href="./cultures">‹ Toutes les cultures</a></p>';
    if (ou.sorte === 'methodes') { const d = methodesDoubles(s.reglages, s.plan); return haut + (d.length ? `<p class="note">À changer dans le fichier methodes.yaml seulement, elles ont deux sens : ${e(d.join(', '))}.</p>` : ''); }
    const nom = ou.sorte === 'culture' ? nomDeLaCle(s.reglages, s.plan, ou.k)! : null;
    const r = nom === null ? undefined : s.reglages.especes.parNom.get(nom);
    return haut + (nom === null ? '' : `<p><b>${e(nom)}</b></p><p>Aujourd’hui : ${e(rattachementLisible(r))}.${r?.kind === 'reference' ? ` <small>Kc selon l’âge : ${e(kcParStade(r.culture))}.</small>` : ''}</p>`);
  }
  const retour = '<p><a href="./vannes">‹ Toutes les vannes</a></p>';
  if (!('i' in ou)) return `${retour}<p class="note">${ou.sorte === 'verger' ? 'Un verger absent d’OTF.' : 'Une vanne de plus.'} Après l’enregistrement, donne-lui une station dans « Programmes et ordre » : sans cela, pas de durée proposée.</p>`;
  const v = s.reglages.zones.vannes[ou.i]!;
  const autre = ou.sorte === 'vanne' ? (v.jardins_otf.length ? `<a href="${adresse({ sorte: 'planches', i: ou.i })}">Planches à part (${(v.exceptions ?? []).length}) ›</a>` : '') : `<a href="${adresse({ sorte: 'vanne', i: ou.i })}">‹ La vanne</a>`;
  const k = s.reglages.solem.programmes.findIndex((p) => p.stations.some((x) => x.vanne === v.entite));
  const programme = k < 0 ? '<p>Dans aucun programme : <a href="./programmes">lui donner une station ›</a></p>' : `<p>Station ${s.reglages.solem.programmes[k]!.stations.find((x) => x.vanne === v.entite)!.station} de <a href="${adresse({ sorte: 'programme', i: k })}">${e(nomDeProgramme(s.reglages.solem.programmes[k]!))} ›</a></p>`;
  return `${retour}<p><b>${e(nomDEntite(v.entite))}</b> : ${e(v.jardins_otf.join(', ') || 'verger')}</p>${programme}${autre ? `<p>${autre}</p>` : ''}${s.plan ? '' : '<p class="note">Aucun plan OTF gardé ici : seuls les jardins et planches déjà déclarés sont proposés.</p>'}`;
}

export function formulaire(t: Tete, s: Service, liste: Champ[], valeurs: Record<string, string>, refus: Record<string, string>, erreur: string | null, cultures: Map<string, CultureDuJardin> | null): string {
  const notes = notesDesJardins(s, cultures);
  const aides = t.ou?.sorte === 'sol' ? AIDES_SOL : t.page === 'programmes' ? AIDES_PROGRAMMES : t.page === 'cultures' ? AIDES_CULTURES : t.page === 'ha' ? AIDES_HA : {};
  /** « Plus : … » : replié, sauf si une case y est refusée ou déjà changée. */
  const partie = (titre: string, contenu: string) => (titre.startsWith('Plus : ') ? `<section><details${liste.some((c) => c.section === titre && (refus[c.id] || (valeurs[c.id] ?? c.texte) !== c.texte)) ? ' open' : ''}><summary>${e(titre)}</summary>${contenu}</details></section>` : bloc(titre, contenu));
  const sections = [...new Set(liste.map((c) => c.section))].map((titre) => partie(titre, `${aides[titre] ? aides[titre].map((x) => `<p class="note">${e(x)}</p>`).join('') : ''}${titre === "Type d'arrosage par jardin" ? '<p class="note">Une vanne arrose tous ses jardins avec le même type. Le calcul se fait toujours planche par planche ; ce qui est noté dans OTF et les planches à part passent devant.</p>' : ''}<ul>${liste.filter((c) => c.section === titre).map((c) => {
    const note = [c.note, c.vide ? `vide : ${c.vide}` : ''].filter(Boolean).join(' ; ');
    return `<li class="case"><label for="${e(c.id)}"><b>${e(c.nom)}</b>${note ? `<small>${e(note)}</small>` : ''}</label>${saisir(c, valeurs[c.id] ?? c.texte)}${notes.get(c.id) ?? ''}${refus[c.id] ? `<div class="refus">Refusé : ${e(refus[c.id])}</div>` : ''}</li>`;
  }).join('')}</ul>`));
  const plus = t.page === 'types' ? '<p class="note">Mesurer un débit : des pots droits, 15 minutes d’arrosage ; la hauteur d’eau en mm × 4 donne les mm/h.</p>'
    : t.page === 'saison' ? `<p class="note">${s.reglages.zones.semis_direct ? `Station en partie en levée : aucune planche ne reçoit plus de ${100 + (s.reglages.zones.semis_direct.exces_max_pct ?? 20)} % de son besoin.` : 'Levée des semis directs : pas activée, rien n’est déduit d’OTF.'} L’année de la saison OTF se change dans la configuration du pont, pas ici.</p>` : '';
  const liste9d = t.page === 'vannes' && (!t.ou || t.ou.sorte === 'liste');
  return titreDeVanne(t, s) + (erreur ? alerte('Pas enregistré', `<p>${e(erreur)}</p>`) : Object.keys(refus).length ? alerte('Pas enregistré', '<p>Une case est refusée, voir plus bas.</p>') : '')
    + (liste9d ? listeDesVannes(s) : '') + (t.page === 'programmes' && (!t.ou || t.ou.sorte === 'liste') ? listeDesProgrammes(s) : '') + (t.page === 'sol' && t.ou?.sorte !== 'sol' ? listeDesSols(s) : '')
    + (liste.length ? `<form method="post" action="${lien(t)}">${cachees(t)}${sections.join('')}${plus}<p>${bouton('verifier', 'Vérifier')}</p></form>${t.page === 'cultures' && (!t.ou || t.ou.sorte === 'liste') ? listeDesCultures(s) : ''}${t.page === 'ha' ? fichiersHa(s) : ''}` : liste9d ? '' : '<p class="vide">Rien à régler ici.</p>');
}

/** « Vérifier » : ce qui change, l'effet, puis « Enregistrer ». Les valeurs repartent telles quelles, et tout est contrôlé de nouveau. */
export function ecranVerifier(t: Tete, s: Service, v: Verification, valeurs: Record<string, string>, copie: boolean): string {
  const a = v.apercu!;
  const consequences = [...new Set(v.saisie.changes.flatMap((c) => (c.consequence ? [c.consequence] : [])))];
  return bloc(`Vérifier : ${v.saisie.changes.length} changement(s)`, puces(v.saisie.changes.map((c) => c.texte)))
    + (v.interdictions ? bloc('Ce que le pont interdit', `<p>Avant : ${e(v.interdictions.avant)}</p><p><b>Après : ${e(v.interdictions.apres)}</b></p>`) : '')
    + (v.eau.length ? alerte('Où va l’eau : à relire', `<ul>${v.eau.map((x) => `<li><div><b>${e(x.nom)}</b><small>avant : ${e(x.avant)}</small>après : ${e(x.apres)}</div></li>`).join('')}</ul>`) : '')
    + (t.page === 'ha' ? '' : bloc('Effet sur l’arrosage', `<p class="note">${e(a.contexte)}</p>${a.lignes.length ? `<ul>${a.lignes.map((l) => `<li><div><b>${e(l.nom)}</b><small>avant : ${e(l.avant)}</small>après : ${e(l.apres)}</div></li>`).join('')}</ul>` : '<p>Aucune durée calculée ne change dans cet essai. Une autre semaine peut donner un autre effet (levée, engrais verts, culture pas en place cette semaine-là).</p>'}${a.pasCalculees.length ? `<p><b>Pas calculé, l’effet y est inconnu :</b></p>${puces(a.pasCalculees)}` : ''}`))
    + (a.nouvelles.length ? alerte('Nouvelles alertes de cet essai', puces(a.nouvelles)) : '')
    + (a.finies.length ? bloc('Alertes qui disparaissent', puces(a.finies)) : '')
    + bloc('Après l’enregistrement', puces([
      ...(copie ? ['Cette copie change, pas le pont qui arrose.'] : []), t.page === 'ha' ? 'Rien n’est envoyé à Solem, ni à Home Assistant. Aucune durée ne change.' : 'Rien n’est envoyé à Solem. Les nouvelles valeurs comptent au prochain calcul du pont.',
      ...(v.eau.length || v.repereChange ? ['Le plan déjà proposé ne vaut plus : Home Assistant refuse de l’envoyer. Le recalculer.', 'Retour au mode À BLANC, jusqu’au premier plan validé avec ces réglages (package Home Assistant de la 0.15.0 ou plus).', ...(v.eau.length ? ['Conseil : ouvrir chaque station changée à la main dans l’application Solem, et voir quel jardin est mouillé.'] : [])]
        : t.page === 'ha' ? [] : v.interdictions ? ['Le plan déjà proposé ne vaut plus : Home Assistant refuse de l’envoyer. Le recalculer.'] : ['Un plan déjà proposé garde les anciennes valeurs : le recalculer avant de le valider.']), ...consequences.map((x) => x.charAt(0).toUpperCase() + x.slice(1) + '.'),
    ]))
    + (s.blocage ? alerte('Enregistrer n’est pas possible', `<p>${e(s.blocage.charAt(0).toUpperCase() + s.blocage.slice(1))}.</p>`) : '')
    + `<form method="post" action="${lien(t)}">${cachees(t)}${v.champs.map((c) => `<input type="hidden" name="${e(PREFIXE + c.id)}" value="${e(valeurs[c.id])}">`).join('')}<p>${s.blocage ? '' : bouton('enregistrer', 'Enregistrer')}${bouton('corriger', 'Corriger', true)}</p></form><p><a href="${lien(t)}">Annuler</a></p>`;
}
