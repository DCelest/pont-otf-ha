// Génère src/repris/cultures-reference.ts depuis la migration du module OTF (lecture seule de vendor/) :
// vendor/module-otf/drizzle/0023_crop_water_need.sql (jeu commun : CRIIAM Sud et FAO-56).
// Relancer : npm run cultures:generer (après scripts/sources.ps1).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const racine = path.join(import.meta.dirname, '..');
const SQL = path.join(racine, 'vendor', 'module-otf', 'drizzle', '0023_crop_water_need.sql');
const SORTIE = path.join(racine, 'src', 'repris', 'cultures-reference.ts');
const COMMIT = '3982748e3e7e8bf49321109040d91d2cdab23dbb';

type Valeur = string | number | null;
const sql = readFileSync(SQL, 'utf8');

/** Les n-uplets `( … )` qui suivent `INSERT INTO \`table\`` jusqu'au `;`. */
function nuplets(table: string): Valeur[][] {
  const debut = sql.indexOf(`INSERT INTO \`${table}\``);
  if (debut < 0) throw new Error(`table absente : ${table}`);
  const valeurs = sql.indexOf('VALUES', debut);
  const lignes: Valeur[][] = [];
  let i = valeurs + 'VALUES'.length;
  let courant: Valeur[] | null = null;
  while (i < sql.length) {
    const c = sql[i]!;
    if (courant === null) {
      if (c === ';') break;
      if (c === '(') courant = [];
      i += 1;
      continue;
    }
    if (c === ')') { lignes.push(courant); courant = null; i += 1; continue; }
    if (c === ',' || /\s/.test(c)) { i += 1; continue; }
    if (c === "'") {
      let texte = '';
      i += 1;
      for (;;) {
        if (sql[i] === "'" && sql[i + 1] === "'") { texte += "'"; i += 2; continue; }
        if (sql[i] === "'") { i += 1; break; }
        texte += sql[i];
        i += 1;
      }
      courant.push(texte);
      continue;
    }
    const m = /^(NULL|-?\d+(\.\d+)?)/.exec(sql.slice(i));
    if (!m) throw new Error(`valeur illisible dans ${table} : ${sql.slice(i, i + 30)}`);
    courant.push(m[1] === 'NULL' ? null : Number(m[1]));
    i += m[0].length;
  }
  return lignes;
}

const cultures = nuplets('irrigation_crop_reference_crops');
const stades = nuplets('irrigation_crop_reference_stages');
const saisons = nuplets('irrigation_crop_reference_seasons');
const debuts = nuplets('irrigation_crop_reference_stage_starts');

// Mois de chaque jeu : recopie de la requête WITH RECURSIVE de la migration (commentaire « Les mois de chaque jeu »).
function jeuDuMois(id: string, mois: number): number {
  if (['criiam-betterave', 'fao-navet'].includes(id)) return mois >= 4 && mois <= 8 ? 1 : 2;
  if (['criiam-chou-fleur', 'fao-brocoli', 'fao-cruciferes'].includes(id)) return mois >= 3 && mois <= 8 ? 1 : 2;
  if (id === 'criiam-salade-ete') return mois >= 3 && mois <= 10 ? 1 : mois === 2 ? 3 : 2;
  return 1;
}
const MOIS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
function moisDuJeu(id: string, jeu: number): number[] {
  return MOIS.filter((m) => jeuDuMois(id, m) === jeu);
}

const sorties = cultures.map((c) => {
  const [id, , , nom, source, forme, kcIni, kcMid, kcFin, abattement, finCalendrier, leveeSemis, leveePlantation, url, releve, sourceDates] = c as [
    string, string, null, string, string, string, number | null, number | null, number | null, number | null, string | null, number, number, string, string, string,
  ];
  const sesStades = stades.filter((s) => s[0] === id);
  const sesJeux = saisons.filter((s) => s[0] === id).map((s) => s[1] as number);
  let courbe: unknown;
  if (forme === 'trapezoid') {
    courbe = {
      shape: 'trapezoid', kcInitial: kcIni, kcMid, kcEnd: kcFin, abatement: abattement,
      sets: saisons.filter((s) => s[0] === id).map((s) => ({
        months: moisDuJeu(id, s[1] as number),
        value: { initial: s[2], development: s[3], mid: s[4], late: s[5] },
      })),
    };
  } else if (forme === 'steps') {
    courbe = {
      shape: 'steps',
      stages: sesStades.map((s) => ({ rank: s[1], label: s[2], kc: s[3] })),
      sets: sesJeux.map((jeu) => ({
        months: moisDuJeu(id, jeu),
        value: debuts
          .filter((d) => d[0] === id && d[1] === jeu)
          .sort((a, b) => (a[2] as number) - (b[2] as number))
          .map((d) => ({
            anchor: d[4] === null ? { from: d[3] } : { from: d[3], days: d[4] },
            estimated: d[6] === 1,
          })),
      })),
    };
  } else {
    const installation = sesStades.find((s) => s[6] !== null);
    courbe = {
      shape: 'calendar',
      stages: sesStades.filter((s) => s[6] === null).map((s) => ({ rank: s[1], label: s[2], kc: s[3], start: s[4], estimated: s[5] === 1 })),
      end: finCalendrier,
      establishment: installation ? { rank: installation[1], label: installation[2], kc: installation[3], months: installation[6] } : null,
    };
  }
  return {
    id, name: nom, source, curve: courbe,
    emergenceDelayDays: { 'direct-sowing': leveeSemis, planting: leveePlantation },
    sourceUrl: url, surveyedOn: releve, datesSource: sourceDates,
  };
});

const texte = `// FICHIER GÉNÉRÉ par scripts/generer-cultures-reference.ts : ne pas modifier à la main.
// Origine : lechampdelaurore-boop/module-irrigation-otf-public, commit ${COMMIT},
// fichier drizzle/0023_crop_water_need.sql (jeu commun : ${sorties.length} cultures de référence,
// CRIIAM Sud relevé le 29/10/2026, FAO-56 tableaux 11 et 12 relus le 31/10/2026).
// Licence : PolyForm Shield 1.0.0 (voir LICENSE et NOTICE).
// Chaque culture garde l'adresse de sa source (sourceUrl), la date du relevé et la source des dates de stade.
import type { ReferenceCrop } from './reference.ts';

export type CultureReference = ReferenceCrop & { sourceUrl: string; surveyedOn: string; datesSource: string };

export const CULTURES_REFERENCE: readonly CultureReference[] = ${JSON.stringify(sorties, null, 2)};
`;
writeFileSync(SORTIE, texte, 'utf8');
console.log(`${sorties.length} cultures de référence écrites dans ${path.relative(racine, SORTIE)}.`);
