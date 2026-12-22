// Les écrans de l'assistant de départ (session 9g) : une question à la fois, une explication simple à chaque écran, aucun script.
// Ce qui se décide est dans `assistant.ts`. Rien n'est appelé sur le réseau : les connexions sont dites « remplies », jamais testées ici.
import path from 'node:path';
import { aujourdhui } from '../kc/commande.ts';
import { lireCache, type PlanOtf } from '../otf/lecture.ts';
import { lireSource, type Source } from '../otf/source.ts';
import { nomLisible } from '../plan/calcul.ts';
import { lireEnvironnement } from '../publication/sujets.ts';
import { empreinte, ErreurDepot } from '../reglages/depot.ts';
import { memoireVide } from '../reglages/memoire.ts';
import { installerPremiers, preparer } from '../reglages/migration.ts';
import { destinations, phraseDestination } from '../zones/destination.ts';
import { ErreurZones } from '../zones/commun.ts';
import { premierCalcul, type Reglages } from './apercu.ts';
import {
  acces, aSavoir, champsEtape, construire, ecrireBrouillon, estCollection, estEtape, ETAPES, jardinsAPlacer, lireBrouillon, lireModeles, LISTE_ETAPES, manques, nomBoitier, nomDeLaVanne,
  placeLisible, rangerBrouillon, repondre, retirer, suivante, typeLisible, type Brouillon, type Collection, type Etape, type Manque, type Modeles,
} from './assistant.ts';
import type { Champ } from './champs.ts';
import { bloc, e } from './ecrans.ts';
import { alerte, bouton, PREFIXE, puces, saisir } from './formulaires.ts';
import { cibleDe, enReglages, type Contexte } from './modifier.ts';

/** En haut de chaque écran, pour quelqu'un qui n'a jamais vu le projet. */
export const AIDES: Record<Etape, string[]> = {
  depart: [
    'Le pont lit ton plan de culture dans Ouvre ta ferme (OTF), calcule combien d’eau il faut à chaque vanne, et te propose des durées d’arrosage dans Home Assistant. Il n’ouvre jamais une vanne lui-même.',
    'Cet assistant te pose les questions une par une. Compte environ une heure. Tu peux t’arrêter quand tu veux : tes réponses sont gardées. Rien n’est mis en service avant le dernier écran.',
    'À préparer : l’application Solem ouverte sur ton téléphone, et Home Assistant ouvert à côté pour y lire les noms.',
  ],
  boitiers: [
    'Un programmateur, c’est le boîtier Solem où sont branchés les fils des vannes. Ajoute-les un par un.',
    'Où trouver son nom : dans Home Assistant, Paramètres, puis Appareils et services, puis Entités. Cherche « arrosage ». Touche la ligne, puis la roue dentée : le nom à recopier est « ID d’entité ».',
  ],
  vannes: [
    'Une vanne, c’est le robinet électrique qui envoie l’eau dans un ou plusieurs jardins. Ajoute-les une par une, vergers compris.',
    'Où trouver son nom : au même endroit que les programmateurs. Cherche « valve ».',
    'Le numéro de sortie est le plus important : s’il est faux, l’eau part dans le mauvais jardin. En cas de doute, ouvre la sortie à la main dans l’application Solem et regarde ce qui est mouillé.',
  ],
  jardins: [
    'Voici les jardins de ton plan OTF. Pour chacun, choisis la vanne qui l’arrose. Une vanne peut arroser plusieurs jardins.',
    'Personne ne l’arrose, ou tu l’arroses à la main ? Choisis « aucune vanne ».',
  ],
  debits: [
    'Le débit dit combien d’eau tombe en une heure. Il se compte en millimètres : 1 mm, c’est 1 litre par mètre carré. Toutes les durées en dépendent.',
    'Pour le mesurer : pose quelques pots bien droits, arrose 15 minutes, mesure la hauteur d’eau en mm, puis multiplie par 4. Exemple : 2 mm dans les pots, cela fait 8 mm/h.',
    'Au goutte-à-goutte : litres donnés en une heure sur une planche, divisés par la surface de la planche en m². Exemple : 180 litres sur 12 m², cela fait 15 mm/h.',
    'Tu ne sais pas ? Laisse vide. Le pont calculera le besoin, mais ne proposera pas de durée. Ne mets pas un nombre au hasard.',
  ],
  programmes: [
    'Dans Solem, un programme ouvre plusieurs vannes, l’une après l’autre. Recopie ici ceux qui existent déjà. Le pont ne crée rien dans Solem : s’il en manque un, crée-le d’abord là-bas.',
    'Ajoute-les dans l’ordre où ils doivent partir : le premier de la liste part en premier. La pompe est commune, ils ne partent jamais ensemble.',
  ],
  heures: [
    '« Le pont » : chaque semaine, il choisit les jours, les heures et les minutes, puis te les propose. Rien ne part sans ton accord. C’est le plus simple.',
    '« Moi » : tu gardes tes jours dans Solem, et le pont calcule seulement les minutes. Laisse alors toutes les heures vides.',
    'Restriction d’eau, jours sans arrosage : cela se règle après, dans l’écran « Cette semaine ».',
  ],
  sol: [
    'La terre garde l’eau comme un réservoir. Du sable en garde peu : il faut arroser souvent. Du limon profond en garde beaucoup : on peut attendre plus longtemps.',
    'Prends une poignée de terre humide et presse-la. Sable : gratte, ne tient pas en boule. Limon sableux : la boule tient mal. Limon équilibré : la boule tient, avec quelques grains. Limon fin : doux comme de la farine. Limon argileux : se roule en boudin, qui casse si on le plie. Argile : colle, le boudin se plie en anneau.',
    'Tu ne sais pas ? Laisse « je ne sais pas » : une valeur prudente sert. Tes jardins ont des terres différentes ? Réponds pour la plus légère ; chaque jardin se règle ensuite à part, dans l’écran « Sol ».',
  ],
  cultures: [
    'Chaque culture boit plus ou moins. Le pont le lit dans des tables publiées, mais il faut lui dire à quelle ligne ressemble chaque culture de ton plan.',
    'Choisis la plus proche : même famille, même taille, même durée. Le nombre entre parenthèses dit combien elle boit au plus fort, comparé à un gazon bien arrosé : 1, autant ; 0,5, moitié moins.',
    '« Plus tard » est permis. Mais la vanne qui arrose cette culture n’aura pas de durée proposée tant qu’elle est en place.',
  ],
  relecture: ['Relis tranquillement, surtout « Où va l’eau ». Rien n’est envoyé à Solem, et tout se change ensuite dans la page.'],
};

export type Demande = { e: string | null; v: string | null };
export type Qui = { nom: string; autorisee: boolean };
type Situation = { source: Source; b: Brouillon; commence: boolean; plan: PlanOtf | null; m: Modeles; version: string };
export type Reponse = { code: number; titre: string; contenu: string } | { aller: string };

const adresse = (x: Etape, v?: string | number) => `./assistant?e=${x}${v === undefined ? '' : `&v=${v}`}`;
const htmlAdresse = (x: Etape, v?: string | number) => e(adresse(x, v));
const lien = (x: Etape, texte: string, v?: string | number) => `<a href="${htmlAdresse(x, v)}">${e(texte)}</a>`;

function situation(c: Contexte): Situation {
  const source = lireSource(c.env.SOURCE_OTF);
  const { b, commence } = lireBrouillon(c.racine, source);
  const plan = lireCache(path.join(c.racine, 'donnees', `plan-otf-${source}.json`));
  return { source, b, commence, plan, m: lireModeles(c.racine), version: empreinte(JSON.stringify([b, plan?.lueLe ?? null])) };
}
const lireEtape = (q: Demande): Etape | null => (q.e === null ? 'depart' : estEtape(q.e) ? q.e : null);
/** La ligne ouverte : un numéro connu, `nouveau`, ou la liste (`undefined`). */
function lireLigne(s: Situation, etape: Etape, v: string | null): number | null | undefined {
  if (!estCollection(etape) || v === null) return undefined;
  if (v === 'nouveau') return null;
  const id = /^\d{1,6}$/.test(v) ? Number(v) : NaN;
  return (s.b[etape] as Array<{ id: number }>).some((x) => x.id === id) ? id : undefined;
}

const tete = (s: Situation, jeton: string) => `<input type="hidden" name="jeton" value="${e(jeton)}"><input type="hidden" name="version" value="${e(s.version)}">`;
const aides = (x: Etape) => `<section>${AIDES[x].map((t) => `<p>${e(t)}</p>`).join('')}</section>`;
const titre = (x: Etape) => `Étape ${LISTE_ETAPES.indexOf(x) + 1} sur ${LISTE_ETAPES.length} : ${ETAPES[x]}`;
const pied = (x: Etape) => { const avant = LISTE_ETAPES[LISTE_ETAPES.indexOf(x) - 1]; return `<p>${avant ? `${lien(avant, `‹ ${ETAPES[avant]}`)} · ` : ''}<a href="./">Accueil</a></p>`; };
const suite = (x: Etape) => `<section><nav><a href="${htmlAdresse(suivante(x))}"><b>Continuer : ${e(ETAPES[suivante(x)])}</b><span>›</span></a></nav></section>`;
const listeManques = (l: Manque[]) => `<ul>${l.map((x) => `<li><div>${e(x.texte)}</div><span>${lien(x.etape, 'y aller ›')}</span></li>`).join('')}</ul>`;

function formulaire(s: Situation, etape: Etape, id: number | null | undefined, jeton: string, valeurs: Record<string, string>, refus: Record<string, string>): string {
  const champs = champsEtape(etape, s.b, s.plan, s.m, id ?? null);
  const une = (c: Champ) => {
    const note = [c.note, c.vide ? `vide : ${c.vide}` : ''].filter(Boolean).join(' ; ');
    return `<li class="case"><label for="${e(c.id)}"><b>${e(c.nom)}</b>${note ? `<small>${e(note)}</small>` : ''}</label>${saisir(c, valeurs[c.id] ?? c.texte)}${refus[c.id] ? `<div class="refus">Refusé : ${e(refus[c.id])}</div>` : ''}</li>`;
  };
  const sections = [...new Set(champs.map((c) => c.section))].map((t) => bloc(t, `<ul>${champs.filter((c) => c.section === t).map(une).join('')}</ul>`));
  const ou = id === undefined ? htmlAdresse(etape) : htmlAdresse(etape, id ?? 'nouveau');
  return `<form method="post" action="${ou}">${tete(s, jeton)}${sections.join('')}<p>${bouton('garder', id === undefined ? 'Garder et continuer' : id === null ? 'Ajouter' : 'Garder')}${typeof id === 'number' ? bouton('retirer', 'Retirer de la liste', true) : ''}</p></form>${id === undefined ? '' : `<p>${lien(etape, '‹ Revenir à la liste')}</p>`}`;
}

function lignesDe(b: Brouillon, etape: Collection): Array<{ id: number; nom: string; note: string }> {
  if (etape === 'boitiers') return b.boitiers.map((x) => ({ id: x.id, nom: nomLisible(x.interrupteur), note: x.interrupteur }));
  if (etape === 'vannes') return b.vannes.map((v) => ({ id: v.id, nom: nomDeLaVanne(v), note: `${nomBoitier(b, v.boitier)}, sortie ${v.station} ; ${typeLisible(v.systeme)}` }));
  return b.programmes.map((p) => ({ id: p.id, nom: `${nomBoitier(b, p.boitier)}, « ${p.nom} »`, note: `${placeLisible(p.place)} ; ${b.vannes.filter((v) => p.vannes.includes(v.id)).map(nomDeLaVanne).join(', ')}` }));
}
function collection(s: Situation, etape: Collection): string {
  const avant: Etape | null = etape !== 'boitiers' && !s.b.boitiers.length ? 'boitiers' : etape === 'programmes' && !s.b.vannes.length ? 'vannes' : null;
  if (avant) return `<section><p>D’abord : ${lien(avant, `${ETAPES[avant]} ›`)}</p></section>`;
  const l = lignesDe(s.b, etape);
  return bloc(l.length ? `Déjà dans la liste (${l.length})` : 'La liste est vide', `<nav>${l.map((x) => `<a href="${htmlAdresse(etape, x.id)}"><span class="sol"><b>${e(x.nom)}</b><small>${e(x.note)}</small></span><span>›</span></a>`).join('')}<a href="${htmlAdresse(etape, 'nouveau')}"><b>+ Ajouter</b><span>›</span></a></nav>`)
    + (l.length ? suite(etape) : '');
}

/** Ce qui est rempli dans la configuration du pont. Jamais une valeur : seulement « rempli » ou « manque ». */
function connexions(c: Contexte, s: Situation): string {
  const rempli = (...noms: string[]) => noms.every((n) => (c.env[n] ?? '').trim() !== '');
  const degres = (n: string, max: number) => { const t = (c.env[n] ?? '').trim(); return t !== '' && Math.abs(Number(t)) <= max; };
  const saison = c.env.OTF_SAISON?.trim();
  const jardins = jardinsAPlacer(s.plan);
  const lignes: Array<[string, boolean, string]> = [
    ['Ton plan de culture', s.plan !== null, s.plan ? `saison ${s.plan.saison}, ${jardins!.length} jardins, lu le ${s.plan.lueLe.slice(0, 10)}${saison && saison !== String(s.plan.saison) ? ` ; attention, la saison réglée est ${saison} : le relire` : ''}`
      : c.env.PAGE_COPIE === 'oui' ? 'cette application d’essai ne lit pas OTF : faire l’assistant sur la machine du pont' : 'pas encore lu. Sur la machine du pont : « npm run otf:verifier », puis rouvrir cette page'],
    ...(c.env.PAGE_COPIE === 'oui' || s.source === 'faux' ? [] : [
      ['Clé d’Ouvre ta ferme', rempli('OTF_API_TOKEN'), 'sans elle, pas de plan de culture'],
      ['Messagerie de Home Assistant (MQTT)', rempli('MQTT_URL'), 'sans elle, rien ne s’affiche dans Home Assistant'],
      ['Accès à Home Assistant', rempli('HA_URL', 'HA_JETON'), 'sans lui, le pont ne sait pas ce qui a déjà été arrosé. Pour l’essayer : « npm run ha:tester »'],
      ['Position de la ferme', degres('METEO_LATITUDE', 90) && degres('METEO_LONGITUDE', 180), 'sans elle, pas de météo, donc pas de plan. Relis-la bien : une position fausse ne se voit pas'],
    ] as Array<[string, boolean, string]>),
  ];
  return bloc('Ce que le pont a déjà', `<ul>${lignes.map(([nom, ok, note]) => `<li><div><b>${e(nom)}</b><small>${e(note)}</small></div><span>${ok ? '✓ rempli' : 'manque'}</span></li>`).join('')}</ul><p class="note">Les mots de passe ne se tapent jamais dans cette page : ils vont dans le fichier .env, sur la machine du pont. « Rempli » ne veut pas dire « essayé ».</p>`);
}
function depart(c: Contexte, s: Situation, jeton: string): string {
  const fait = new Set(manques(s.b, s.plan).map((x) => x.etape));
  return (s.source === 'faux' ? bloc('Entraînement', '<p>Le pont lit le faux plan, avec des jardins inventés. Tu peux tout essayer : à la fin, rien n’est mis en service. Pour ta vraie ferme : SOURCE_OTF=vrai dans le fichier .env.</p>') : '')
    + connexions(c, s)
    + bloc('Tu as déjà une sauvegarde du pont ?', '<p>Inutile de tout refaire. Sur la machine du pont : « npm run reglages -- importer », suivi du nom du fichier.</p>')
    + bloc('Les étapes', `<nav>${LISTE_ETAPES.slice(1).map((x) => `<a href="${htmlAdresse(x)}"><b>${e(ETAPES[x])}</b><span>${s.commence && x !== 'relecture' && !fait.has(x) && (x !== 'sol' || s.b.sol) && (x !== 'cultures' || s.b.cultures) ? '✓ ' : ''}›</span></a>`).join('')}</nav>`)
    + (s.commence ? `<section><details><summary>Tout recommencer</summary><p>Tes réponses sont mises de côté, puis la liste repart à vide.</p><form method="post" action="${htmlAdresse('depart')}">${tete(s, jeton)}<p>${bouton('recommencer', 'Recommencer à vide', true)}</p></form></details></section>` : '');
}

/** Les fichiers construits et contrôlés comme ceux d'une ferme en service. Une erreur : exception. */
function controler(s: Situation) {
  const textes = construire(s.b, s.plan!, s.m);
  const p = preparer(textes, memoireVide(), s.plan, true);
  return { textes, alertes: p.alertes, reglages: enReglages(cibleDe(textes), p.avant) as Reglages };
}
function relecture(c: Contexte, s: Situation, jeton: string): string {
  const reste = manques(s.b, s.plan);
  if (reste.length) return alerte(`Il manque encore (${reste.length})`, listeManques(reste));
  let fait: ReturnType<typeof controler>;
  try {
    fait = controler(s);
  } catch (x) {
    if (!(x instanceof ErreurZones)) throw x;
    return alerte('Ces réponses ne vont pas ensemble', `<p>${e(x.message)}</p>`);
  }
  const { solem, zones } = fait.reglages;
  const calcul = premierCalcul(s.plan!, fait.reglages, aujourdhui(c.maintenant));
  const sans = (zones as { jardins_sans_vanne?: string[] }).jardins_sans_vanne;
  const savoir = aSavoir(s.b, s.plan);
  return alerte('Où va l’eau : à relire', puces(destinations(solem, zones).map(phraseDestination)) + (sans?.length ? `<p>Arrosés par aucune vanne : ${e(sans.join(', '))}.</p>` : ''))
    + (savoir.length ? bloc('Bon à savoir', listeManques(savoir)) : '')
    + bloc('Premier calcul, pour voir', `<p class="note">${e(calcul.contexte)}</p><ul>${calcul.lignes.map((l) => `<li><div><b>${e(l.nom)}</b><small>${e(l.texte)}</small></div></li>`).join('')}</ul>${[...fait.alertes, ...calcul.alertes].length ? `<details><summary>Alertes de cet essai (${[...fait.alertes, ...calcul.alertes].length})</summary>${puces([...fait.alertes, ...calcul.alertes])}</details>` : ''}`)
    + bloc('Valeurs de départ, à ajuster avec le temps', puces(['Combien de jours au plus entre deux arrosages, et la plus petite dose : celles du modèle. Écran « Types d’arrosage ».', 'Vitesse à laquelle la terre absorbe : 7,5 mm/h, celle d’un limon argileux. Écran « Sol ».'.replace('7,5', String((solem.frequence ?? (s.m.solem.frequence as { infiltration_mm_h: number })).infiltration_mm_h).replace('.', ',')), 'Engrais verts : pas arrosés. Écran « Saison ».', 'Méthodes notées dans OTF (paillage, goutte-à-goutte) : les noms du modèle. Écran « Cultures ».']))
    + (s.source === 'faux' ? bloc('Entraînement réussi', '<p>Tout est bon. Avec le faux plan, rien n’est mis en service.</p>')
      : `<form method="post" action="${htmlAdresse('relecture')}">${tete(s, jeton)}${bloc('Terminer', '<p>Tes réglages entrent en service pour les calculs du pont. Rien n’est envoyé à Solem : dans Home Assistant, l’envoi reste « à blanc » jusqu’à ce que tu confirmes un premier plan.</p>')}<p>${bouton('creer', 'Mettre en service mes réglages')}</p></form>`);
}
const APRES = [
  'Redémarrer le pont, puis regarder dans Home Assistant si ses capteurs arrivent.',
  'Ouvrir chaque sortie à la main dans l’application Solem, et voir si le bon jardin est mouillé.',
  'Ouvrir l’écran « Home Assistant » de cette page : choisir le téléphone, télécharger le package et le tableau de bord, et les poser (docs/ha/PLAN-SEMAINE.md, docs/ha/CARTE-IRRIGATION.md).',
  'Laisser tourner une semaine « à blanc » : comparer les durées proposées avec les tiennes, sans rien envoyer.',
  'Faire une sauvegarde : « npm run reglages -- exporter », et copier le fichier sur une autre machine.',
];

const fermee = (pourquoi: string, enService: boolean): Reponse => ({ code: 200, titre: 'Assistant de départ', contenu: bloc('L’assistant ne sert plus ici', `<p>${e(pourquoi)}</p>`) + (enService ? bloc('Après la première configuration', puces(APRES)) : '') });
const illisible = (x: unknown, jeton: string): Reponse => ({ code: 200, titre: 'Assistant de départ', contenu: alerte('Brouillon illisible', `<p>${e(x instanceof Error ? x.message : '')}. Le mettre de côté et repartir à vide ?</p><form method="post" action="${htmlAdresse('depart')}"><input type="hidden" name="jeton" value="${e(jeton)}"><input type="hidden" name="version" value=""><p>${bouton('recommencer', 'Recommencer à vide')}</p></form>`) });

function ecran(c: Contexte, s: Situation, etape: Etape, id: number | null | undefined, jeton: string, code = 200, valeurs: Record<string, string> = {}, refus: Record<string, string> = {}, erreur: string | null = null): Reponse {
  const dit = erreur ?? (Object.keys(refus).length ? 'Une case est refusée, voir plus bas.' : null);
  const corps = etape === 'depart' ? depart(c, s, jeton) : etape === 'relecture' ? relecture(c, s, jeton)
    : estCollection(etape) && id === undefined ? collection(s, etape)
      : estCollection(etape) && etape !== 'boitiers' && (!s.b.boitiers.length || (etape === 'programmes' && !s.b.vannes.length)) ? collection(s, etape)
        : etape === 'jardins' && !s.plan ? `<section><p>Le plan OTF n’a pas encore été lu : voir ${lien('depart', ETAPES.depart)}.</p></section>`
          : (etape === 'jardins' || etape === 'debits' || etape === 'sol') && !s.b.vannes.length ? `<section><p>D’abord : ${lien('vannes', `${ETAPES.vannes} ›`)}</p></section>`
            : etape === 'cultures' && !champsEtape(etape, s.b, s.plan, s.m, null).length ? `<section><p>Aucune culture à montrer ici${s.plan ? '' : ' : le plan OTF n’a pas encore été lu'}.</p></section>${suite(etape)}`
              : formulaire(s, etape, id, jeton, valeurs, refus);
  return { code, titre: titre(etape), contenu: (dit ? alerte('Pas gardé', `<p>${e(dit)}</p>`) : '') + aides(etape) + corps + pied(etape) };
}

export function lireAssistant(c: Contexte, q: Demande, qui: Qui, jeton: string): Reponse | null {
  const etape = lireEtape(q);
  if (!etape) return null;
  if (!qui.autorisee) return { code: 200, titre: 'Assistant de départ', contenu: bloc('Lecture seule', '<p>Pour répondre à l’assistant, ce nom d’utilisateur doit être dans « personnes_autorisees » (configuration de l’application).</p>') };
  const a = acces(c.racine, c.env);
  if (a.etat === 'ferme') return fermee(a.pourquoi, a.enService);
  let s: Situation;
  try {
    s = situation(c);
  } catch (x) {
    if (!(x instanceof ErreurDepot)) throw x;
    return illisible(x, jeton);
  }
  return ecran(c, s, etape, lireLigne(s, etape, q.v), jeton);
}

export type Envoi = { action: string | null; version: string | null; valeurs: Record<string, string> };
/** Un écran rempli. Le jeton et le droit de modifier sont déjà vérifiés. `null` : adresse ou action inconnue. */
export function agirAssistant(c: Contexte, q: Demande, qui: Qui, jeton: string, x: Envoi): Reponse | null {
  const etape = lireEtape(q);
  if (!etape) return null;
  const a = acces(c.racine, c.env);
  if (a.etat === 'ferme') return fermee(a.pourquoi, a.enService);
  const source = lireSource(c.env.SOURCE_OTF);
  let s: Situation;
  try {
    s = situation(c);
  } catch (err) {
    if (!(err instanceof ErreurDepot)) throw err;
    if (x.action !== 'recommencer') return illisible(err, jeton);
    rangerBrouillon(c.racine, source, c.maintenant);
    return { aller: adresse('depart') };
  }
  const id = lireLigne(s, etape, q.v);
  if (x.version !== s.version) return ecran(c, s, etape, id, jeton, 409, {}, {}, 'Une réponse ou le plan OTF a changé depuis l’ouverture de cette page. Voici les réponses d’aujourd’hui : recommencer cet écran.');
  if (x.action === 'recommencer' && etape === 'depart') {
    rangerBrouillon(c.racine, source, c.maintenant);
    return { aller: adresse('depart') };
  }
  if (x.action === 'creer' && etape === 'relecture') {
    if (manques(s.b, s.plan).length) return ecran(c, s, etape, id, jeton, 422);
    try {
      installerPremiers({ racine: c.racine, env: c.env, environnement: lireEnvironnement(c.env.PONT_ENV).nom, source, maintenant: c.maintenant }, controler(s).textes, qui.nom);
    } catch (err) {
      if (!(err instanceof ErreurZones)) throw err;
      return ecran(c, s, etape, id, jeton, 409, {}, {}, err.message);
    }
    // Les réglages sont en service : un brouillon qui ne se range pas ne doit pas faire croire le contraire.
    try { rangerBrouillon(c.racine, source, c.maintenant); } catch { /* il ne sert plus */ }
    return { aller: './assistant' };
  }
  if (x.action === 'retirer' && estCollection(etape) && typeof id === 'number') {
    const r = retirer(etape, s.b, id);
    if ('raison' in r) return ecran(c, s, etape, id, jeton, 422, {}, {}, r.raison);
    ecrireBrouillon(c.racine, source, r.b);
    return { aller: adresse(etape) };
  }
  if (x.action !== 'garder' || etape === 'depart' || etape === 'relecture' || (estCollection(etape) && id === undefined)) return null;
  const r = repondre(etape, s.b, s.plan, s.m, id ?? null, x.valeurs);
  if (Object.keys(r.refus).length) return ecran(c, s, etape, id, jeton, 422, x.valeurs, r.refus);
  ecrireBrouillon(c.racine, source, r.b);
  return { aller: adresse(estCollection(etape) ? etape : suivante(etape)) };
}

/** Sur l'accueil : l'invitation à commencer ou à reprendre. Vide : la ferme est déjà réglée. */
export function invitation(c: Contexte): string {
  const a = acces(c.racine, c.env);
  if (a.etat === 'ferme') return '';
  let commence = true;
  try {
    commence = lireBrouillon(c.racine, lireSource(c.env.SOURCE_OTF)).commence;
  } catch {
    // Illisible : l'assistant le dit.
  }
  const nav = (t: string) => `<nav><a href="./assistant"><b>${e(t)}</b><span>›</span></a></nav>`;
  return a.etat === 'entrainement' ? bloc('Assistant de départ', `<p>Pour s’entraîner avec le faux plan. Rien n’est mis en service.</p>${nav(commence ? 'Reprendre l’entraînement' : 'S’entraîner')}`)
    : bloc('Bienvenue', `<p>Cette ferme n’a pas encore de réglages. L’assistant pose les questions une par une, avec une explication à chaque écran.</p>${nav(commence ? 'Reprendre la première configuration' : 'Commencer la première configuration')}`);
}
