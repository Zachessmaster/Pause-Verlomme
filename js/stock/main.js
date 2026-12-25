/* =====================================================
   Page Stock — point d'entrée
   =====================================================
   Trois onglets, un fichier chacun :
     vue-stock.js  → ce qu'il reste de chaque produit
     vue-appro.js  → saisie des approvisionnements
     vue-bilan.js  → chiffre d'affaires et marge
   ===================================================== */

import { $, brancherActions } from '../utils.js';
import { initTheme, basculerTheme } from '../theme.js';
import { donnees, chargerProduits } from './donnees.js';
import { afficherStock, replierCategorie } from './vue-stock.js';
import { afficherAppro, deplierProduit, enregistrerProduit, reinitialiserStock } from './vue-appro.js';
import { afficherBilan } from './vue-bilan.js';

const ONGLETS = { stock: afficherStock, appro: afficherAppro, bilan: afficherBilan };
let ongletActif = 'stock';

function changerOnglet(nom) {
  ongletActif = nom;
  Object.keys(ONGLETS).forEach(n => {
    $('tab-' + n).classList.toggle('active', n === nom);
    $('tab-btn-' + n).classList.toggle('active', n === nom);
  });
  return ONGLETS[nom]();
}

/* Au démarrage, je charge d'abord les produits : sans eux aucun onglet n'a de sens. */
async function demarrer() {
  try {
    await chargerProduits();
  } catch (e) {
    console.error('Produits non chargés :', e);
    $('stock-vue').innerHTML = `
      <div class="empty-state">Impossible de charger les produits.</div>
      <button class="btn-secondary btn-plein" data-action="recharger">Réessayer</button>`;
    return;
  }
  changerOnglet('stock');
}

brancherActions({
  theme:                basculerTheme,
  onglet:               bouton => changerOnglet(bouton.dataset.onglet),
  recharger:            async () => { if (!donnees.produits.length) await demarrer(); else await changerOnglet(ongletActif); },
  'categorie-replier':  replierCategorie,
  'appro-deplier':      deplierProduit,
  'appro-enregistrer':  bouton => enregistrerProduit(bouton.dataset.nom),
  'reinitialiser-stock': async () => { if (await reinitialiserStock()) changerOnglet(ongletActif); },
});

initTheme();
demarrer();
