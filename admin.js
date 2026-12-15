/* =====================================================
   CAFET ROGER VERLOMME — Admin v8
   Gestion produits + utilisateurs depuis l'appli
   ===================================================== */

'use strict';

const SUPABASE_URL = 'https://caadurhvfikairqkvzsn.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNhYWR1cmh2ZmlrYWlycWt2enNuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzNTI1MzcsImV4cCI6MjA5NDkyODUzN30.e_72L5_97aEgQ391QGCqrQQ1vuIlfDChfCmpR03JEZ8';   // clé publique (anon) : l'admin passe par sa connexion

/* =====================================================
   HELPERS
   ===================================================== */
const SB = async (path, opts = {}, retry = true) => {
  const { prefer, headers: extraHeaders, ...rest } = opts;
  const token = await jetonValide();
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: prefer || (extraHeaders && extraHeaders.Prefer) || 'return=representation',
    },
    ...rest,
  });
  if (r.status === 401 && retry) {
    // Jeton refusé : une tentative de renouvellement, sinon retour à la connexion
    try { await rafraichirSession(); } catch { throw { message: 'Session expirée' }; }
    return SB(path, opts, false);
  }
  if (r.status === 204 || r.headers.get('content-length') === '0') return {};
  return r.ok ? r.json() : r.json().then(e => Promise.reject(e));
};

const eur  = c => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const $    = id => document.getElementById(id);

let toastTimer;
function toast(msg, dur = 2500) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), dur);
}

/* =====================================================
   DARK MODE
   ===================================================== */
function initTheme() {
  const saved = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeBtn(saved);
}
function toggleTheme() {
  const cur  = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  updateThemeBtn(next);
}
function updateThemeBtn(t) {
  const btn = document.querySelector('.btn-icon');
  if (btn) btn.textContent = t === 'dark' ? '☀️' : '🌙';
}

/* =====================================================
   CONNEXION ADMIN (Supabase Auth : e-mail + mot de passe)
   Le compte doit avoir app_metadata.role = 'admin'.
   ===================================================== */
const AUTH_KEY = 'pv_admin_session';
let adminSession = null;   // { access_token, refresh_token, expires_at, admin }

function lireSessionStockee() {
  try { return JSON.parse(sessionStorage.getItem(AUTH_KEY)); } catch { return null; }
}
function stockerSession(s) {
  adminSession = s;
  try {
    if (s) sessionStorage.setItem(AUTH_KEY, JSON.stringify(s));
    else   sessionStorage.removeItem(AUTH_KEY);
  } catch { /* stockage indisponible : on garde seulement en mémoire */ }
}

async function authRequest(grant, body) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw data;
  return data;
}

function sessionDepuisReponse(d) {
  const role = d.user && d.user.app_metadata && d.user.app_metadata.role;
  return {
    access_token:  d.access_token,
    refresh_token: d.refresh_token,
    expires_at:    Date.now() + (d.expires_in || 3600) * 1000 - 30000,
    admin:         role === 'admin',
  };
}

async function rafraichirSession() {
  try {
    if (!adminSession || !adminSession.refresh_token) throw new Error('pas de session');
    const s = sessionDepuisReponse(await authRequest('refresh_token', { refresh_token: adminSession.refresh_token }));
    if (!s.admin) throw new Error('pas admin');
    stockerSession(s);
  } catch (e) {
    montrerLoginAdmin('Session expirée, reconnectez-vous');
    throw e;
  }
}

async function jetonValide() {
  if (!adminSession) { montrerLoginAdmin(''); throw { message: 'Non connecté' }; }
  if (Date.now() >= adminSession.expires_at) await rafraichirSession();
  return adminSession.access_token;
}

function montrerLoginAdmin(msg) {
  stockerSession(null);
  $('screen-admin').classList.add('hidden');
  $('screen-admin-login').classList.remove('hidden');
  $('admin-login-error').textContent = msg || '';
}

async function ouvrirPanneauAdmin() {
  $('screen-admin-login').classList.add('hidden');
  $('screen-admin').classList.remove('hidden');
  await chargerProduits();
  afficherProduits();
}

async function connexionAdmin() {
  const email = $('admin-email').value.trim();
  const mdp   = $('admin-mdp').value;
  const err   = $('admin-login-error');
  err.textContent = '';
  if (!email || !mdp) { err.textContent = 'E-mail et mot de passe requis'; return; }
  const btn = $('btn-admin-login');
  btn.disabled = true;
  try {
    const s = sessionDepuisReponse(await authRequest('password', { email, password: mdp }));
    if (!s.admin) { err.textContent = "Ce compte n'a pas les droits administrateur"; return; }
    stockerSession(s);
    $('admin-mdp').value = '';
    await ouvrirPanneauAdmin();
  } catch (e) {
    const code = e && (e.error_code || e.code);
    err.textContent = code === 'invalid_credentials' ? 'E-mail ou mot de passe incorrect'
                                                     : 'Connexion impossible, réessayez';
  } finally {
    btn.disabled = false;
  }
}

async function deconnexionAdmin() {
  const token = adminSession && adminSession.access_token;
  montrerLoginAdmin('');
  if (token) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      });
    } catch { /* sans importance */ }
  }
}

/* =====================================================
   TABS
   ===================================================== */
function switchAdminTab(tab) {
  ['produits', 'users', 'params'].forEach(t => {
    $('tab-' + t).classList.toggle('active', t === tab);
    $('tab-btn-' + t).classList.toggle('active', t === tab);
  });
  if (tab === 'produits') { chargerProduits().then(afficherProduits); }
  if (tab === 'users')    { chargerUsers().then(afficherUsers); }
}

/* =====================================================
   PRODUITS
   ===================================================== */
let produits = [];

async function chargerProduits() {
  try {
    produits = await SB('produits?order=ordre.asc,id.asc&select=*');
  } catch (e) {
    console.error(e);
    produits = [];
  }
}

function afficherProduits() {
  const el = $('produits-liste');
  if (!produits.length) {
    el.innerHTML = '<div class="empty-state">Aucun produit. Ajoutez-en un !</div>';
    return;
  }

  // Grouper par catégorie
  const cats = [...new Set(produits.map(p => p.cat))];
  let html = '';

  cats.forEach(cat => {
    const prods = produits.filter(p => p.cat === cat);
    html += `<div style="margin-bottom:4px;font-size:12px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:0.08em;padding:12px 2px 4px">${cat}</div>`;
    prods.forEach(p => {
      html += `
        <div class="admin-item" onclick="ouvrirModalProduit(${p.id})">
          <div class="admin-item-left">
            <span class="admin-emoji">${p.emoji}</span>
            <div class="admin-info">
              <div class="admin-nom">${p.nom} ${!p.actif ? '<span class="badge-off">Inactif</span>' : ''}</div>
              <div class="admin-sub">${p.cat} · ${eur(p.prix)}</div>
            </div>
          </div>
          <div class="admin-arrow">›</div>
        </div>`;
    });
  });

  el.innerHTML = html;
}

/* -- Modal produit -- */
function ouvrirModalProduit(id) {
  const p = id ? produits.find(x => x.id === id) : null;
  $('modal-produit-titre').textContent = p ? 'Modifier le produit' : 'Nouveau produit';
  $('edit-produit-id').value  = p ? p.id : '';
  $('edit-emoji').value       = p ? p.emoji : '🍫';
  $('edit-nom').value         = p ? p.nom   : '';
  $('edit-prix').value        = p ? (p.prix / 100).toFixed(2) : '';
  $('edit-cat').value         = p ? p.cat   : '';
  $('edit-actif').checked     = p ? p.actif : true;
  $('btn-delete-produit').style.display = p ? '' : 'none';
  $('modal-produit').classList.remove('hidden');
}

function fermerModalProduit() {
  $('modal-produit').classList.add('hidden');
}

async function sauvegarderProduit() {
  const id    = $('edit-produit-id').value;
  const emoji = $('edit-emoji').value.trim() || '🍫';
  const nom   = $('edit-nom').value.trim();
  const prix  = Math.round(parseFloat($('edit-prix').value) * 100);
  const cat   = $('edit-cat').value.trim() || 'Snacks';
  const actif = $('edit-actif').checked;

  if (!nom) { toast('⚠️ Nom requis'); return; }
  if (isNaN(prix) || prix <= 0) { toast('⚠️ Prix invalide'); return; }

  const payload = { emoji, nom, prix, cat, actif };

  try {
    if (id) {
      await SB(`produits?id=eq.${id}`, {
        method:  'PATCH',
        prefer:  'return=minimal',
        body: JSON.stringify(payload),
      });
      toast('✅ Produit modifié');
    } else {
      const ordre = produits.length + 1;
      await SB('produits', {
        method: 'POST',
        body: JSON.stringify({ ...payload, ordre }),
      });
      toast('✅ Produit ajouté');
    }
    fermerModalProduit();
    await chargerProduits();
    afficherProduits();
  } catch (e) {
    console.error(e);
    toast('⚠️ Erreur enregistrement');
  }
}

async function supprimerProduit() {
  const id = $('edit-produit-id').value;
  if (!id) return;
  if (!confirm('Supprimer ce produit définitivement ?')) return;
  try {
    await SB(`produits?id=eq.${id}`, {
      method:  'DELETE',
      prefer:  'return=minimal',
    });
    fermerModalProduit();
    await chargerProduits();
    afficherProduits();
    toast('🗑️ Produit supprimé');
  } catch (e) {
    toast('⚠️ Erreur suppression');
  }
}

/* =====================================================
   UTILISATEURS
   ===================================================== */
let users = [];

async function chargerUsers() {
  try {
    users = await SB('users?order=id.asc&select=*');
  } catch (e) {
    users = [];
  }
}

function afficherUsers() {
  const el = $('users-liste');
  if (!users.length) {
    el.innerHTML = '<div class="empty-state">Aucun utilisateur.</div>';
    return;
  }
  el.innerHTML = users.map(u => `
    <div class="admin-item" onclick="ouvrirModalUser(${u.id})">
      <div class="admin-item-left">
        <span class="admin-emoji">${u.emoji}</span>
        <div class="admin-info">
          <div class="admin-nom">
            ${u.nom}
            ${u.role === 'admin' ? '<span class="badge-admin">Admin</span>' : ''}
            ${!u.actif ? '<span class="badge-off">Inactif</span>' : ''}
          </div>
          <div class="admin-sub">PIN : ${'•'.repeat(u.pin.length)}</div>
        </div>
      </div>
      <div class="admin-arrow">›</div>
    </div>`).join('');
}

/* -- Modal user -- */
function ouvrirModalUser(id) {
  const u = id ? users.find(x => x.id === id) : null;
  $('modal-user-titre').textContent = u ? 'Modifier l\'utilisateur' : 'Nouvel utilisateur';
  $('edit-user-id').value    = u ? u.id    : '';
  $('edit-user-emoji').value = u ? u.emoji : '🎒';
  $('edit-user-nom').value   = u ? u.nom   : '';
  $('edit-user-pin').value   = u ? u.pin   : '';
  $('edit-user-role').value  = u ? u.role  : 'eleve';
  $('edit-user-actif').checked = u ? u.actif : true;
  $('btn-delete-user').style.display = u ? '' : 'none';
  $('modal-user').classList.remove('hidden');
}
function fermerModalUser() {
  $('modal-user').classList.add('hidden');
}

async function sauvegarderUser() {
  const id    = $('edit-user-id').value;
  const emoji = $('edit-user-emoji').value.trim() || '🎒';
  const nom   = $('edit-user-nom').value.trim();
  const pin   = $('edit-user-pin').value.trim();
  const role  = $('edit-user-role').value;
  const actif = $('edit-user-actif').checked;

  if (!nom) { toast('⚠️ Prénom requis'); return; }
  if (!/^\d{4}$/.test(pin)) { toast('⚠️ PIN = 4 chiffres exactement'); return; }

  const payload = { emoji, nom, pin, role, actif };

  try {
    if (id) {
      await SB(`users?id=eq.${id}`, {
        method:  'PATCH',
        prefer:  'return=minimal',
        body: JSON.stringify(payload),
      });
      toast('✅ Utilisateur modifié');
    } else {
      await SB('users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast('✅ Utilisateur ajouté');
    }
    fermerModalUser();
    await chargerUsers();
    afficherUsers();
  } catch (e) {
    console.error(e);
    toast('⚠️ Erreur enregistrement');
  }
}

async function supprimerUser() {
  const id = $('edit-user-id').value;
  if (!id) return;
  if (!confirm('Supprimer cet utilisateur ?')) return;
  try {
    await SB(`users?id=eq.${id}`, {
      method:  'DELETE',
      prefer:  'return=minimal',
    });
    fermerModalUser();
    await chargerUsers();
    afficherUsers();
    toast('🗑️ Utilisateur supprimé');
  } catch (e) {
    toast('⚠️ Erreur suppression');
  }
}

/* =====================================================
   EXPORT TOUTES VENTES
   ===================================================== */
async function exporterToutesVentes() {
  try {
    const ventes = await SB('ventes?order=created_at.asc&select=created_at,produit,prix,heure,session_id,user_nom');
    if (!ventes.length) { toast('Aucune vente en base'); return; }
    const bom    = '﻿';
    const header = 'Date,Heure,Produit,Prix (€),Session,Utilisateur\n';
    const lignes = ventes.map(v =>
      `${(v.created_at||'').slice(0,10)},${v.heure||''},"${v.produit}",${(v.prix/100).toFixed(2)},${v.session_id||''},${v.user_nom||''}`
    ).join('\n');
    const blob = new Blob([bom + header + lignes], { type: 'text/csv;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `cafet_export_complet_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('📥 Export téléchargé');
  } catch (e) {
    toast('⚠️ Erreur export');
  }
}

/* =====================================================
   PURGE BASE
   ===================================================== */
async function purgerBase() {
  const conf = prompt('Tapez PURGER pour confirmer la suppression de toutes les ventes et sessions :');
  if (conf !== 'PURGER') { toast('Annulé'); return; }
  try {
    await SB('ventes?id=gt.0',   { method: 'DELETE', prefer: 'return=minimal' });
    await SB('sessions?id=gt.0', { method: 'DELETE', prefer: 'return=minimal' });
    toast('✅ Base purgée');
  } catch (e) {
    console.error(e);
    toast('⚠️ Erreur purge');
  }
}

/* =====================================================
   DÉMARRAGE
   ===================================================== */
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  $('admin-email').addEventListener('keydown', e => { if (e.key === 'Enter') $('admin-mdp').focus(); });
  $('admin-mdp').addEventListener('keydown',   e => { if (e.key === 'Enter') connexionAdmin(); });
  // Session encore valable dans cet onglet ? On évite de retaper le mot de passe.
  const s = lireSessionStockee();
  if (s && s.admin) {
    adminSession = s;
    try { await jetonValide(); await ouvrirPanneauAdmin(); } catch { /* retour à l'écran de connexion */ }
  }
});
