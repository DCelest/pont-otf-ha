// Erreurs de la lecture OTF. Aucun message ne contient le jeton ni une valeur de la ferme.

export type CodeErreurOtf =
  | 'route-interdite'
  | 'jeton-absent'
  | 'jeton-refuse' // 401 : aucun nouvel essai
  | 'limite-atteinte' // 429 : arrêt d'une seconde, lecture abandonnée
  | 'statut'
  | 'reseau'
  | 'delai'
  | 'forme'
  | 'page-manquante'
  | 'trop-de-pages'
  | 'saison-indisponible'
  | 'ferme-ambigue'; // /me : plusieurs fermes (ou aucune)

export class ErreurOtf extends Error {
  readonly code: CodeErreurOtf;
  readonly statut: number | undefined;

  constructor(code: CodeErreurOtf, message: string, statut?: number) {
    super(message);
    this.name = 'ErreurOtf';
    this.code = code;
    this.statut = statut;
  }
}
