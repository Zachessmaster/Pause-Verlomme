/* =====================================================
   Caisse — les ventes : grille de produits, vente, annulation, journal
   ===================================================== */

import { sb } from '../api.js';
import { $, eur, esc, lundi, semaine, toast } from '../utils.js';
import { ventesParProduit, resteEnStock } from '../stock-calculs.js';
import { etat } from './etat.js';
import { majAffichage } from './affichage.js';
import { enregistrerSession } from './session.js';

const MAX_JOURNAL = 15;   // le journal montre les 15 dernières ventes

/* ---------- Stock restant (pastille sur chaque produit) ---------- */

/* Je calcule le reste comme la page Stock : départ + achats de la semaine,
   moins les ventes depuis lundi. Seuls les produits qui ont une ligne de
   stock sont « suivis » : les autres n'affichent aucune pastille. */
export async function chargerStock() {
  try {
    const lignes = await sb.lire(`stock?semaine=eq.${encodeURIComponent(semaine())}&select=produit,depart,qte_achat`);
    const ventes = await sb.lireTout(`ventes?select=produit&created_at=gte.${lundi()}T00:00:00&order=id.asc`);
    const vendus = ventesParProduit(ventes);
    etat.stockReste = {};
    lignes.forEach(l => { etat.stockReste[l.produit] = resteEnStock(l, vendus[l.produit] || 0); });
  } catch (e) {
    console.warn('Stock non chargé :', e);
    etat.stockReste = {};
  }
}

/* ---------- Grille de produits ---------- */

const boutons = new Map();   // nom du produit → son bouton, pour le retrouver vite

export function afficherGrille() {
  const grille = $('buttons');
  grille.innerHTML = '';
  boutons.clear();
  etat.produits.forEach(produit => {
    const bouton = document.createElement('button');
    bouton.className = 'prod-btn';
    bouton.id = 'btn-' + produit.nom;
    bouton.innerHTML = `
      <span class="prod-stock"></span>
      <span class="prod-emoji">${esc(produit.emoji)}</span>
      <span class="prod-nom">${esc(produit.nom)}</span>
      <span class="prod-prix">${eur(produit.prix)}</span>`;
    bouton.addEventListener('click', () => vendre(produit));
    grille.appendChild(bouton);
    boutons.set(produit.nom, bouton);
    majPastilleStock(produit.nom);
  });
}

/* Pastille : le nombre restant, orange à 2 ou moins, rouge « ✕ » à zéro.
   Un produit épuisé est grisé mais RESTE vendable : le stock saisi peut être
   faux, et je ne veux jamais bloquer une vraie vente à la caisse. */
function majPastilleStock(nom) {
  const bouton = boutons.get(nom);
  if (!bouton) return;
  const pastille = bouton.querySelector('.prod-stock');
  const reste = etat.stockReste[nom];
  const suivi = reste !== undefined;

  pastille.style.display = suivi ? '' : 'none';
  bouton.classList.toggle('out-of-stock', suivi && reste <= 0);
  if (!suivi) return;
  pastille.className = 'prod-stock ' + (reste <= 0 ? 'out' : reste <= 2 ? 'low' : '');
  pastille.textContent = reste <= 0 ? '✕' : reste;
}

/* ---------- Vendre ---------- */

export async function vendre(produit) {
  if (!etat.sessionId) {
    toast("⚠️ Entrez d'abord la caisse de départ !");
    $('input-debut').focus();
    return;
  }
  effetClic(produit.nom);

  // 1) Je mets l'écran à jour tout de suite : la caisse doit paraître instantanée.
  etat.totalCents += produit.prix;
  if (etat.stockReste[produit.nom] !== undefined) {
    etat.stockReste[produit.nom] = Math.max(0, etat.stockReste[produit.nom] - 1);
    majPastilleStock(produit.nom);
  }
  const heure = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const vente = { nom: produit.nom, emoji: produit.emoji, prix: produit.prix, heure };
  etat.historique.push(vente);
  majAffichage();
  ajouterAuJournal(vente);

  // 2) Puis j'enregistre en base. Je garde la promesse sur la vente : si on
  //    annule avant la réponse, l'annulation attendra d'avoir l'id de la vente.
  vente.envoi = sb.creer('ventes', {
    session_id: etat.sessionId,
    produit: produit.nom,
    emoji: produit.emoji,
    prix: produit.prix,
    heure,
    user_nom: etat.utilisateur ? etat.utilisateur.nom : 'inconnu',
  }).then(lignes => { if (lignes[0]) vente.id = lignes[0].id; });

  try {
    await vente.envoi;
    await enregistrerSession();
  } catch (e) {
    console.error('Erreur vente :', e);
    toast('⚠️ Erreur réseau');
  }
}

function effetClic(nom) {
  const bouton = boutons.get(nom);
  if (!bouton) return;
  const onde = document.createElement('div');
  onde.className = 'prod-ripple';
  bouton.appendChild(onde);
  setTimeout(() => onde.remove(), 350);
}

/* ---------- Annuler la dernière vente ---------- */

export async function annulerDerniere() {
  if (!etat.historique.length) return;
  const vente = etat.historique.pop();
  etat.totalCents -= vente.prix;
  if (etat.stockReste[vente.nom] !== undefined) {
    etat.stockReste[vente.nom]++;
    majPastilleStock(vente.nom);
  }
  majAffichage();

  try {
    // Si la vente est encore en cours d'envoi, j'attends qu'elle soit enregistrée
    // pour pouvoir la supprimer en base (sinon elle y resterait pour de bon).
    if (vente.envoi) await vente.envoi.catch(() => {});
    if (vente.id) {
      await sb.supprimer(`ventes?id=eq.${vente.id}`);
      await enregistrerSession();
      toast('↩ Vente annulée');
    } else {
      toast('↩ Annulé (local)');
    }
  } catch (e) {
    console.error('Erreur annulation :', e);
    toast('⚠️ Erreur annulation');
  }
  await chargerJournal();   // je rafraîchis le journal APRÈS la suppression
}

/* ---------- Journal des dernières ventes ---------- */

const MESSAGE_JOURNAL_VIDE = '<div class="empty-state">Aucune vente pour l\'instant</div>';

function ligneJournal(v) {
  return `<div class="journal-item">
    <span class="journal-emoji">${esc(v.emoji)}</span>
    <div class="journal-info">
      <div class="journal-nom">${esc(v.produit || v.nom)}</div>
      <div class="journal-heure">${v.heure || '—'}</div>
    </div>
    <span class="journal-prix">${eur(v.prix)}</span>
  </div>`;
}

export async function chargerJournal() {
  const liste = $('journal-list');
  if (!etat.sessionId) { liste.innerHTML = MESSAGE_JOURNAL_VIDE; return; }
  try {
    const ventes = await sb.lire(
      `ventes?session_id=eq.${etat.sessionId}&order=created_at.desc&limit=${MAX_JOURNAL}&select=produit,emoji,prix,heure`);
    liste.innerHTML = ventes.length ? ventes.map(ligneJournal).join('') : MESSAGE_JOURNAL_VIDE;
  } catch {
    // Réseau coupé : je montre ce que j'ai en mémoire
    liste.innerHTML = [...etat.historique].reverse().slice(0, MAX_JOURNAL).map(ligneJournal).join('');
  }
}

/* Une vente qui vient d'être faite s'ajoute en haut du journal sans recharger. */
function ajouterAuJournal(vente) {
  const liste = $('journal-list');
  liste.querySelector('.empty-state')?.remove();
  const conteneur = document.createElement('div');
  conteneur.innerHTML = ligneJournal(vente);
  liste.prepend(conteneur.firstElementChild);
  while (liste.children.length > MAX_JOURNAL) liste.lastChild.remove();
}
