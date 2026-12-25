/* =====================================================
   Pause Verlomme — catalogue des produits
   =====================================================
   La caisse et la page Stock affichent la même liste : produits actifs,
   dans l'ordre choisi dans le panneau admin. Je la charge ici, une fois. */

import { sb } from './api.js';

/** Renvoie les produits actifs : [{ nom, emoji, prix (centimes), cat }, …] */
export function chargerProduitsActifs() {
  return sb.lire('produits?actif=eq.true&order=ordre.asc,id.asc&select=nom,emoji,prix,cat');
}

/** Les catégories dans l'ordre où elles apparaissent (sans doublon). */
export const categories = produits => [...new Set(produits.map(p => p.cat))];
