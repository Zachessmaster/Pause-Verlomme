/* =====================================================
   Page Stock — onglet « Stock » : ce qu'il reste de chaque produit
   ===================================================== */

import { $, esc } from '../utils.js';
import { categories } from '../catalogue.js';
import { ventesParProduit, totalDisponible, resteEnStock } from '../stock-calculs.js';
import { donnees, chargerDonnees, ligneDe } from './donnees.js';

export async function afficherStock() {
  $('stock-vue').innerHTML = '<div class="empty-state">Chargement…</div>';
  try {
    await chargerDonnees();
  } catch (e) {
    console.error('Chargement du stock impossible :', e);
    $('stock-vue').innerHTML = `
      <div class="empty-state">Impossible de charger le stock.</div>
      <button class="btn-secondary btn-plein" data-action="recharger">Réessayer</button>`;
    return;
  }

  const vendusSemaine = ventesParProduit(donnees.ventes);
  const html = categories(donnees.produits).map(cat => {
    const cartes = donnees.produits.filter(p => p.cat === cat).map(p => carteProduit(p, vendusSemaine[p.nom] || 0)).join('');
    return `
      <div class="cat-block">
        <div class="cat-header open" data-action="categorie-replier">
          <span>${esc(cat)}</span>
          <span class="cat-arrow">▾</span>
        </div>
        <div class="cat-grille ouvert">${cartes}</div>
      </div>`;
  }).join('');
  $('stock-vue').innerHTML = html;
}

/* Une carte : emoji, nom, « Départ · Acheté · Vendu », barre, quantité restante. */
function carteProduit(p, vendus) {
  const ligne = ligneDe(p.nom);
  const depart = ligne ? (ligne.depart || 0) : 0;
  const achete = ligne ? (ligne.qte_achat || 0) : 0;
  const total = totalDisponible(ligne);
  const reste = resteEnStock(ligne, vendus);
  const pct = total > 0 ? (reste / total * 100) : 0;
  const couleur = reste <= 0 ? 'low' : reste <= 2 ? 'mid' : 'ok';
  const alerte = reste <= 0 ? '⚠️ Épuisé' : reste <= 2 ? '⚠️ Presque vide' : '';

  return `
    <div class="stock-card">
      <div class="sc-emoji">${esc(p.emoji)}</div>
      <div class="sc-info">
        <div class="sc-nom">${esc(p.nom)}</div>
        <div class="sc-sub">Départ ${depart} · Acheté ${achete} · Vendu ${vendus}</div>
        <div class="sc-bar-wrap"><div class="sc-bar ${couleur}" style="width:${pct.toFixed(0)}%"></div></div>
        ${alerte ? `<div class="sc-alert">${alerte}</div>` : ''}
      </div>
      <div class="sc-right">
        <div class="sc-qty">${reste}</div>
        <div class="sc-unit">restants</div>
      </div>
    </div>`;
}

/* Replier / déplier une catégorie. */
export function replierCategorie(entete) {
  entete.classList.toggle('open');
  entete.nextElementSibling.classList.toggle('ouvert');
}
