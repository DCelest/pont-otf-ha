// Les formulaires de la page « Réglages » (session 9c) : saisir, vérifier l'effet, enregistrer. HTML simple, sans script.
// Fonctions pures. Tout texte passe par `e()`.
import type { CultureDuJardin } from './apercu.ts';
import type { Champ, PageModifiable } from './champs.ts';
import { bloc, e } from './ecrans.ts';
import type { Service, Verification } from './modifier.ts';

export type Tete = { page: PageModifiable; jeton: string; version: string };
/** Une case du formulaire : `f.` devant l'identifiant. */
export const PREFIXE = 'f.';

const cachees = (t: Tete) => `<input type="hidden" name="jeton" value="${e(t.jeton)}"><input type="hidden" name="version" value="${e(t.version)}">`;
const bouton = (action: string, texte: string, second = false) => `<button name="action" value="${action}"${second ? ' class="second"' : ''}>${e(texte)}</button>`;
const alerte = (titre: string, contenu: string) => `<section class="alerte"><h2>${e(titre)}</h2>${contenu}</section>`;
const puces = (l: string[]) => `<ul>${l.map((x) => `<li><div>${e(x)}</div></li>`).join('')}</ul>`;

function saisir(c: Champ, valeur: string): string {
  const nom = `name="${e(PREFIXE + c.id)}" id="${e(c.id)}"`;
  // Case à cocher vide : le navigateur n'envoie rien. Le « non » caché devant distingue « pas cochée » de « absente ».
  if (c.genre === 'switch') return `<input type="hidden" name="${e(PREFIXE + c.id)}" value="non"><input type="checkbox" ${nom} value="oui"${valeur === 'oui' ? ' checked' : ''}>`;
  if (c.genre === 'select') return `<select ${nom}>${c.options!.map((o) => `<option value="${e(o.valeur)}"${o.valeur === valeur ? ' selected' : ''}>${e(o.libelle)}</option>`).join('')}</select>`;
  if (c.genre === 'time') return `<input type="time" ${nom} value="${e(valeur)}">`;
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

export function formulaire(t: Tete, s: Service, liste: Champ[], valeurs: Record<string, string>, refus: Record<string, string>, erreur: string | null, cultures: Map<string, CultureDuJardin> | null): string {
  const notes = notesDesJardins(s, cultures);
  const sections = [...new Set(liste.map((c) => c.section))].map((titre) => bloc(titre, `${titre === "Type d'arrosage par jardin" ? '<p class="note">Une vanne arrose tous ses jardins avec le même type. Le calcul se fait toujours planche par planche ; ce qui est noté dans OTF et les planches à part passent devant.</p>' : ''}<ul>${liste.filter((c) => c.section === titre).map((c) => {
    const note = [c.note, c.vide ? `vide : ${c.vide}` : ''].filter(Boolean).join(' ; ');
    return `<li class="case"><label for="${e(c.id)}"><b>${e(c.nom)}</b>${note ? `<small>${e(note)}</small>` : ''}</label>${saisir(c, valeurs[c.id] ?? c.texte)}${notes.get(c.id) ?? ''}${refus[c.id] ? `<div class="refus">Refusé : ${e(refus[c.id])}</div>` : ''}</li>`;
  }).join('')}</ul>`));
  const plus = t.page === 'types' ? '<p class="note">Mesurer un débit : des pots droits, 15 minutes d’arrosage ; la hauteur d’eau en mm × 4 donne les mm/h.</p>'
    : t.page === 'saison' ? `<p class="note">${s.reglages.zones.semis_direct ? `Station en partie en levée : aucune planche ne reçoit plus de ${100 + (s.reglages.zones.semis_direct.exces_max_pct ?? 20)} % de son besoin.` : 'Levée des semis directs : pas activée, rien n’est déduit d’OTF.'} L’année de la saison OTF se change dans la configuration du pont, pas ici.</p>` : '';
  return (erreur ? alerte('Pas enregistré', `<p>${e(erreur)}</p>`) : Object.keys(refus).length ? alerte('Pas enregistré', '<p>Une case est refusée, voir plus bas.</p>') : '')
    + (liste.length ? `<form method="post" action="./${t.page}">${cachees(t)}${sections.join('')}${plus}<p>${bouton('verifier', 'Vérifier')}</p></form>` : '<p class="vide">Rien à régler ici.</p>');
}

/** « Vérifier » : ce qui change, l'effet, puis « Enregistrer ». Les valeurs repartent telles quelles, et tout est contrôlé de nouveau. */
export function ecranVerifier(t: Tete, s: Service, v: Verification, valeurs: Record<string, string>, copie: boolean): string {
  const a = v.apercu!;
  const consequences = [...new Set(v.saisie.changes.flatMap((c) => (c.consequence ? [c.consequence] : [])))];
  return bloc(`Vérifier : ${v.saisie.changes.length} changement(s)`, puces(v.saisie.changes.map((c) => c.texte)))
    + (v.interdictions ? bloc('Ce que le pont interdit', `<p>Avant : ${e(v.interdictions.avant)}</p><p><b>Après : ${e(v.interdictions.apres)}</b></p>`) : '')
    + bloc('Effet sur l’arrosage', `<p class="note">${e(a.contexte)}</p>${a.lignes.length ? `<ul>${a.lignes.map((l) => `<li><div><b>${e(l.nom)}</b><small>avant : ${e(l.avant)}</small>après : ${e(l.apres)}</div></li>`).join('')}</ul>` : '<p>Aucune durée calculée ne change dans cet essai. Une autre semaine peut donner un autre effet (levée, engrais verts, planche vide ici).</p>'}${a.pasCalculees.length ? `<p><b>Pas calculé, l’effet y est inconnu :</b></p>${puces(a.pasCalculees)}` : ''}`)
    + (a.nouvelles.length ? alerte('Nouvelles alertes de cet essai', puces(a.nouvelles)) : '')
    + (a.finies.length ? bloc('Alertes qui disparaissent', puces(a.finies)) : '')
    + bloc('Après l’enregistrement', puces([
      ...(copie ? ['Cette copie change, pas le pont qui arrose.'] : []), 'Rien n’est envoyé à Solem. Les nouvelles valeurs comptent au prochain calcul du pont.',
      'Un plan déjà proposé garde les anciennes valeurs : le recalculer avant de le valider.', ...consequences.map((x) => x.charAt(0).toUpperCase() + x.slice(1) + '.'),
    ]))
    + (s.blocage ? alerte('Enregistrer n’est pas possible', `<p>${e(s.blocage.charAt(0).toUpperCase() + s.blocage.slice(1))}.</p>`) : '')
    + `<form method="post" action="./${t.page}">${cachees(t)}${v.champs.map((c) => `<input type="hidden" name="${e(PREFIXE + c.id)}" value="${e(valeurs[c.id])}">`).join('')}<p>${s.blocage ? '' : bouton('enregistrer', 'Enregistrer')}${bouton('corriger', 'Corriger', true)}</p></form><p><a href="./${t.page}">Annuler</a></p>`;
}
