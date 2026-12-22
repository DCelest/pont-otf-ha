// `npm run page` : la page « Réglages » sur ce PC seulement, pour la regarder. Lecture seule, rien n'est publié.
import { lancer } from '../zones/commandes.ts';
import { ouvrirPage, PORT_PAGE } from './serveur.ts';

await lancer(async ({ racine, env, ecrire }) => {
  await ouvrirPage('essai', { racine, env, ecrire });
  ecrire(`Page ouverte sur ce PC : http://127.0.0.1:${PORT_PAGE}/ (Ctrl+C pour arrêter)`);
  return 0;
});
