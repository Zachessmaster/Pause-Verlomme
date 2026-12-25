/* =====================================================
   Caisse — connexion par code PIN
   =====================================================
   Je ne reçois JAMAIS les PIN dans le navigateur : la liste des personnes
   vient de la fonction `lister_utilisateurs` (nom, emoji, rôle), et le code
   tapé est vérifié CÔTÉ SERVEUR par `verifier_pin`.
   ===================================================== */

import { sb } from '../api.js';
import { $, afficher, masquer, esc } from '../utils.js';
import { etat, reinitialiserSession } from './etat.js';

let utilisateurChoisi = null;   // la personne dont je saisis le code
let codeSaisi = '';             // les chiffres tapés (jamais affichés, seulement comptés)
let verificationEnCours = false;
let apresConnexion = () => {};  // ce que je lance quand le PIN est bon (démarrer la caisse)

/* ---------- Liste des personnes ---------- */

export async function initLogin(rappelConnexion) {
  apresConnexion = rappelConnexion;
  brancherClavierPhysique();
  await chargerUtilisateurs();
}

/* Je réessaie à la demande si Supabase ne répond pas : mieux vaut un message
   clair qu'une caisse qui laisse vendre sans rien enregistrer. */
export async function chargerUtilisateurs() {
  const liste = $('user-list');
  liste.innerHTML = '<div class="login-loading">Chargement…</div>';
  try {
    etat.utilisateurs = await sb.rpc('lister_utilisateurs');
  } catch (e) {
    console.error('Chargement des utilisateurs impossible :', e);
    liste.innerHTML = `
      <div class="login-loading">Connexion impossible.<br>Vérifiez le réseau puis réessayez.</div>
      <button class="btn-secondary" data-action="relancer-chargement">Réessayer</button>`;
    return;
  }
  if (!etat.utilisateurs.length) {
    liste.innerHTML = '<div class="login-loading">Aucun utilisateur actif.<br>Ajoutez-en un dans le panneau admin.</div>';
    return;
  }
  liste.innerHTML = '';
  etat.utilisateurs.forEach(u => {
    const bouton = document.createElement('button');
    bouton.className = 'user-btn';
    bouton.innerHTML = `
      <div class="user-avatar">${esc(u.emoji)}</div>
      <div class="user-info">
        <div class="user-name">${esc(u.nom)}</div>
        <div class="user-role">${u.role === 'admin' ? 'Gestionnaire' : 'Élève'}</div>
      </div>
      <div class="user-arrow">›</div>`;
    bouton.addEventListener('click', () => choisirUtilisateur(u));
    liste.appendChild(bouton);
  });
}

function choisirUtilisateur(utilisateur) {
  utilisateurChoisi = utilisateur;
  codeSaisi = '';
  $('pin-nom').textContent = utilisateur.nom;
  $('pin-error').textContent = '';
  masquer('user-list');
  afficher('pin-section');
  majPastilles();
}

export function annulerLogin() {
  utilisateurChoisi = null;
  codeSaisi = '';
  majPastilles();
  masquer('pin-section');
  afficher('user-list');
}

/* ---------- Saisie du code ---------- */

export function saisirChiffre(chiffre) {
  if (verificationEnCours || codeSaisi.length >= 4) return;
  codeSaisi += String(chiffre);
  majPastilles();
  if (codeSaisi.length === 4) setTimeout(verifierCode, 120);   // petit délai pour voir la 4e pastille
}

export function effacerChiffre() {
  if (verificationEnCours) return;
  codeSaisi = codeSaisi.slice(0, -1);
  majPastilles();
  $('pin-error').textContent = '';
}

/* Les 4 ronds : pleins pour chaque chiffre déjà tapé. */
function majPastilles() {
  $('pin-dots').querySelectorAll('span').forEach((rond, i) => {
    rond.classList.toggle('filled', i < codeSaisi.length);
    rond.classList.remove('shake');
  });
}

/* Clavier physique (utile sur ordinateur). */
function brancherClavierPhysique() {
  document.addEventListener('keydown', e => {
    if ($('pin-section').classList.contains('hidden')) return;
    if (e.key >= '0' && e.key <= '9') saisirChiffre(e.key);
    if (e.key === 'Backspace') effacerChiffre();
    if (e.key === 'Escape') annulerLogin();
  });
}

/* ---------- Vérification ---------- */

async function verifierCode() {
  if (!utilisateurChoisi || verificationEnCours) return;
  verificationEnCours = true;
  const code = codeSaisi;
  let profil = null;
  try {
    const lignes = await sb.rpc('verifier_pin', { p_id: utilisateurChoisi.id, p_pin: code });
    if (Array.isArray(lignes) && lignes.length) profil = lignes[0];
  } catch (e) {
    console.error('Vérification du PIN impossible :', e);
    $('pin-error').textContent = 'Connexion impossible, réessayez';
    finirVerification();
    return;
  }

  if (profil) {
    etat.utilisateur = { nom: profil.nom, emoji: profil.emoji, role: profil.role };
    // Je prépare TOUT (produits, stock, session) avant d'ouvrir l'écran de caisse :
    // pas d'écran à moitié vide, et personne ne peut valider une caisse de départ
    // avant que j'aie vérifié qu'une session n'existe pas déjà.
    $('pin-error').textContent = 'Chargement…';
    await apresConnexion();
    finirVerification();
    afficherCaisse();
  } else {
    await signalerMauvaisCode();
    finirVerification();
  }
}

/* Je vide le code dans tous les cas : on peut retaper tout de suite. */
function finirVerification() {
  codeSaisi = '';
  verificationEnCours = false;
  majPastilles();
}

/* Mauvais code : les ronds tremblent. Si le serveur a bloqué temporairement
   cette personne (trop d'essais), je dis combien de temps attendre. */
async function signalerMauvaisCode() {
  const ronds = $('pin-dots').querySelectorAll('span');
  ronds.forEach(r => { r.classList.remove('filled'); r.classList.add('shake'); });
  setTimeout(() => ronds.forEach(r => r.classList.remove('shake')), 600);

  let secondes = 0;
  try {
    secondes = Number(await sb.rpc('pin_bloque_secondes', { p_id: utilisateurChoisi.id })) || 0;
  } catch { /* la fonction n'existe pas encore : message normal */ }
  $('pin-error').textContent = secondes > 0
    ? `Trop d'essais, réessayez dans ${secondes} s`
    : 'Code incorrect, réessayez';
}

function afficherCaisse() {
  masquer('screen-login');
  afficher('screen-caisse');
  $('header-user').textContent = `${etat.utilisateur.emoji} ${etat.utilisateur.nom}`;
  // Le bouton ⚙️ Admin n'apparaît que pour les gestionnaires
  $('btn-admin').classList.toggle('hidden', etat.utilisateur.role !== 'admin');
}

/* ---------- Déconnexion ---------- */

export function deconnecter() {
  if (!confirm('Se déconnecter ?')) return;
  etat.utilisateur = null;
  reinitialiserSession();
  // Je vide aussi les champs pour que la personne suivante ne voie pas les montants de la précédente
  $('input-debut').value = '';
  $('input-fin').value = '';
  masquer('screen-caisse');
  afficher('screen-login');
  annulerLogin();
}
