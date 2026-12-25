/* =====================================================
   Caisse — l'état de l'application
   =====================================================
   Avant, ces valeurs étaient des variables globales éparpillées dans un
   fichier de 800 lignes. Je les regroupe dans UN objet : quand je me demande
   « où est stocké le total ? », la réponse est toujours `etat.totalCents`.

   Les montants sont en centimes.
   ===================================================== */

export const etat = {
  utilisateurs: [],        // liste affichée au login (sans PIN)
  produits: [],            // produits actifs
  utilisateur: null,       // { nom, emoji, role } une fois connecté

  sessionId: null,         // id de la session en cours (null = pas encore démarrée)
  departEnregistre: null,  // caisse de départ enregistrée en base (null = pas de session)
  totalCents: 0,           // total des ventes de la session
  historique: [],          // ventes de la session, en mémoire (sert à annuler)
  stockReste: {},          // { 'Eau': 3 } stock restant, seulement pour les produits suivis
};

/* Quand quelqu'un se déconnecte ou qu'une session est clôturée, je remets
   à zéro tout ce qui concerne la session (mais pas la liste des produits). */
export function reinitialiserSession() {
  etat.sessionId = null;
  etat.departEnregistre = null;
  etat.totalCents = 0;
  etat.historique = [];
}
