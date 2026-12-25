/* =====================================================
   Page Stock — onglet « Appro » : saisie des approvisionnements
   =====================================================
   Pour chaque produit je saisis le stock de départ, les quantités achetées et
   le coût total d'achat. Je garde ici EXACTEMENT le comportement d'origine :
   un enregistrement met à jour la ligne de la semaine si elle existe, sinon
   en crée une.
   ===================================================== */

import { sb } from '../api.js';
import { $, esc, eur, semaine, toast } from '../utils.js';
import { categories } from '../catalogue.js';
import { donnees, chargerDonnees, ligneDe } from './donnees.js';

export async function afficherAppro() {
  if (!donnees.lignes.length) {
    try { await chargerDonnees(); } catch (e) {
      console.error('Chargement du stock impossible :', e);
      $('appro-vue').innerHTML = `
        <div class="empty-state">Impossible de charger le stock : je ne peux pas enregistrer sans le connaître.</div>
        <button class="btn-secondary btn-plein" data-action="recharger">Réessayer</button>`;
      return;
    }
  }

  $('appro-vue').innerHTML = categories(donnees.produits).map(cat => `
    <div class="groupe-titre">${esc(cat)}</div>
    ${donnees.produits.filter(p => p.cat === cat).map(blocProduit).join('')}`).join('');
}

/* Un produit : un en-tête sur lequel on clique pour déplier trois champs. */
function blocProduit(p) {
  const ligne = ligneDe(p.nom);
  const nom = esc(p.nom);
  return `
    <div class="appro-block">
      <div class="appro-header" data-action="appro-deplier">
        <span>${esc(p.emoji)}</span>
        <span>${nom}</span>
        <span class="appro-prix">${eur(p.prix)} vente</span>
      </div>
      <div class="appro-fields">
        <div class="field-row">
          <label class="field-label">📦 Stock de départ (unités)</label>
          <input type="number" inputmode="numeric" min="0" placeholder="0"
                 id="dep_${nom}" value="${ligne ? ligne.depart : ''}">
        </div>
        <div class="field-row">
          <label class="field-label">🛒 Quantité achetée (unités)</label>
          <input type="number" inputmode="numeric" min="0" placeholder="0"
                 id="qte_${nom}" value="${ligne ? ligne.qte_achat : ''}">
        </div>
        <div class="field-row">
          <label class="field-label">💶 Coût total d'achat (€)</label>
          <input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"
                 id="cout_${nom}" value="${ligne ? (ligne.montant / 100).toFixed(2) : ''}">
        </div>
        <button class="btn-valider" data-action="appro-enregistrer" data-nom="${nom}">✓ Enregistrer</button>
      </div>
    </div>`;
}

export function deplierProduit(entete) {
  entete.nextElementSibling.classList.toggle('ouvert');
}

/* Enregistrer les trois valeurs d'un produit. Le nom vient d'un attribut
   data-nom (et non d'un onclick écrit à la main) : c'est ce qui permet à un
   produit comme « M&M's » de fonctionner malgré l'apostrophe. */
export async function enregistrerProduit(nom) {
  const depart   = parseInt($('dep_' + nom).value) || 0;
  const qteAchat = parseInt($('qte_' + nom).value) || 0;
  const coutEur  = parseFloat($('cout_' + nom).value) || 0;
  const montant  = Math.round(coutEur * 100);   // en centimes
  const existante = ligneDe(nom);

  try {
    if (existante) {
      await sb.modifier(`stock?id=eq.${existante.id}`, { depart, qte_achat: qteAchat, montant });
      Object.assign(existante, { depart, qte_achat: qteAchat, montant });
    } else {
      const lignes = await sb.creer('stock', { produit: nom, depart, qte_achat: qteAchat, montant, semaine: semaine() });
      if (lignes[0]) donnees.lignes.push(lignes[0]);
    }
    toast('✅ ' + nom + ' enregistré');
  } catch (e) {
    console.error('Erreur stock :', e);
    toast('⚠️ Erreur enregistrement');
  }
}

/* ---------- Remise à zéro du stock de la semaine ---------- */

/* Le code PIN d'un gestionnaire est vérifié PAR LE SERVEUR (fonction
   `reinitialiser_stock`). Avant, « 1234 » était écrit en dur dans ce fichier
   et n'importe qui pouvait le lire. */
export async function reinitialiserStock() {
  const pin = prompt('Code PIN du gestionnaire :');
  if (pin === null) return;
  if (!confirm(`Supprimer tout le stock de la semaine ${semaine()} ?`)) return;

  try {
    const resultat = await sb.rpc('reinitialiser_stock', { p_pin: pin.trim(), p_semaine: semaine() });
    if (resultat === 'pin_bloque')  { toast("⏳ Trop d'essais, réessayez dans une minute"); return false; }
    if (resultat !== 'ok')          { toast('Code incorrect'); return false; }
    donnees.lignes = [];
    toast('✅ Stock réinitialisé');
    return true;
  } catch (e) {
    console.error('Erreur reset :', e);
    toast('⚠️ Erreur reset stock');
    return false;
  }
}
