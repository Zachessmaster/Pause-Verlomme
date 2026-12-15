/* =====================================================
   CAFET ROGER VERLOMME — Stock v7
   Gestion stock · Appro · Bilan enrichi
   ===================================================== */

'use strict';

/* ---------- SUPABASE CONFIG ---------- */
const SUPABASE_URL = 'https://caadurhvfikairqkvzsn.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNhYWR1cmh2ZmlrYWlycWt2enNuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzNTI1MzcsImV4cCI6MjA5NDkyODUzN30.e_72L5_97aEgQ391QGCqrQQ1vuIlfDChfCmpR03JEZ8';
// Ancienne clé (JWT « eyJ… ») : envoyée aussi en Authorization. Nouvelle clé « sb_publishable_… » : uniquement dans apikey.
const AUTH_ANON = SUPABASE_KEY.startsWith('eyJ') ? { Authorization: `Bearer ${SUPABASE_KEY}` } : {};

/* ---------- PRODUITS — chargés dynamiquement depuis Supabase ---------- */
let PRODUITS = [];

/* =====================================================
   HELPERS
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

const eur  = c => `${(c / 100).toFixed(2).replace('.', ',')} €`;
const $    = id => document.getElementById(id);
// Échappe un texte pour l'insérer dans du HTML / un attribut (noms avec ' & " ...)
const esc  = t => String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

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
   TABS
   ===================================================== */
let ongletActif = 'stock';

function switchTab(tab) {
  ['stock', 'appro', 'bilan'].forEach(t => {
    $('tab-' + t).classList.toggle('active', t === tab);
    $('tab-btn-' + t).classList.toggle('active', t === tab);
  });
  ongletActif = tab;
  if (tab === 'stock')  afficherStockVue();
  if (tab === 'appro')  afficherAppro();
  if (tab === 'bilan')  afficherBilan();
}

/* =====================================================
   DONNÉES GLOBALES
   ===================================================== */
let stockRows  = [];   // lignes de la table stock pour cette semaine
let ventesRows = [];   // toutes les ventes de la semaine

async function chargerDonnees() {
  const sem = semaine();
  const [sr, vr] = await Promise.all([
    SB(`stock?semaine=eq.${encodeURIComponent(sem)}&select=*`).catch(() => []),
    SB(`ventes?select=produit,prix,created_at&created_at=gte.${lundi()}T00:00:00`).catch(() => []),
  ]);
  stockRows  = sr  || [];
  ventesRows = vr || [];
}

function lundi() {
  const d = new Date();
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d.toISOString().slice(0, 10);
}

function stockDeProduit(nom) {
  return stockRows.find(r => r.produit === nom) || null;
}

/* =====================================================
   TAB 1 — STOCK VUE
   ===================================================== */
async function afficherStockVue() {
  $('stock-vue').innerHTML = '<div class="empty-state">Chargement…</div>';
  await chargerDonnees();

  // Ventes d'aujourd'hui par produit
  const auj = dateJour();
  const venduAuj = {};
  ventesRows
    .filter(v => (v.created_at || '').slice(0, 10) === auj)
    .forEach(v => { venduAuj[v.produit] = (venduAuj[v.produit] || 0) + 1; });

  // Grouper par catégorie
  const cats = [...new Set(PRODUITS.map(p => p.cat))];
  let html = '';

  cats.forEach(cat => {
    const prods = PRODUITS.filter(p => p.cat === cat);
    let cartes = '';
    prods.forEach(p => {
      const r = stockDeProduit(p.nom);
      const depart   = r ? (r.depart || 0) : 0;
      const qteAchat = r ? (r.qte_achat || 0) : 0;
      const total    = depart + qteAchat;
      const venduSem = ventesRows.filter(v => v.produit === p.nom).length;
      const reste    = Math.max(0, total - venduSem);
      const restePct = total > 0 ? (reste / total * 100) : 0;
      const classBarre = reste <= 0 ? 'low' : reste <= 2 ? 'mid' : 'ok';
      const alerteTxt  = reste <= 0 ? '⚠️ Épuisé' : reste <= 2 ? '⚠️ Presque vide' : '';

      cartes += `
        <div class="stock-card">
          <div class="sc-emoji">${p.emoji}</div>
          <div class="sc-info">
            <div class="sc-nom">${esc(p.nom)}</div>
            <div class="sc-sub">Départ ${depart} · Acheté ${qteAchat} · Vendu ${venduSem}</div>
            <div class="sc-bar-wrap"><div class="sc-bar ${classBarre}" style="width:${restePct.toFixed(0)}%"></div></div>
            ${alerteTxt ? `<div class="sc-alert">${alerteTxt}</div>` : ''}
          </div>
          <div class="sc-right">
            <div class="sc-qty">${reste}</div>
            <div class="sc-unit">restants</div>
          </div>
        </div>`;
    });

    html += `
      <div class="cat-block">
        <div class="cat-header open" onclick="toggleCat(this)">
          <span>${cat}</span>
          <span class="cat-arrow">▾</span>
        </div>
        <div class="cat-grille ouvert">${cartes}</div>
      </div>`;
  });

  $('stock-vue').innerHTML = html;
}

function toggleCat(header) {
  header.classList.toggle('open');
  const grille = header.nextElementSibling;
  grille.classList.toggle('ouvert');
}

/* =====================================================
   TAB 2 — APPRO
   ===================================================== */
async function afficherAppro() {
  if (!stockRows.length) await chargerDonnees();
  const cats = [...new Set(PRODUITS.map(p => p.cat))];
  let html = '';

  cats.forEach(cat => {
    const prods = PRODUITS.filter(p => p.cat === cat);
    let champs = '';
    prods.forEach(p => {
      const r = stockDeProduit(p.nom);
      champs += `
        <div class="appro-block">
          <div class="appro-header" onclick="toggleAppro(this)">
            <span>${p.emoji}</span>
            <span>${esc(p.nom)}</span>
            <span style="margin-left:auto;color:var(--text3);font-weight:400">${eur(p.prix)} vente</span>
          </div>
          <div class="appro-fields" style="display:none">
            <div class="field-row">
              <label class="field-label">📦 Stock de départ (unités)</label>
              <input type="number" inputmode="numeric" min="0" placeholder="0"
                     id="dep_${esc(p.nom)}" value="${r ? r.depart : ''}">
            </div>
            <div class="field-row">
              <label class="field-label">🛒 Quantité achetée (unités)</label>
              <input type="number" inputmode="numeric" min="0" placeholder="0"
                     id="qte_${esc(p.nom)}" value="${r ? r.qte_achat : ''}">
            </div>
            <div class="field-row">
              <label class="field-label">💶 Coût total d'achat (€)</label>
              <input type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"
                     id="cout_${esc(p.nom)}" value="${r ? (r.montant / 100).toFixed(2) : ''}">
            </div>
            <button class="btn-valider" data-nom="${esc(p.nom)}" onclick="validerStock(this.dataset.nom)">✓ Enregistrer</button>
          </div>
        </div>`;
    });

    html += `<div style="margin-bottom:4px;font-size:12px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:0.08em;padding:12px 2px 4px">${cat}</div>${champs}`;
  });

  $('appro-vue').innerHTML = html;
}

function toggleAppro(header) {
  const fields = header.nextElementSibling;
  const isOpen = fields.style.display !== 'none';
  fields.style.display = isOpen ? 'none' : 'flex';
}

async function validerStock(nom) {
  const depart   = parseInt($('dep_' + nom).value)   || 0;
  const qteAchat = parseInt($('qte_' + nom).value)   || 0;
  const coutEur  = parseFloat($('cout_' + nom).value) || 0;
  const montant  = Math.round(coutEur * 100);
  const sem      = semaine();

  const existing = stockDeProduit(nom);

  try {
    if (existing) {
      await SB(`stock?id=eq.${existing.id}`, {
        method:  'PATCH',
        prefer:  'return=minimal',

        body: JSON.stringify({ depart, qte_achat: qteAchat, montant }),
      });
      existing.depart    = depart;
      existing.qte_achat = qteAchat;
      existing.montant   = montant;
    } else {
      const rows = await SB('stock', {
        method: 'POST',
        body: JSON.stringify({ produit: nom, depart, qte_achat: qteAchat, montant, semaine: sem }),
      });
      if (rows && rows[0]) stockRows.push(rows[0]);
    }
    toast('✅ ' + nom + ' enregistré');
  } catch (e) {
    console.error('Erreur stock :', e);
    toast('⚠️ Erreur enregistrement');
  }
}

/* =====================================================
   TAB 3 — BILAN enrichi
   ===================================================== */
async function afficherBilan() {
  $('bilan-vue').innerHTML = '<div class="empty-state">Chargement…</div>';
  await chargerDonnees();

  // --- Calculs globaux ---
  let caTotalCents   = 0;  // chiffre d'affaires (ventes)
  let coutTotalCents = 0;  // coût d'achat
  let nbVentes       = ventesRows.length;

  const venduMap = {};  // { nom: { nb, ca } }
  ventesRows.forEach(v => {
    if (!venduMap[v.produit]) venduMap[v.produit] = { nb: 0, ca: 0 };
    venduMap[v.produit].nb++;
    venduMap[v.produit].ca += v.prix;
    caTotalCents += v.prix;
  });

  stockRows.forEach(r => { coutTotalCents += r.montant || 0; });

  const margeBruteCents = caTotalCents - coutTotalCents;
  const txMarge = caTotalCents > 0 ? (margeBruteCents / caTotalCents * 100).toFixed(1) : '—';

  // --- KPI summary ---
  let html = `
    <div class="bilan-summary">
      <div class="bilan-kpi">
        <div class="kpi-label">Chiffre d'affaires</div>
        <div class="kpi-val accent">${eur(caTotalCents)}</div>
      </div>
      <div class="bilan-kpi">
        <div class="kpi-label">Coût d'achat</div>
        <div class="kpi-val orange">${eur(coutTotalCents)}</div>
      </div>
      <div class="bilan-kpi">
        <div class="kpi-label">Marge brute</div>
        <div class="kpi-val ${margeBruteCents >= 0 ? 'green' : ''}">${eur(margeBruteCents)}</div>
      </div>
      <div class="bilan-kpi">
        <div class="kpi-label">Taux de marge</div>
        <div class="kpi-val ${margeBruteCents >= 0 ? 'green' : ''}">${txMarge}${txMarge !== '—' ? ' %' : ''}</div>
      </div>
    </div>`;

  // --- Tableau détaillé par produit ---
  html += `
    <div class="section-title" style="padding:4px 2px 8px">Détail par produit — semaine ${semaine()}</div>
    <div class="bilan-wrap">
      <table class="bilan-table">
        <thead>
          <tr>
            <th></th>
            <th>Produit</th>
            <th>Vendu</th>
            <th>P. vente</th>
            <th>P. achat</th>
            <th>Marge u.</th>
            <th>Bénéfice</th>
          </tr>
        </thead>
        <tbody>`;

  PRODUITS.forEach(p => {
    const r         = stockDeProduit(p.nom);
    const vendu     = (venduMap[p.nom] || {}).nb || 0;
    const ca        = (venduMap[p.nom] || {}).ca || 0;
    const qteAchat  = r ? (r.qte_achat || 0) : 0;
    const montant   = r ? (r.montant   || 0) : 0;

    // Prix d'achat unitaire (moyen)
    const prixAchatUnit = qteAchat > 0 ? Math.round(montant / qteAchat) : 0;
    const margeUnit     = p.prix - prixAchatUnit;
    const benefice      = margeUnit * vendu;

    // Afficher seulement si au moins qteAchat ou vendu > 0
    if (qteAchat === 0 && vendu === 0) return;

    const margeClasse = benefice >= 0 ? 'marge-pos' : 'marge-neg';

    html += `
      <tr>
        <td class="emoji-col">${p.emoji}</td>
        <td>${esc(p.nom)}</td>
        <td>${vendu}</td>
        <td>${eur(p.prix)}</td>
        <td>${qteAchat > 0 ? eur(prixAchatUnit) : '—'}</td>
        <td class="col-marge ${margeClasse}">${qteAchat > 0 ? (margeUnit >= 0 ? '+' : '') + eur(margeUnit) : '—'}</td>
        <td class="col-marge ${margeClasse}">${qteAchat > 0 ? (benefice >= 0 ? '+' : '') + eur(benefice) : eur(ca)}</td>
      </tr>`;
  });

  html += `
        </tbody>
        <tfoot>
          <tr style="font-weight:700;border-top:2px solid var(--border)">
            <td colspan="2">TOTAL</td>
            <td>${nbVentes}</td>
            <td>${eur(caTotalCents)}</td>
            <td>${eur(coutTotalCents)}</td>
            <td></td>
            <td class="${margeBruteCents >= 0 ? 'marge-pos' : 'marge-neg'}">${(margeBruteCents >= 0 ? '+' : '') + eur(margeBruteCents)}</td>
          </tr>
        </tfoot>
      </table>
    </div>`;

  // --- Note explicative ---
  html += `
    <div style="font-size:12px;color:var(--text3);margin-top:12px;line-height:1.5">
      <strong>P. vente</strong> = prix affiché à la caisse ·
      <strong>P. achat</strong> = coût total ÷ quantités achetées ·
      <strong>Marge u.</strong> = vente − achat ·
      <strong>Bénéfice</strong> = marge × quantité vendue
    </div>`;

  $('bilan-vue').innerHTML = html;
}

/* =====================================================
   RESET STOCK
   ===================================================== */
async function resetStock() {
  const pin = prompt('Code PIN administrateur (défaut : 1234) :');
  if (pin !== '1234') { toast('Code incorrect'); return; }
  if (!confirm(`Supprimer tout le stock de la semaine ${semaine()} ?`)) return;

  try {
    await SB(`stock?semaine=eq.${encodeURIComponent(semaine())}`, {
      method:  'DELETE',
      prefer:  'return=minimal',

    });
    stockRows = [];
    toast('✅ Stock réinitialisé');
    afficherStockVue();
  } catch (e) {
    console.error('Erreur reset :', e);
    toast('⚠️ Erreur reset stock');
  }
}

/* =====================================================
   CHARGEMENT PRODUITS DEPUIS SUPABASE
   ===================================================== */
async function chargerProduitsSB() {
  try {
    PRODUITS = await SB('produits?actif=eq.true&order=ordre.asc,id.asc&select=nom,emoji,prix,cat');
  } catch {
    // Fallback si Supabase indisponible
    PRODUITS = [
      { nom: 'Eau',    emoji: '💧', prix:  50, cat: 'Boissons' },
      { nom: 'Coca',   emoji: '🥤', prix: 150, cat: 'Boissons' },
      { nom: 'Chips',  emoji: '🍟', prix:  50, cat: 'Snacks'   },
    ];
  }
}

/* =====================================================
   DÉMARRAGE
   ===================================================== */
document.addEventListener('DOMContentLoaded', async () => {
  initTheme();
  await chargerProduitsSB();
  await chargerDonnees();
  afficherStockVue();
});
