// La page « Réglages » dans son propre conteneur (session 9i, compose.page.yaml), pour une ferme sans Home Assistant OS. Elle partage
// seulement donnees/ et config/ avec le pont : ni jeton OTF, ni mot de passe MQTT, ni jeton Home Assistant n'y entrent.
import path from 'node:path';
import { ouvrirPage, PORT_PAGE } from './serveur.ts';

if (import.meta.main) {
  try {
    await ouvrirPage('reseau', { racine: path.join(import.meta.dirname, '..', '..'), env: process.env, ecrire: (l) => console.log(l) });
    console.log(`Page « Réglages » prête, port ${PORT_PAGE}, réseau local seulement, avec mot de passe. Elle n'arrose rien et n'envoie rien.`);
    for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => process.exit(0));
  } catch (x) {
    console.error(`Échec : ${x instanceof Error ? x.message : 'erreur inconnue'}`);
    process.exitCode = 1;
  }
}
