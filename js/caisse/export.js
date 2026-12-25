/* =====================================================
   Caisse — export CSV de la session
   ===================================================== */

import { sb } from '../api.js';
import { dateJour, periode, toast } from '../utils.js';
import { etat } from './etat.js';

/* Un nom de produit peut contenir un guillemet : dans un CSV je le double
   (« 5" » → « "5""" ») pour que la ligne reste lisible dans Excel. */
const celluleCsv = texte => `"${String(texte).replace(/"/g, '""')}"`;

export async function exporterSession() {
  if (!etat.sessionId) { toast('Aucune session à exporter'); return; }
  try {
    const ventes = await sb.lire(`ventes?session_id=eq.${etat.sessionId}&order=created_at.asc&select=produit,prix,heure`);
    if (!ventes.length) { toast('Aucune vente'); return; }

    const bom = '\uFEFF';   // pour qu'Excel lise bien les accents
    const entete = 'Heure,Produit,Prix (€)\n';
    const lignes = ventes.map(v => `${v.heure},${celluleCsv(v.produit)},${(v.prix / 100).toFixed(2)}`).join('\n');
    const total = `\nTOTAL,,${(etat.totalCents / 100).toFixed(2)}`;

    telecharger(bom + entete + lignes + total, `cafet_${dateJour()}_${periode()}.csv`);
    toast('📥 Export téléchargé');
  } catch (e) {
    console.error('Export :', e);
    toast('⚠️ Erreur export');
  }
}

function telecharger(contenu, nomFichier) {
  const url = URL.createObjectURL(new Blob([contenu], { type: 'text/csv;charset=utf-8' }));
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nomFichier;
  lien.click();
  URL.revokeObjectURL(url);
}
