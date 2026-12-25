/* =====================================================
   Pause Verlomme — accès à Supabase (une seule copie)
   =====================================================
   Avant, chaque page avait sa propre copie de cette fonction, et chaque
   correction devait être refaite trois fois. Maintenant il n'y en a qu'une.

   Deux usages :
   - `sb`            : la caisse et le stock (clé publique, droits « anon »)
   - `creerClient()` : le panneau admin (jeton de l'admin connecté)
   ===================================================== */

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

/* Une erreur renvoyée par Supabase. Je garde le statut HTTP (401, 404…)
   et le code Supabase (ex. PGRST204) pour que les pages puissent réagir. */
export class ErreurApi extends Error {
  constructor(statut, corps) {
    super((corps && (corps.message || corps.msg)) || `Erreur ${statut}`);
    this.status = statut;
    this.code = corps && (corps.code || corps.error_code);
    this.details = corps;
  }
}

/* Je lis la réponse comme du texte d'abord : une réponse vide (204) n'est pas
   du JSON, et je ne veux pas qu'elle fasse planter l'appel. */
function lireJson(texte) {
  if (!texte) return {};
  try { return JSON.parse(texte); } catch { return { message: texte }; }
}

/**
 * Crée un client Supabase.
 *  - jeton     : fonction async qui renvoie le jeton de l'admin (sinon : accès public)
 *  - renouveler: fonction async appelée UNE fois si Supabase répond 401 (jeton expiré)
 */
export function creerClient({ jeton = null, renouveler = null } = {}) {
  async function requete(chemin, { methode = 'GET', corps, retour = 'representation' } = {}, nouvelEssai = true) {
    const entetes = {
      apikey: SUPABASE_KEY,   // la nouvelle clé publique va ici et SEULEMENT ici
      'Content-Type': 'application/json',
      Prefer: `return=${retour}`,
    };
    if (jeton) entetes.Authorization = `Bearer ${await jeton()}`;

    const reponse = await fetch(`${SUPABASE_URL}/rest/v1/${chemin}`, {
      method: methode,
      headers: entetes,
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });

    // Jeton refusé : je tente un renouvellement, une seule fois, puis je réessaie.
    if (reponse.status === 401 && renouveler && nouvelEssai) {
      await renouveler();
      return requete(chemin, { methode, corps, retour }, false);
    }

    const donnees = lireJson(await reponse.text());
    if (!reponse.ok) throw new ErreurApi(reponse.status, donnees);
    return donnees;
  }

  /* Supabase ne renvoie pas plus de 1000 lignes d'un coup, SANS prévenir.
     Pour tout lire (ex. les ventes de la semaine), je demande par pages de
     1000 jusqu'à la dernière. Le chemin doit contenir un `order=` pour que
     les pages se suivent sans trou ni doublon. */
  async function lireTout(chemin) {
    const PAGE = 1000;
    const separateur = chemin.includes('?') ? '&' : '?';
    let lignes = [];
    for (let debut = 0; ; debut += PAGE) {
      const page = await requete(`${chemin}${separateur}limit=${PAGE}&offset=${debut}`);
      lignes = lignes.concat(page);
      if (page.length < PAGE) return lignes;
    }
  }

  return {
    /** Lire : lire('produits?actif=eq.true&select=nom') → tableau de lignes */
    lire: chemin => requete(chemin),
    /** Lire TOUTES les lignes, même au-delà de 1000 (voir ci-dessus) */
    lireTout,
    /** Créer une ligne : renvoie les lignes créées (avec leur id) */
    creer: (table, corps) => requete(table, { methode: 'POST', corps }),
    /** Modifier : modifier('stock?id=eq.3', { depart: 4 }) */
    modifier: (chemin, corps) => requete(chemin, { methode: 'PATCH', corps, retour: 'minimal' }),
    /** Supprimer : supprimer('ventes?id=eq.12') */
    supprimer: chemin => requete(chemin, { methode: 'DELETE', retour: 'minimal' }),
    /** Appeler une fonction SQL : rpc('verifier_pin', { p_id: 1, p_pin: '1234' }) */
    rpc: (nom, args = {}) => requete(`rpc/${nom}`, { methode: 'POST', corps: args }),
  };
}

/* Client public : sert à la caisse et à la page Stock. */
export const sb = creerClient();
