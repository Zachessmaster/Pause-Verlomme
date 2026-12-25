/* =====================================================
   Pause Verlomme — calculs de stock
   =====================================================
   La caisse (pastille de stock sur chaque produit) et la page Stock
   (cartes + bilan) doivent donner le MÊME chiffre. Je mets donc le calcul
   ici, une seule fois, pour qu'elles ne puissent jamais diverger. */

/** { 'Eau': 3, 'Coca': 5 } : nombre de ventes par produit. */
export function ventesParProduit(ventes) {
  const compte = {};
  ventes.forEach(v => { compte[v.produit] = (compte[v.produit] || 0) + 1; });
  return compte;
}

/** Ce que j'avais au total cette semaine : stock de départ + achats. */
export const totalDisponible = ligne => (ligne ? (ligne.depart || 0) + (ligne.qte_achat || 0) : 0);

/** Ce qu'il reste : total disponible − vendu, jamais en dessous de zéro. */
export const resteEnStock = (ligne, nbVendus) => Math.max(0, totalDisponible(ligne) - nbVendus);
