// Lot 19, GA : client Open-Meteo en lecture seule. Aucun appel réseau : `fetchImpl` simule Open-Meteo.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADRESSE_OPEN_METEO, ErreurMeteo, adresseMeteo, adressePermise, lireCoordonnees, lireMeteo, lireReponseMeteo, lireSourceMeteo, type RequeteMeteo,
} from '../src/meteo/client.ts';

const RACINE = path.join(import.meta.dirname, '..');
// Coordonnées inventées (milieu de l'océan) : jamais celles de la ferme.
const COORD = { METEO_LATITUDE: '10.123', METEO_LONGITUDE: '-30.987' };

const reponse = (json: unknown, status = 200) => ({ ok: status < 400, status, json: async () => json });
const daily = { time: ['2027-06-14', '2027-06-15'], et0_fao_evapotranspiration: [5.1, null], precipitation_sum: [0, 2.5] };

describe('Open-Meteo : liste blanche et coordonnées', () => {
  it('une seule adresse, GET, coordonnées arrondies à 0,01°, 7 jours passés et 8 à venir', async () => {
    const vus: Array<{ url: URL; methode: string; redirect: string }> = [];
    const fetchImpl: RequeteMeteo = async (url, init) => {
      vus.push({ url, methode: init.method, redirect: init.redirect });
      return reponse({ daily });
    };
    const m = await lireMeteo({ source: 'vrai', env: COORD, racine: RACINE, fetchImpl });
    expect(vus).toHaveLength(1);
    const { url } = vus[0]!;
    expect([vus[0]!.methode, vus[0]!.redirect]).toEqual(['GET', 'error']);
    expect(`${url.origin}${url.pathname}`).toBe(ADRESSE_OPEN_METEO);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: '10.12', longitude: '-30.99', daily: 'et0_fao_evapotranspiration,precipitation_sum', timezone: 'Europe/Paris', past_days: '7', forecast_days: '8',
    });
    expect(m.jours['2027-06-15']).toEqual({ et0_mm: null, pluie_mm: 2.5 });
    expect(m.source).toBe('vrai');
  });

  it('coordonnées absentes ou illisibles : erreur claire, aucun appel', async () => {
    let appels = 0;
    const fetchImpl: RequeteMeteo = async () => (appels++, reponse({ daily }));
    await expect(lireMeteo({ source: 'vrai', env: {}, racine: RACINE, fetchImpl })).rejects.toThrow('METEO_LATITUDE ou METEO_LONGITUDE est vide');
    expect(() => lireCoordonnees({ METEO_LATITUDE: '95', METEO_LONGITUDE: '2' })).toThrow('illisible');
    expect(lireCoordonnees({ METEO_LATITUDE: '45,678', METEO_LONGITUDE: '1.234' })).toEqual({ latitude: 45.68, longitude: 1.23 });
    expect(appels).toBe(0);
  });

  it('adressePermise refuse toute autre adresse', () => {
    expect(adressePermise(adresseMeteo({ latitude: 1, longitude: 2 }))).toBe(true);
    for (const autre of ['http://api.open-meteo.com/v1/forecast', 'https://api.open-meteo.com/v1/archive', 'https://exemple.invalide/v1/forecast']) {
      expect(adressePermise(new URL(autre))).toBe(false);
    }
    const avecNom = new URL(ADRESSE_OPEN_METEO);
    avecNom.username = 'x';
    expect(adressePermise(avecNom)).toBe(false);
  });

  it('les messages d\'erreur ne contiennent jamais les coordonnées', async () => {
    const cas: RequeteMeteo[] = [async () => reponse({}, 500), async () => { throw new Error(`échec vers ${String(COORD.METEO_LATITUDE)}`); }, async () => reponse({ daily: { time: 'x' } })];
    for (const fetchImpl of cas) {
      const e = await lireMeteo({ source: 'vrai', env: COORD, racine: RACINE, fetchImpl }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(ErreurMeteo);
      expect((e as Error).message).not.toMatch(/10\.1|30\.9|latitude=/);
    }
  });
});

describe('Open-Meteo : lecture de la réponse', () => {
  it('valeur absente = null (jamais 0), pluie négative = null, ET0 négative gardée (le plan la refuse)', () => {
    const j = lireReponseMeteo({ daily: { time: ['2027-01-01', '2027-01-02'], et0_fao_evapotranspiration: [-0.2, 'x'], precipitation_sum: [-1, null] } });
    expect(j).toEqual({ '2027-01-01': { et0_mm: -0.2, pluie_mm: null }, '2027-01-02': { et0_mm: null, pluie_mm: null } });
  });

  it('listes de longueurs différentes : refusé', () => {
    expect(() => lireReponseMeteo({ daily: { time: ['2027-01-01'], et0_fao_evapotranspiration: [], precipitation_sum: [0] } })).toThrow('illisible');
  });

  it('SOURCE_METEO : faux par défaut, autre valeur refusée', () => {
    expect(lireSourceMeteo(undefined)).toBe('faux');
    expect(lireSourceMeteo('vrai')).toBe('vrai');
    expect(() => lireSourceMeteo('oui')).toThrow('SOURCE_METEO');
  });

  it('faux fichier : semaine du 14/06/2027 = ET0 5 mm/j et 10 mm de pluie, pièges présents, sans réseau', async () => {
    const m = await lireMeteo({ source: 'faux', env: {}, racine: RACINE });
    const semaine = ['14', '15', '16', '17', '18', '19', '20'].map((j) => m.jours[`2027-06-${j}`]!);
    expect(semaine.map((j) => j.et0_mm)).toEqual([5, 5, 5, 5, 5, 5, 5]);
    expect(semaine.reduce((s, j) => s + (j.pluie_mm ?? 0), 0)).toBe(10);
    expect(m.jours['2027-07-05']!.et0_mm).toBeNull();
    expect(m.jours['2027-07-06']!.pluie_mm).toBeNull();
  });
});
