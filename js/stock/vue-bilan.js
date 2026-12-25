/* =====================================================
   Page Stock — onglet « Bilan » : chiffre d'affaires, coûts, marge
   =====================================================
   Tout est en centimes. Le bilan couvre la semaine en cours.
   ===================================================== */

import { $, esc, eur, semaine } from '../utils.js';
import { donnees, chargerDonnees, ligneDe } from './donnees.js';

const signe = centimes => (centimes >= 0 ? '+' : '') + eur(centimes);

export async function afficherBilan() {
  $('bilan-vue').innerHTML = '<div class="empty-state">Chargement…</div>';
  try {
    await chargerDonnees();
  } catch (e) {
    console.error('Chargement du bilan impossible :', e);
    $('bilan-vue').innerHTML = `
      <div class="empty-state">Impossible de charger le bilan.</div>
      <button class="btn-secondary btn-plein" data-action="recharger">Réessayer</button>`;
    return;
  }

  /* Ce que j'ai vendu, par produit : { nb, ca } */
  const vendu = {};
  let caTotal = 0;
  donnees.ventes.forEach(v => {
    const ligne = vendu[v.produit] || (vendu[v.produit] = { nb: 0, ca: 0 });
    ligne.nb++;
    ligne.ca += v.prix;
    caTotal += v.prix;
  });

  /* Ce que j'ai dépensé en achats. */
  const coutTotal = donnees.lignes.reduce((somme, l) => somme + (l.montant || 0), 0);

  const marge = caTotal - coutTotal;
  const tauxMarge = caTotal > 0 ? (marge / caTotal * 100).toFixed(1) : '—';
  const couleurMarge = marge >= 0 ? 'green' : '';

  $('bilan-vue').innerHTML = `
    <div class="bilan-summary">
      ${kpi("Chiffre d'affaires", eur(caTotal), 'accent')}
      ${kpi("Coût d'achat", eur(coutTotal), 'orange')}
      ${kpi('Marge brute', eur(marge), couleurMarge)}
      ${kpi('Taux de marge', tauxMarge + (tauxMarge !== '—' ? ' %' : ''), couleurMarge)}
    </div>

    <div class="section-title section-title-bilan">Détail par produit — semaine ${semaine()}</div>
    <div class="bilan-wrap">
      <table class="bilan-table">
        <thead>
          <tr><th></th><th>Produit</th><th>Vendu</th><th>P. vente</th><th>P. achat</th><th>Marge u.</th><th>Bénéfice</th></tr>
        </thead>
        <tbody>${donnees.produits.map(p => ligneProduit(p, vendu[p.nom])).join('')}</tbody>
        <tfoot>
          <tr class="bilan-total">
            <td colspan="2">TOTAL</td>
            <td>${donnees.ventes.length}</td>
            <td>${eur(caTotal)}</td>
            <td>${eur(coutTotal)}</td>
            <td></td>
            <td class="${marge >= 0 ? 'marge-pos' : 'marge-neg'}">${signe(marge)}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <div class="bilan-note">
      <strong>P. vente</strong> = prix affiché à la caisse ·
      <strong>P. achat</strong> = coût total ÷ quantités achetées ·
      <strong>Marge u.</strong> = vente − achat ·
      <strong>Bénéfice</strong> = marge × quantité vendue
    </div>`;
}

const kpi = (libelle, valeur, couleur) => `
  <div class="bilan-kpi">
    <div class="kpi-label">${libelle}</div>
    <div class="kpi-val ${couleur}">${valeur}</div>
  </div>`;

/* Une ligne du tableau. Je n'affiche un produit que s'il a été acheté OU vendu
   cette semaine. */
function ligneProduit(p, ventes = { nb: 0, ca: 0 }) {
  const ligne = ligneDe(p.nom);
  const qteAchat = ligne ? (ligne.qte_achat || 0) : 0;
  const montant = ligne ? (ligne.montant || 0) : 0;
  if (qteAchat === 0 && ventes.nb === 0) return '';

  const prixAchatUnitaire = qteAchat > 0 ? Math.round(montant / qteAchat) : 0;
  const margeUnitaire = p.prix - prixAchatUnitaire;
  const benefice = margeUnitaire * ventes.nb;
  const classe = benefice >= 0 ? 'marge-pos' : 'marge-neg';

  return `
    <tr>
      <td class="emoji-col">${esc(p.emoji)}</td>
      <td>${esc(p.nom)}</td>
      <td>${ventes.nb}</td>
      <td>${eur(p.prix)}</td>
      <td>${qteAchat > 0 ? eur(prixAchatUnitaire) : '—'}</td>
      <td class="col-marge ${classe}">${qteAchat > 0 ? signe(margeUnitaire) : '—'}</td>
      <td class="col-marge ${classe}">${qteAchat > 0 ? signe(benefice) : eur(ventes.ca)}</td>
    </tr>`;
}
