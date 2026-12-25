/* =====================================================
   Admin — onglet Paramètres : export complet et purge
   ===================================================== */

import { dateLocale, toast } from '../utils.js';
import { client } from './auth.js';

/* Un nom de produit peut contenir un guillemet : dans un CSV je le double
   pour que la ligne reste lisible dans Excel. */
const celluleCsv = texte => `"${String(texte).replace(/"/g, '""')}"`;

export async function exporterToutesVentes() {
  try {
    // lireTout : au-delà de 1000 ventes, un simple `lire` couperait l'export en silence
    const ventes = await client.lireTout('ventes?order=created_at.asc,id.asc&select=created_at,produit,prix,heure,session_id,user_nom');
    if (!ventes.length) { toast('Aucune vente en base'); return; }

    const entete = 'Date,Heure,Produit,Prix (€),Session,Utilisateur\n';
    const lignes = ventes.map(v =>
      [(v.created_at || '').slice(0, 10), v.heure || '', celluleCsv(v.produit), (v.prix / 100).toFixed(2),
       v.session_id || '', celluleCsv(v.user_nom || '')].join(',')
    ).join('\n');

    const url = URL.createObjectURL(new Blob(['\uFEFF' + entete + lignes], { type: 'text/csv;charset=utf-8' }));
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = `cafet_export_complet_${dateLocale()}.csv`;
    lien.click();
    URL.revokeObjectURL(url);
    toast('📥 Export téléchargé');
  } catch {
    toast('⚠️ Erreur export');
  }
}

/* Supprime TOUTES les ventes et sessions. Je demande de taper « PURGER »
   pour qu'on ne le fasse jamais par accident. */
export async function purgerBase() {
  if (prompt('Tapez PURGER pour confirmer la suppression de toutes les ventes et sessions :') !== 'PURGER') {
    toast('Annulé');
    return;
  }
  try {
    await client.supprimer('ventes?id=gt.0');
    await client.supprimer('sessions?id=gt.0');
    toast('✅ Base purgée');
  } catch (e) {
    console.error(e);
    toast('⚠️ Erreur purge');
  }
}
