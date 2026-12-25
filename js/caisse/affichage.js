/* =====================================================
   Caisse — ce qui s'affiche à l'écran
   =====================================================
   Ici je ne fais QUE dessiner : total, barre de progression, répartition par
   produit, écart de caisse. Aucun appel au réseau dans ce fichier.
   ===================================================== */

import { $, eur, esc } from '../utils.js';
import { etat } from './etat.js';

const OBJECTIF_SESSION_CENTS = 5000;   // la barre de progression vise 50 €

/* Le montant de départ « courant » : ce qui est tapé dans le champ, et à défaut
   la caisse de départ déjà enregistrée. Après « Vider les champs », c'est donc
   l'enregistrée qui compte : je ne perds jamais le départ de la session. */
export function departCourantCents() {
  const saisi = $('input-debut').value;
  if (saisi !== '') return Math.round((parseFloat(saisi) || 0) * 100);
  return etat.departEnregistre || 0;
}

export function finCourantCents() {
  return Math.round((parseFloat($('input-fin').value) || 0) * 100);
}

/* Écart = (caisse fin − caisse départ) − ventes. Zéro = la caisse tombe juste. */
export function ecartCents() {
  return finCourantCents() - departCourantCents() - etat.totalCents;
}

export const formaterEcart = ecart => (ecart >= 0 ? '+' : '') + eur(ecart);

/* ---------- Total, nombre de ventes, bouton Annuler ---------- */
export function majAffichage() {
  $('total-display').textContent = eur(etat.totalCents);
  $('nb-ventes').textContent = etat.historique.length;
  $('btn-undo').disabled = etat.historique.length === 0;

  const pct = Math.min(100, (etat.totalCents / OBJECTIF_SESSION_CENTS) * 100);
  $('prog-bar').style.width = pct + '%';
  $('prog-label').textContent = `${eur(etat.totalCents)} / ${eur(OBJECTIF_SESSION_CENTS)}`;

  majRepartition();
}

/* Les 5 produits les plus vendus de la session, avec une petite barre. */
function majRepartition() {
  const section = $('stats-section');
  const total = etat.historique.length;
  section.classList.toggle('hidden', total === 0);
  if (total === 0) return;

  const compte = {};
  etat.historique.forEach(v => { compte[v.nom] = (compte[v.nom] || 0) + 1; });
  const top = Object.entries(compte).sort((a, b) => b[1] - a[1]).slice(0, 5);

  $('stats').innerHTML = top.map(([nom, nb]) => `
    <div class="stat-item">
      <span class="stat-label">${esc(nom)}</span>
      <div class="stat-bar-wrap"><div class="stat-bar" style="width:${(nb / total * 100).toFixed(0)}%"></div></div>
      <span class="stat-val">${nb}</span>
    </div>`).join('');
}

/* ---------- Écart de caisse ---------- */
export function majEcart() {
  const boite = $('ecart-box');
  const afficherEcart = $('input-fin').value !== '';
  boite.classList.toggle('hidden', !afficherEcart);
  if (!afficherEcart) return;
  const ecart = ecartCents();
  $('ecart-val').textContent = formaterEcart(ecart);
  $('ecart-val').className = 'ecart-val ' + (ecart === 0 ? 'ecart-ok' : 'ecart-err');
}
