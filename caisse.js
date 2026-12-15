/* =====================================================
   CAFET ROGER VERLOMME — Caisse v7
   PIN Login · Dark Mode · Supabase backend
   ===================================================== */

'use strict';

/* ---------- SUPABASE CONFIG ---------- */
const SUPABASE_URL = 'https://caadurhvfikairqkvzsn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WitQGM86QgMCiFRzoPLx4w_oRRUFE1S';   // clé publique (publishable)
// Ancienne clé (JWT « eyJ… ») : envoyée aussi en Authorization. Nouvelle clé « sb_publishable_… » : uniquement dans apikey.
const AUTH_ANON = SUPABASE_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_KEY}` } : {};

/* ---------- DONNÉES DYNAMIQUES (chargées depuis Supabase) ----------
   Modifiables sans toucher au code, via le panneau admin (/admin.html)
   -------------------------------------------------------------------- */
let UTILISATEURS = [];  // chargés depuis la table 'users'
let PRODUITS     = [];  // chargés depuis la table 'produits'

/* Fallback si Supabase indisponible */
const UTILISATEURS_FALLBACK = [
  { nom: 'Zach',    pin: '1234', role: 'admin', emoji: '👨‍💼', local: true },
];
const PRODUITS_FALLBACK = [
  { nom: 'Eau',    emoji: '💧', prix:  50, cat: 'Boissons' },
  { nom: 'Coca',   emoji: '🥤', prix: 150, cat: 'Boissons' },
  { nom: 'Chips',  emoji: '🍟', prix:  50, cat: 'Snacks'   },
];

/* =====================================================
   HELPER SUPABASE
   ===================================================== */
const SB = (path, opts = {}) => {
  const { prefer, headers: extraHeaders, ...rest } = opts;
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_KEY,
      ...AUTH_ANON,
      'Content-Type': 'application/json',
      Prefer: prefer || 'return=representation',
    },
    ...rest,
  }).then(r => {
    if (r.status === 204 || r.headers.get('content-length') === '0') return {};
    return r.ok ? r.json() : r.json().then(e => Promise.reject(e));
  });
};

/* =====================================================
   UTILS
   ===================================================== */
const eur  = c => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const $    = id => document.getElementById(id);
const show = id => $(id).classList.remove('hidden');
const hide = id => $(id).classList.add('hidden');

function dateJour() {
  return new Date().toISOString().slice(0, 10);
}
function semaine() {
  const d = new Date();
  const thu = new Date(d);
  thu.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const y = thu.getFullYear();
  const w = Math.ceil(((thu - new Date(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
function lundi() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function periode() {
  return new Date().getHours() < 12 ? 'matin' : 'aprem';
}

let toastTimer;
function toast(msg, dur = 2000) {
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
  const cur = document.documentElement.getAttribute('data-theme');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  updateThemeBtn(next);
}
function updateThemeBtn(theme) {
  const btn = document.querySelector('.btn-icon');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}

/* =====================================================
   AUTHENTIFICATION PIN
   ===================================================== */
let pinBuffer   = '';
let userEnCours = null;   // { nom, role, emoji }
let userActif   = null;   // utilisateur connecté

function initLogin() {
  const list = $('user-list');
  list.innerHTML = '';
  UTILISATEURS.forEach(u => {
    const btn = document.createElement('button');
    btn.className = 'user-btn';
    btn.innerHTML = `
      <div class="user-avatar">${u.emoji}</div>
      <div class="user-info">
        <div class="user-name">${u.nom}</div>
        <div class="user-role">${u.role === 'admin' ? 'Gestionnaire' : 'Élève'}</div>
      </div>
      <div class="user-arrow">›</div>`;
    btn.onclick = () => choisirUtilisateur(u);
    list.appendChild(btn);
  });
}

function choisirUtilisateur(u) {
  userEnCours = u;
  pinBuffer   = '';
  $('pin-nom').textContent = u.nom;
  $('pin-error').textContent = '';
  $('user-list').style.display = 'none';
  $('pin-section').style.display = 'flex';
  majDots();
}

function annulerLogin() {
  userEnCours = null;
  pinBuffer   = '';
  majDots();
  $('pin-section').style.display = 'none';
  $('user-list').style.display   = 'flex';
}

function pinKey(chiffre) {
  if (pinBuffer.length >= 4) return;
  pinBuffer += String(chiffre);
  majDots();
  if (pinBuffer.length === 4) {
    setTimeout(validerPin, 120);
  }
}

function pinRetour() {
  pinBuffer = pinBuffer.slice(0, -1);
  majDots();
  $('pin-error').textContent = '';
}

function majDots() {
  const dots = $('pin-dots').querySelectorAll('span');
  dots.forEach((s, i) => {
    s.classList.toggle('filled', i < pinBuffer.length);
    s.classList.remove('shake');
  });
}

async function validerPin() {
  if (!userEnCours) return;
  const pin = pinBuffer;
  let profil = null;
  try {
    if (userEnCours.local) {
      // Mode secours (Supabase injoignable au chargement)
      if (pin === userEnCours.pin) profil = userEnCours;
    } else {
      const rows = await SB('rpc/verifier_pin', {
        method: 'POST',
        body: JSON.stringify({ p_id: userEnCours.id, p_pin: pin }),
      });
      if (Array.isArray(rows) && rows.length) profil = rows[0];
    }
  } catch (e) {
    console.error('Erreur vérification PIN :', e);
    $('pin-error').textContent = 'Connexion impossible, réessayez';
    pinBuffer = '';   // on peut retaper tout de suite
    majDots();
    return;
  }

  if (profil) {
    // Bon PIN → connexion
    userActif   = { nom: profil.nom, emoji: profil.emoji, role: profil.role };
    pinBuffer   = '';
    hide('screen-login');
    show('screen-caisse');
    $('header-user').textContent = userActif.emoji + ' ' + userActif.nom;
    // Bouton admin visible uniquement pour les admins
    const btnAdmin = $('btn-admin');
    if (btnAdmin) btnAdmin.style.display = userActif.role === 'admin' ? '' : 'none';
    await initCaisse();
  } else {
    // Mauvais PIN → animation d'erreur
    const dots = $('pin-dots').querySelectorAll('span');
    dots.forEach(s => { s.classList.remove('filled'); s.classList.add('shake'); });
    $('pin-error').textContent = 'Code incorrect, réessayez';
    pinBuffer = '';   // on peut retaper tout de suite (les chiffres ne sont plus ignorés)
    setTimeout(() => dots.forEach(s => s.classList.remove('shake')), 600);
  }
}

function logout() {
  if (!confirm('Se déconnecter ?')) return;
  userActif = null;
  sessionId = null;
  departEnregistre = null;
  historique = [];
  hide('screen-caisse');
  show('screen-login');
  annulerLogin();
}

/* =====================================================
   ÉTAT DE LA CAISSE
   ===================================================== */
let sessionId  = null;
let departEnregistre = null;   // caisse de départ enregistrée en base (centimes), null = pas de session
let totalCents = 0;
let historique = [];   // ventes en mémoire (pour annulation)
let stockReste = {};   // { nom: qte_restante }

/* =====================================================
   CAISSE — INIT
   ===================================================== */
async function initCaisse() {
  afficherBadge();
  demarrerHorloge();
  chargerProduits();
  await chargerStock();
  await chargerOuCreerSession();
  chargerJournal();
  calculerEcart();
  brancherChampsCaisse();
}

let champsCaisseBranches = false;
function brancherChampsCaisse() {
  if (champsCaisseBranches) return;   // évite les doublons après déconnexion/reconnexion
  champsCaisseBranches = true;
  document.getElementById('input-fin').addEventListener('input', calculerEcart);
  const inputDebut = document.getElementById('input-debut');
  inputDebut.addEventListener('input', () => { calculerEcart(); majBoutonDepart(); });
  // Entrée = même action que le bouton « Valider » / « Mettre à jour »
  inputDebut.addEventListener('keydown', e => {
    if (e.key === 'Enter' && inputDebut.value !== '') {
      e.preventDefault();
      if (!$('btn-depart').disabled) validerCaisseDepart();
    }
  });
}

/* ---------- Horloge + badge ---------- */
function afficherBadge() {
  const p = periode();
  const badge = $('session-badge');
  badge.textContent = p === 'matin' ? '🌅 Matin' : '🌆 Après-midi';
  badge.className = 'header-badge ' + (p === 'matin' ? 'badge-matin' : 'badge-aprem');
}
function demarrerHorloge() {
  // Pas d'horloge visible pour simplifier le header
}

/* =====================================================
   STOCK — chargement
   ===================================================== */
async function chargerStock() {
  try {
    const sem = semaine();
    const rows = await SB(`stock?semaine=eq.${encodeURIComponent(sem)}&select=produit,depart,qte_achat`);
    const ventesAuj = await SB(`ventes?select=produit&created_at=gte.${lundi()}T00:00:00`);

    const venduMap = {};
    ventesAuj.forEach(v => { venduMap[v.produit] = (venduMap[v.produit] || 0) + 1; });

    stockReste = {};
    rows.forEach(r => {
      const total = (r.depart || 0) + (r.qte_achat || 0);
      const vendu = venduMap[r.produit] || 0;
      stockReste[r.produit] = Math.max(0, total - vendu);
    });
  } catch (e) {
    console.warn('Stock non chargé :', e);
    stockReste = {};
  }
}

/* =====================================================
   PRODUITS — grille
   ===================================================== */
function chargerProduits() {
  const grid = $('buttons');
  grid.innerHTML = '';
  PRODUITS.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'prod-btn';
    btn.id = 'btn-' + p.nom;
    const qte = stockReste[p.nom];
    const aStock = qte !== undefined;
    const épuisé = aStock && qte <= 0;
    if (épuisé) btn.classList.add('out-of-stock');

    let stockBadge = '';
    if (aStock) {
      const cls = qte <= 0 ? 'out' : qte <= 2 ? 'low' : '';
      stockBadge = `<span class="prod-stock ${cls}">${qte <= 0 ? '✕' : qte}</span>`;
    }
    btn.innerHTML = `
      ${stockBadge}
      <span class="prod-emoji">${p.emoji}</span>
      <span class="prod-nom">${p.nom}</span>
      <span class="prod-prix">${eur(p.prix)}</span>`;
    btn.onclick = () => ajouter(p);
    grid.appendChild(btn);
  });
}

function majBoutonStock(nom) {
  const btn = $('btn-' + nom);
  if (!btn) return;
  const qte = stockReste[nom];
  const aStock = qte !== undefined;
  btn.classList.toggle('out-of-stock', aStock && qte <= 0);
  const badge = btn.querySelector('.prod-stock');
  if (badge) {
    const cls = qte <= 0 ? 'out' : qte <= 2 ? 'low' : '';
    badge.className = 'prod-stock ' + cls;
    badge.textContent = qte <= 0 ? '✕' : qte;
  }
}

/* =====================================================
   SESSION Supabase
   ===================================================== */
async function chargerOuCreerSession() {
  const dat = dateJour();
  const per = periode();
  try {
    const rows = await SB(`sessions?date=eq.${dat}&periode=eq.${per}&cloturee=eq.false&order=created_at.desc&limit=1`);
    if (rows && rows.length > 0) {
      const s = rows[0];
      sessionId  = s.id;
      totalCents = s.total_ventes || 0;
      try {
        const v = await SB(`ventes?session_id=eq.${s.id}&order=created_at.asc&select=id,produit,emoji,prix,heure`);
        historique = v.map(x => ({ id: x.id, nom: x.produit, emoji: x.emoji, prix: x.prix, heure: x.heure }));
        totalCents = historique.reduce((t, x) => t + x.prix, 0);
      } catch (e) { /* on garde le total enregistré */ }
      const initVal = s.caisse_initiale || 0;
      departEnregistre = initVal;
      $('input-debut').value = initVal ? (initVal / 100).toFixed(2) : '';
      $('input-fin').value   = s.caisse_reelle ? (s.caisse_reelle / 100).toFixed(2) : '';
      majAffichage();
    } else {
      // Pas de session → attendre que l'utilisateur entre la caisse de départ
      sessionId = null;
      departEnregistre = null;
    }
  } catch (e) {
    console.error('Erreur chargement session :', e);
    toast('⚠️ Connexion perdue');
  }
  majBoutonDepart();
}

let creationEnCours = false;
async function creerSession(initCentimes) {
  if (creationEnCours || sessionId) return;   // évite les sessions en double
  creationEnCours = true;
  const dat = dateJour();
  const per = periode();
  try {
    const rows = await SB('sessions', {
      method: 'POST',
      body: JSON.stringify({
        date: dat,
        periode: per,
        caisse_initiale: initCentimes,
        caisse_reelle:   0,
        total_ventes:    0,
      }),
    });
    if (rows && rows[0]) {
      sessionId  = rows[0].id;
      totalCents = 0;
      departEnregistre = initCentimes;
      majAffichage();
      toast('✅ Session démarrée !');
    }
  } catch (e) {
    console.error('Erreur création session :', e);
    toast('⚠️ Erreur création session');
  } finally {
    creationEnCours = false;
    majBoutonDepart();
  }
}

let majSessionTimer;
function majSessionDiffere() {
  clearTimeout(majSessionTimer);
  majSessionTimer = setTimeout(majSession, 600);
}
let majEnCours = false, majRelance = false;
async function majSession() {
  if (!sessionId) return;
  // Une seule requête à la fois : sinon des mises à jour rapides peuvent arriver
  // dans le désordre et enregistrer un ancien total.
  if (majEnCours) { majRelance = true; return; }
  majEnCours = true;
  try {
    do {
      majRelance = false;
      if (!sessionId) break;
      const debutVal = parseFloat($('input-debut').value) || 0;
      const finVal   = parseFloat($('input-fin').value)   || 0;
      try {
        await SB(`sessions?id=eq.${sessionId}`, {
          method:  'PATCH',
          prefer:  'return=minimal',
          body: JSON.stringify({
            total_ventes:    totalCents,
            caisse_initiale: departEnregistre !== null ? departEnregistre : Math.round(debutVal * 100),
            caisse_reelle:   Math.round(finVal * 100),
          }),
        });
      } catch (e) {
        console.warn('Erreur maj session :', e);
      }
    } while (majRelance);
  } finally {
    majEnCours = false;
  }
}

/* =====================================================
   CAISSE DE DÉPART
   ===================================================== */
function majBoutonDepart() {
  const b = $('btn-depart');
  if (!b) return;
  const vide   = $('input-debut').value === '';
  const saisie = Math.round((parseFloat($('input-debut').value) || 0) * 100);
  b.classList.remove('ok');
  if (!sessionId) {
    b.textContent = 'Valider';
    b.disabled    = vide || creationEnCours;
  } else if (saisie !== departEnregistre) {
    b.textContent = 'Mettre à jour';
    b.disabled    = vide;
  } else {
    b.textContent = '✓ Enregistrée';
    b.disabled    = true;
    b.classList.add('ok');
  }
}

// Vide seulement les deux champs de caisse. Les ventes ne sont jamais touchées.
function viderChampsCaisse() {
  $('input-debut').value = '';
  $('input-fin').value   = '';
  $('ecart-box').style.display = 'none';
  majBoutonDepart();
  if (sessionId) {
    majSessionDiffere();   // la caisse fin enregistrée repasse à 0 ; la caisse de départ de la session reste
    toast('Champs vidés (départ enregistré : ' + (departEnregistre / 100).toFixed(2).replace('.', ',') + ' €)');
  } else {
    toast('Champs vidés');
  }
}

async function validerCaisseDepart() {
  const val = parseFloat($('input-debut').value);
  if (isNaN(val) || val < 0) { toast('⚠️ Montant invalide'); return; }
  const centimes = Math.round(val * 100);
  if (!sessionId) {            // démarrage de la session
    await creerSession(centimes);
    return;
  }
  // Session déjà ouverte : on met à jour le montant de départ
  departEnregistre = centimes;
  await majSession();
  majBoutonDepart();
  toast('✅ Caisse de départ mise à jour');
}

/* =====================================================
   VENTE
   ===================================================== */
async function ajouter(p) {
  if (!sessionId) {
    toast('⚠️ Entrez d\'abord la caisse de départ !');
    $('input-debut').focus();
    return;
  }
  // Ripple visuel
  const btn = $('btn-' + p.nom);
  if (btn) {
    const r = document.createElement('div');
    r.className = 'prod-ripple';
    btn.appendChild(r);
    setTimeout(() => r.remove(), 350);
  }

  // Mise à jour locale immédiate (UX fluide)
  totalCents += p.prix;
  if (stockReste[p.nom] !== undefined) {
    stockReste[p.nom] = Math.max(0, stockReste[p.nom] - 1);
    majBoutonStock(p.nom);
  }
  const heure = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const entree = { nom: p.nom, emoji: p.emoji, prix: p.prix, heure };
  historique.push(entree);

  majAffichage();
  ajouterJournalItem(entree, true);

  // Envoi Supabase
  try {
    const rows = await SB('ventes', {
      method: 'POST',
      body: JSON.stringify({
        session_id: sessionId,
        produit:    p.nom,
        emoji:      p.emoji,
        prix:       p.prix,
        heure,
        user_nom:   userActif ? userActif.nom : 'inconnu',
      }),
    });
    if (rows && rows[0]) entree.id = rows[0].id;
    await majSession();
  } catch (e) {
    console.error('Erreur vente :', e);
    toast('⚠️ Erreur réseau');
  }
}

/* =====================================================
   ANNULATION
   ===================================================== */
async function annuler() {
  if (!historique.length) return;
  const dernier = historique.pop();
  totalCents -= dernier.prix;
  if (stockReste[dernier.nom] !== undefined) {
    stockReste[dernier.nom]++;
    majBoutonStock(dernier.nom);
  }
  majAffichage();
  chargerJournal();

  if (dernier.id) {
    try {
      await SB(`ventes?id=eq.${dernier.id}`, {
        method:  'DELETE',
        prefer:  'return=minimal',
  
      });
      await majSession();
      toast('↩ Vente annulée');
    } catch (e) {
      console.error('Erreur annulation :', e);
      toast('⚠️ Erreur annulation');
    }
  } else {
    toast('↩ Annulé (local)');
  }
}

/* =====================================================
   CLÔTURE
   ===================================================== */
async function cloturerSession() {
  if (!sessionId) { toast('Aucune session active'); return; }

  // Charger le résumé des ventes
  let ventes = [];
  try {
    ventes = await SB(`ventes?session_id=eq.${sessionId}&select=produit,emoji,prix`);
  } catch (e) { ventes = [...historique]; }

  const nbVentes = ventes.length;
  const totalEur = eur(totalCents);

  // Résumé par produit
  const compteMap = {};
  ventes.forEach(v => {
    if (!compteMap[v.produit]) compteMap[v.produit] = { emoji: v.emoji, nb: 0, total: 0 };
    compteMap[v.produit].nb++;
    compteMap[v.produit].total += v.prix;
  });

  const initVal = parseFloat($('input-debut').value) || 0;
  const finVal  = parseFloat($('input-fin').value)   || 0;
  const ecartC  = Math.round((finVal - initVal) * 100) - totalCents;

  let lignes = `
    <div class="modal-row"><span class="label">🧾 Ventes</span><span class="value">${nbVentes}</span></div>
    <div class="modal-row"><span class="label">💰 Total</span><span class="value">${totalEur}</span></div>
    <div class="modal-row"><span class="label">🏦 Caisse départ</span><span class="value">${eur(Math.round(initVal * 100))}</span></div>
    <div class="modal-row"><span class="label">📊 Écart</span><span class="value" style="color:${ecartC === 0 ? 'var(--green)' : 'var(--red)'}">${ecartC >= 0 ? '+' : ''}${eur(ecartC)}</span></div>
    <div class="modal-row" style="margin-top:8px"><span class="label" style="font-weight:600">Détail produits</span></div>`;

  Object.entries(compteMap).forEach(([nom, d]) => {
    lignes += `<div class="modal-row"><span class="label">${d.emoji} ${nom} ×${d.nb}</span><span class="value">${eur(d.total)}</span></div>`;
  });

  $('modal-body').innerHTML = lignes;
  $('modal-cloture').classList.remove('hidden');
}

function fermerModal() {
  $('modal-cloture').classList.add('hidden');
}

async function confirmerReset() {
  fermerModal();
  if (!sessionId) return;
  clearTimeout(majSessionTimer);
  const debutVal = parseFloat($('input-debut').value) || 0;
  const finVal   = parseFloat($('input-fin').value)   || 0;
  try {
    // La session est marquée clôturée ; les ventes restent (bilan, stock, export)
    await SB(`sessions?id=eq.${sessionId}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: JSON.stringify({
        cloturee:        true,
        total_ventes:    totalCents,
        caisse_initiale: Math.round(debutVal * 100),
        caisse_reelle:   Math.round(finVal * 100),
      }),
    });
    // Remise à zéro de l'écran pour la session suivante
    sessionId  = null;
    departEnregistre = null;
    totalCents = 0;
    historique = [];
    $('input-debut').value = '';
    $('input-fin').value   = '';
    $('ecart-box').style.display = 'none';
    majAffichage();
    majBoutonDepart();
    chargerJournal();
    await chargerStock();
    chargerProduits();
    toast('✅ Session clôturée');
  } catch (e) {
    console.error('Erreur clôture :', e);
    toast('⚠️ Erreur clôture');
  }
}

/* =====================================================
   AFFICHAGE
   ===================================================== */
function majAffichage() {
  $('total-display').textContent  = eur(totalCents);
  $('nb-ventes').textContent      = historique.length;
  $('btn-undo').disabled          = historique.length === 0;

  // Progress bar (objectif 50 €)
  const pct = Math.min(100, (totalCents / 5000) * 100);
  $('prog-bar').style.width   = pct + '%';
  $('prog-label').textContent = `${eur(totalCents)} / 50,00 €`;

  majStats();
}

function majStats() {
  const compteMap = {};
  historique.forEach(v => {
    compteMap[v.nom] = (compteMap[v.nom] || 0) + 1;
  });
  const total = historique.length;
  if (total === 0) {
    $('stats-section').style.display = 'none';
    return;
  }
  $('stats-section').style.display = '';
  const sorted = Object.entries(compteMap).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('stats').innerHTML = sorted.map(([nom, nb]) => `
    <div class="stat-item">
      <span class="stat-label">${nom}</span>
      <div class="stat-bar-wrap"><div class="stat-bar" style="width:${(nb / total * 100).toFixed(0)}%"></div></div>
      <span class="stat-val">${nb}</span>
    </div>`).join('');
}

/* =====================================================
   JOURNAL
   ===================================================== */
async function chargerJournal() {
  const list = $('journal-list');
  if (!sessionId) {
    list.innerHTML = '<div class="empty-state">Aucune vente pour l\'instant</div>';
    return;
  }
  try {
    const ventes = await SB(`ventes?session_id=eq.${sessionId}&order=created_at.desc&limit=15&select=produit,emoji,prix,heure`);
    if (!ventes.length) {
      list.innerHTML = '<div class="empty-state">Aucune vente pour l\'instant</div>';
      return;
    }
    list.innerHTML = ventes.map(v => journalHTML(v)).join('');
  } catch (e) {
    // Fallback local
    list.innerHTML = [...historique].reverse().slice(0, 15).map(v => journalHTML(v)).join('');
  }
}

function journalHTML(v) {
  return `<div class="journal-item">
    <span class="journal-emoji">${v.emoji}</span>
    <div class="journal-info">
      <div class="journal-nom">${v.produit || v.nom}</div>
      <div class="journal-heure">${v.heure || '—'}</div>
    </div>
    <span class="journal-prix">${eur(v.prix)}</span>
  </div>`;
}

function ajouterJournalItem(v, enTete = false) {
  const list = $('journal-list');
  const vide = list.querySelector('.empty-state');
  if (vide) vide.remove();
  const el = document.createElement('div');
  el.innerHTML = journalHTML(v);
  const item = el.firstElementChild;
  if (enTete) list.prepend(item);
  else list.appendChild(item);
  // Garder max 15 items
  while (list.children.length > 15) list.lastChild.remove();
}

/* =====================================================
   ÉCART DE CAISSE
   ===================================================== */
function calculerEcart() {
  const debut = parseFloat($('input-debut').value) || 0;
  const fin   = parseFloat($('input-fin').value)   || 0;
  majSessionDiffere();
  if (!$('input-fin').value) {
    $('ecart-box').style.display = 'none';
    return;
  }
  const ecartC = Math.round((fin - debut) * 100) - totalCents;
  $('ecart-box').style.display = 'flex';
  $('ecart-val').textContent   = (ecartC >= 0 ? '+' : '') + eur(ecartC);
  $('ecart-val').className     = 'ecart-val ' + (ecartC === 0 ? 'ecart-ok' : 'ecart-err');
}

/* =====================================================
   EXPORT CSV
   ===================================================== */
async function exporter() {
  if (!sessionId) { toast('Aucune session à exporter'); return; }
  try {
    const ventes = await SB(`ventes?session_id=eq.${sessionId}&order=created_at.asc&select=produit,emoji,prix,heure,created_at`);
    if (!ventes.length) { toast('Aucune vente'); return; }

    const bom = '﻿';
    const header = 'Heure,Produit,Prix (€)\n';
    const lignes = ventes.map(v => `${v.heure},"${v.produit}",${(v.prix / 100).toFixed(2)}`).join('\n');
    const total  = `\nTOTAL,,${(totalCents / 100).toFixed(2)}`;
    const csv    = bom + header + lignes + total;

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `cafet_${dateJour()}_${periode()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('📥 Export téléchargé');
  } catch (e) {
    console.error('Export :', e);
    toast('⚠️ Erreur export');
  }
}

/* =====================================================
   CHARGEMENT DYNAMIQUE UTILISATEURS + PRODUITS
   ===================================================== */
async function chargerConfig() {
  try {
    const [users, prods] = await Promise.all([
      SB('rpc/lister_utilisateurs', { method: 'POST', body: '{}' }),
      SB('produits?actif=eq.true&order=ordre.asc,id.asc&select=nom,emoji,prix,cat'),
    ]);
    UTILISATEURS = users.length  ? users : UTILISATEURS_FALLBACK;
    PRODUITS     = prods.length  ? prods : PRODUITS_FALLBACK;
  } catch (e) {
    console.warn('Config Supabase indisponible, fallback local :', e);
    UTILISATEURS = UTILISATEURS_FALLBACK;
    PRODUITS     = PRODUITS_FALLBACK;
  }
}

/* =====================================================
   DÉMARRAGE
   ===================================================== */
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  // Charger users + produits depuis Supabase avant d'afficher le login
  await chargerConfig();
  initLogin();
  // Entrée PIN par clavier physique (optionnel)
  document.addEventListener('keydown', e => {
    const sc = $('pin-section');
    if (!sc || sc.style.display === 'none') return;
    if (e.key >= '0' && e.key <= '9') pinKey(parseInt(e.key));
    if (e.key === 'Backspace') pinRetour();
    if (e.key === 'Escape') annulerLogin();
  });
});
