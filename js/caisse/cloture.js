/* =====================================================
   Caisse — clôture de la session
   =====================================================
   Clôturer = fermer la demi-journée. La session est marquée « clôturée » et
   l'écran repart à zéro pour la suivante, mais je NE SUPPRIME JAMAIS les
   ventes : elles servent au bilan, au stock et à l'export.
   ===================================================== */

import { sb } from '../api.js';
import { $, afficher, masquer, eur, esc, toast } from '../utils.js';
import { etat, reinitialiserSession } from './etat.js';
import { majAffichage, majEcart, departCourantCents, finCourantCents, ecartCents, formaterEcart } from './affichage.js';
import { majBoutonDepart, annulerEnregistrementDiffere } from './session.js';
import { chargerStock, afficherGrille, chargerJournal } from './ventes.js';

/* Étape 1 : je montre le résumé de la session pour confirmation. */
export async function ouvrirResume() {
  if (!etat.sessionId) { toast('Aucune session active'); return; }

  let ventes;
  try {
    ventes = await sb.lire(`ventes?session_id=eq.${etat.sessionId}&select=produit,emoji,prix`);
  } catch {
    ventes = etat.historique.map(v => ({ produit: v.nom, emoji: v.emoji, prix: v.prix }));
  }

  // Détail par produit : { 'Eau': { emoji, nb, total } }
  const parProduit = {};
  ventes.forEach(v => {
    const ligne = parProduit[v.produit] || (parProduit[v.produit] = { emoji: v.emoji, nb: 0, total: 0 });
    ligne.nb++;
    ligne.total += v.prix;
  });

  const ecart = ecartCents();
  let html = `
    <div class="modal-row"><span class="label">🧾 Ventes</span><span class="value">${ventes.length}</span></div>
    <div class="modal-row"><span class="label">💰 Total</span><span class="value">${eur(etat.totalCents)}</span></div>
    <div class="modal-row"><span class="label">🏦 Caisse départ</span><span class="value">${eur(departCourantCents())}</span></div>
    <div class="modal-row"><span class="label">📊 Écart</span><span class="value" style="color:${ecart === 0 ? 'var(--green)' : 'var(--red)'}">${formaterEcart(ecart)}</span></div>
    <div class="modal-row modal-row-titre"><span class="label">Détail produits</span></div>`;
  Object.entries(parProduit).forEach(([nom, d]) => {
    html += `<div class="modal-row"><span class="label">${esc(d.emoji)} ${esc(nom)} ×${d.nb}</span><span class="value">${eur(d.total)}</span></div>`;
  });

  $('modal-body').innerHTML = html;
  afficher('modal-cloture');
}

export const fermerResume = () => masquer('modal-cloture');

/* Étape 2 : je clôture pour de bon. */
export async function confirmerCloture() {
  fermerResume();
  if (!etat.sessionId) return;
  annulerEnregistrementDiffere();   // plus de mise à jour en attente : la clôture enregistre tout
  try {
    await sb.modifier(`sessions?id=eq.${etat.sessionId}`, {
      cloturee: true,
      total_ventes: etat.totalCents,
      caisse_initiale: departCourantCents(),
      caisse_reelle: finCourantCents(),
    });
  } catch (e) {
    console.error('Erreur clôture :', e);
    toast('⚠️ Erreur clôture');
    return;
  }

  // Écran remis à zéro pour la session suivante
  reinitialiserSession();
  $('input-debut').value = '';
  $('input-fin').value = '';
  majEcart();
  majAffichage();
  majBoutonDepart();
  chargerJournal();
  await chargerStock();
  afficherGrille();
  toast('✅ Session clôturée');
}
