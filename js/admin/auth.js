/* =====================================================
   Admin — connexion (Supabase Auth : e-mail + mot de passe)
   =====================================================
   Seuls les comptes marqués `app_metadata.role = 'admin'` peuvent entrer.
   Ce rôle ne peut pas être modifié par l'utilisateur lui-même : personne ne
   peut donc s'auto-promouvoir. Les règles RLS de Supabase refont la même
   vérification côté serveur, donc contourner cet écran ne donnerait rien.
   ===================================================== */

import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { creerClient } from '../api.js';
import { $, afficher, masquer } from '../utils.js';

const CLE_SESSION = 'pv_admin_session';   // sessionStorage : la connexion vit le temps de l'onglet

let session = null;            // { access_token, refresh_token, expires_at, admin }
let apresConnexion = () => {}; // ce que je lance quand la connexion réussit (ouvrir le panneau)

/* ---------- Conserver la session ---------- */

function lireSessionStockee() {
  try { return JSON.parse(sessionStorage.getItem(CLE_SESSION)); } catch { return null; }
}

function memoriserSession(s) {
  session = s;
  try {
    if (s) sessionStorage.setItem(CLE_SESSION, JSON.stringify(s));
    else sessionStorage.removeItem(CLE_SESSION);
  } catch { /* stockage indisponible : je garde seulement en mémoire */ }
}

/* ---------- Dialogue avec Supabase Auth ---------- */

async function requeteAuth(type, corps) {
  const reponse = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${type}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  });
  const donnees = await reponse.json().catch(() => ({}));
  if (!reponse.ok) throw donnees;
  return donnees;
}

/* Je transforme la réponse de Supabase en session. J'enlève 30 s à la durée
   de validité pour renouveler le jeton un peu AVANT qu'il expire. */
function sessionDepuisReponse(d) {
  const role = d.user && d.user.app_metadata && d.user.app_metadata.role;
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Date.now() + (d.expires_in || 3600) * 1000 - 30000,
    admin: role === 'admin',
  };
}

async function rafraichirSession() {
  try {
    if (!session || !session.refresh_token) throw new Error('pas de session');
    const nouvelle = sessionDepuisReponse(await requeteAuth('refresh_token', { refresh_token: session.refresh_token }));
    if (!nouvelle.admin) throw new Error('pas admin');
    memoriserSession(nouvelle);
  } catch (e) {
    montrerConnexion('Session expirée, reconnectez-vous');
    throw e;
  }
}

async function jetonValide() {
  if (!session) { montrerConnexion(''); throw new Error('Non connecté'); }
  if (Date.now() >= session.expires_at) await rafraichirSession();
  return session.access_token;
}

/* Le client Supabase de l'admin : il joint le jeton à chaque appel et le
   renouvelle tout seul si Supabase répond 401. */
export const client = creerClient({ jeton: jetonValide, renouveler: rafraichirSession });

/* ---------- Écrans ---------- */

function montrerConnexion(message) {
  memoriserSession(null);
  masquer('screen-admin');
  afficher('screen-admin-login');
  $('admin-login-error').textContent = message || '';
}

export async function connecter() {
  const email = $('admin-email').value.trim();
  const motDePasse = $('admin-mdp').value;
  const erreur = $('admin-login-error');
  erreur.textContent = '';
  if (!email || !motDePasse) { erreur.textContent = 'E-mail et mot de passe requis'; return; }

  const bouton = $('btn-admin-login');
  bouton.disabled = true;
  try {
    const nouvelle = sessionDepuisReponse(await requeteAuth('password', { email, password: motDePasse }));
    if (!nouvelle.admin) { erreur.textContent = "Ce compte n'a pas les droits administrateur"; return; }
    memoriserSession(nouvelle);
    $('admin-mdp').value = '';
    await apresConnexion();
  } catch (e) {
    const code = e && (e.error_code || e.code);
    erreur.textContent = code === 'invalid_credentials' ? 'E-mail ou mot de passe incorrect' : 'Connexion impossible, réessayez';
  } finally {
    bouton.disabled = false;
  }
}

export async function deconnecter() {
  const jeton = session && session.access_token;
  montrerConnexion('');
  if (jeton) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${jeton}` },
      });
    } catch { /* sans importance : la session locale est déjà effacée */ }
  }
}

/* Au chargement de la page : si la connexion de cet onglet est encore valable,
   j'évite de retaper le mot de passe. Renvoie true si je suis déjà connecté. */
export async function reprendreSession() {
  const stockee = lireSessionStockee();
  if (!stockee || !stockee.admin) return false;
  session = stockee;
  try { await jetonValide(); return true; } catch { return false; }
}

export function initAuth(rappelConnexion) {
  apresConnexion = rappelConnexion;
  $('admin-email').addEventListener('keydown', e => { if (e.key === 'Enter') $('admin-mdp').focus(); });
}
