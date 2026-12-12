// Choix de la source : SOURCE_OTF=faux (défaut) lit exemples/otf-faux/ ; vrai appelle l'API OTF.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ClientOtf, type Horloge, type RequeteFetch, type ReponseOtf, type RouteOtf } from './client.ts';
import { ErreurOtf } from './erreurs.ts';

export type Source = 'faux' | 'vrai';

export function lireSource(valeur: string | undefined): Source {
  const v = (valeur ?? 'faux').trim();
  if (v === 'faux' || v === 'vrai') return v;
  throw new Error(`SOURCE_OTF doit valoir « faux » ou « vrai » (reçu : ${v === '' ? 'vide' : 'autre valeur'}).`);
}

/** Un faux serveur OTF qui répond depuis les fichiers JSON, page par page comme le vrai. */
export function faussesReponses(dossier: string): RequeteFetch {
  return async (url): Promise<ReponseOtf> => {
    // La route vient de l'adresse demandée par le client, qui n'accepte que la liste blanche : pas de traversée de chemin.
    const route = `/${url.pathname.split('/').filter(Boolean).at(-1)}` as RouteOtf;
    let contenu: unknown;
    try {
      contenu = JSON.parse(readFileSync(path.join(dossier, `${route.slice(1)}.json`), 'utf8'));
    } catch {
      return { status: 404, ok: false, json: async () => ({}) };
    }
    const membres = (contenu as Record<string, unknown>)['hydra:member'];
    if (Array.isArray(membres) && url.searchParams.has('limit')) {
      const debut = Number(url.searchParams.get('start') ?? '1') - 1;
      const limite = Number(url.searchParams.get('limit'));
      const page: Record<string, unknown> = { 'hydra:member': membres.slice(debut, debut + limite), count: membres.length };
      if (debut + limite < membres.length) page['hydra:view'] = { 'hydra:next': 'page-suivante' };
      contenu = page;
    }
    return { status: 200, ok: true, json: async () => contenu };
  };
}

/** Horloge sans attente réelle : le faux plan n'appelle aucun réseau. */
export function horlogeVirtuelle(): Horloge {
  let t = 0;
  return { maintenant: () => t, dormir: async (ms) => void (t += ms) };
}

/** `fetchImpl` : tests seulement (simuler 401, 429, panne) ; aucun appel réseau n'est alors fait. */
export function creerClient(source: Source, env: Record<string, string | undefined>, racine: string, fetchImpl?: RequeteFetch): ClientOtf {
  if (fetchImpl) return new ClientOtf({ jeton: 'faux-jeton', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl, horloge: horlogeVirtuelle() });
  if (source === 'faux') {
    return new ClientOtf({
      jeton: 'faux-jeton',
      baseUrl: 'https://faux.invalide/0.1beta/',
      fetchImpl: faussesReponses(path.join(racine, 'exemples', 'otf-faux')),
      horloge: horlogeVirtuelle(),
    });
  }
  const jeton = env.OTF_API_TOKEN ?? '';
  if (!jeton.trim()) {
    throw new ErreurOtf('jeton-absent', 'OTF_API_TOKEN est vide dans .env (SOURCE_OTF=vrai).');
  }
  return new ClientOtf({ jeton });
}
