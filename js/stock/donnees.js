/* =====================================================
   Page Stock — les données de la semaine
   =====================================================
   Les trois onglets (Stock, Appro, Bilan) travaillent sur les mêmes
   données : je les charge ici et ils les lisent. */

import { sb } from '../api.js';
import { chargerProduitsActifs } from '../catalogue.js';
import { lundi, semaine } from '../utils.js';

export const donnees = {
  produits: [],   // produits actifs
  lignes: [],     // table `stock` pour la semaine en cours (une ligne par produit)
  ventes: [],     // ventes de la semaine, depuis lundi
};

/* Si le chargement échoue, je laisse l'erreur remonter : la page affiche un
   message avec un bouton « Réessayer ». Surtout, je ne fais PAS comme si le
   stock était vide : l'Appro croirait qu'aucune ligne n'existe et en créerait
   un doublon à l'enregistrement. */
export async function chargerProduits() {
  donnees.produits = await chargerProduitsActifs();
}

export async function chargerDonnees() {
  const [lignes, ventes] = await Promise.all([
    sb.lire(`stock?semaine=eq.${encodeURIComponent(semaine())}&select=*`),
    sb.lireTout(`ventes?select=produit,prix,created_at&created_at=gte.${lundi()}T00:00:00&order=id.asc`),
  ]);
  donnees.lignes = lignes;
  donnees.ventes = ventes;
}

/* La ligne de stock d'un produit pour cette semaine (ou null s'il n'y en a pas). */
export const ligneDe = nom => donnees.lignes.find(l => l.produit === nom) || null;
