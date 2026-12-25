/* =====================================================
   Admin — gestion des produits
   ===================================================== */

import { $, afficher, masquer, esc, eur, toast } from '../utils.js';
import { categories } from '../catalogue.js';
import { client } from './auth.js';

let produits = [];   // tous les produits, actifs ou non

export async function chargerProduits() {
  try {
    produits = await client.lire('produits?order=ordre.asc,id.asc&select=*');
  } catch (e) {
    console.error(e);
    produits = [];
  }
}

export function afficherProduits() {
  const zone = $('produits-liste');
  if (!produits.length) {
    zone.innerHTML = '<div class="empty-state">Aucun produit. Ajoutez-en un !</div>';
    return;
  }
  zone.innerHTML = categories(produits).map(cat => `
    <div class="groupe-titre">${esc(cat)}</div>
    ${produits.filter(p => p.cat === cat).map(ligneProduit).join('')}`).join('');
}

function ligneProduit(p) {
  return `
    <div class="admin-item" data-action="produit-ouvrir" data-id="${p.id}">
      <div class="admin-item-left">
        <span class="admin-emoji">${esc(p.emoji)}</span>
        <div class="admin-info">
          <div class="admin-nom">${esc(p.nom)} ${!p.actif ? '<span class="badge-off">Inactif</span>' : ''}</div>
          <div class="admin-sub">${esc(p.cat)} · ${eur(p.prix)}</div>
        </div>
      </div>
      <div class="admin-arrow">›</div>
    </div>`;
}

/* ---------- Fenêtre d'édition ---------- */

/* Sans id : nouveau produit. Avec un id : je remplis la fenêtre avec le produit. */
export function ouvrirProduit(id) {
  const p = id ? produits.find(x => x.id === Number(id)) : null;
  $('modal-produit-titre').textContent = p ? 'Modifier le produit' : 'Nouveau produit';
  $('edit-produit-id').value = p ? p.id : '';
  $('edit-emoji').value = p ? p.emoji : '🍫';
  $('edit-nom').value = p ? p.nom : '';
  $('edit-prix').value = p ? (p.prix / 100).toFixed(2) : '';
  $('edit-cat').value = p ? p.cat : '';
  $('edit-actif').checked = p ? p.actif : true;
  $('btn-delete-produit').classList.toggle('hidden', !p);
  afficher('modal-produit');
}

export const fermerProduit = () => masquer('modal-produit');

export async function sauvegarderProduit() {
  const id = $('edit-produit-id').value;
  const emoji = $('edit-emoji').value.trim() || '🍫';
  const nom = $('edit-nom').value.trim();
  const prix = Math.round(parseFloat($('edit-prix').value) * 100);
  const cat = $('edit-cat').value.trim() || 'Snacks';
  const actif = $('edit-actif').checked;

  if (!nom) { toast('⚠️ Nom requis'); return; }
  if (isNaN(prix) || prix <= 0) { toast('⚠️ Prix invalide'); return; }

  try {
    if (id) {
      await renommerSiBesoin(Number(id), nom);
      await client.modifier(`produits?id=eq.${id}`, { emoji, prix, cat, actif });
      toast('✅ Produit modifié');
    } else {
      await client.creer('produits', { emoji, nom, prix, cat, actif, ordre: produits.length + 1 });
      toast('✅ Produit ajouté');
    }
    fermerProduit();
    await chargerProduits();
    afficherProduits();
  } catch (e) {
    console.error(e);
    toast(e.message === 'nom_deja_pris' ? '⚠️ Un produit porte déjà ce nom' : '⚠️ Erreur enregistrement');
  }
}

/* Le stock et les ventes retrouvent un produit PAR SON NOM. Si je change le
   nom ici sans le changer aussi là-bas, le stock de la semaine et l'historique
   des ventes se détacheraient du produit. La fonction SQL `renommer_produit`
   change tout en une seule opération : tout passe, ou rien. */
async function renommerSiBesoin(id, nouveauNom) {
  const actuel = produits.find(p => p.id === id);
  if (!actuel || actuel.nom === nouveauNom) return;
  await client.rpc('renommer_produit', { p_id: id, p_nom: nouveauNom });
}

export async function supprimerProduit() {
  const id = $('edit-produit-id').value;
  if (!id) return;
  if (!confirm('Supprimer ce produit définitivement ?')) return;
  try {
    await client.supprimer(`produits?id=eq.${id}`);
    fermerProduit();
    await chargerProduits();
    afficherProduits();
    toast('🗑️ Produit supprimé');
  } catch {
    toast('⚠️ Erreur suppression');
  }
}
