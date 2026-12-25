/* =====================================================
   Admin — gestion des utilisateurs (ceux qui se connectent à la caisse)
   ===================================================== */

import { $, afficher, masquer, esc, toast } from '../utils.js';
import { client } from './auth.js';

let utilisateurs = [];

export async function chargerUtilisateurs() {
  try {
    utilisateurs = await client.lire('users?order=id.asc&select=*');
  } catch {
    utilisateurs = [];
  }
}

export function afficherUtilisateurs() {
  const zone = $('users-liste');
  if (!utilisateurs.length) {
    zone.innerHTML = '<div class="empty-state">Aucun utilisateur.</div>';
    return;
  }
  zone.innerHTML = utilisateurs.map(u => `
    <div class="admin-item" data-action="user-ouvrir" data-id="${u.id}">
      <div class="admin-item-left">
        <span class="admin-emoji">${esc(u.emoji)}</span>
        <div class="admin-info">
          <div class="admin-nom">
            ${esc(u.nom)}
            ${u.role === 'admin' ? '<span class="badge-admin">Admin</span>' : ''}
            ${!u.actif ? '<span class="badge-off">Inactif</span>' : ''}
          </div>
          <div class="admin-sub">PIN : ${'•'.repeat(u.pin.length)}</div>
        </div>
      </div>
      <div class="admin-arrow">›</div>
    </div>`).join('');
}

/* ---------- Fenêtre d'édition ---------- */

export function ouvrirUtilisateur(id) {
  const u = id ? utilisateurs.find(x => x.id === Number(id)) : null;
  $('modal-user-titre').textContent = u ? "Modifier l'utilisateur" : 'Nouvel utilisateur';
  $('edit-user-id').value = u ? u.id : '';
  $('edit-user-emoji').value = u ? u.emoji : '🎒';
  $('edit-user-nom').value = u ? u.nom : '';
  $('edit-user-pin').value = u ? u.pin : '';
  $('edit-user-role').value = u ? u.role : 'eleve';
  $('edit-user-actif').checked = u ? u.actif : true;
  $('btn-delete-user').classList.toggle('hidden', !u);
  afficher('modal-user');
}

export const fermerUtilisateur = () => masquer('modal-user');

export async function sauvegarderUtilisateur() {
  const id = $('edit-user-id').value;
  const fiche = {
    emoji: $('edit-user-emoji').value.trim() || '🎒',
    nom: $('edit-user-nom').value.trim(),
    pin: $('edit-user-pin').value.trim(),
    role: $('edit-user-role').value,
    actif: $('edit-user-actif').checked,
  };

  if (!fiche.nom) { toast('⚠️ Prénom requis'); return; }
  if (!/^\d{4}$/.test(fiche.pin)) { toast('⚠️ PIN = 4 chiffres exactement'); return; }

  try {
    if (id) {
      await client.modifier(`users?id=eq.${id}`, fiche);
      toast('✅ Utilisateur modifié');
    } else {
      await client.creer('users', fiche);
      toast('✅ Utilisateur ajouté');
    }
    fermerUtilisateur();
    await chargerUtilisateurs();
    afficherUtilisateurs();
  } catch (e) {
    console.error(e);
    toast('⚠️ Erreur enregistrement');
  }
}

export async function supprimerUtilisateur() {
  const id = $('edit-user-id').value;
  if (!id) return;
  if (!confirm('Supprimer cet utilisateur ?')) return;
  try {
    await client.supprimer(`users?id=eq.${id}`);
    fermerUtilisateur();
    await chargerUtilisateurs();
    afficherUtilisateurs();
    toast('🗑️ Utilisateur supprimé');
  } catch {
    toast('⚠️ Erreur suppression');
  }
}
