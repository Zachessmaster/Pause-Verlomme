/* =====================================================
   Caisse — point d'entrée
   =====================================================
   Ce fichier ne fait que brancher les modules entre eux :
     login.js     → qui est connecté (PIN)
     session.js   → la session et la caisse de départ
     ventes.js    → vendre, annuler, journal, stock
     cloture.js   → fermer la demi-journée
     export.js    → télécharger le CSV
     affichage.js → dessiner l'écran
   ===================================================== */

import { chargerProduitsActifs } from '../catalogue.js';
import { $, brancherActions, periode, toast } from '../utils.js';
import { initTheme, basculerTheme } from '../theme.js';
import { etat } from './etat.js';
import { initLogin, chargerUtilisateurs, saisirChiffre, effacerChiffre, annulerLogin, deconnecter } from './login.js';
import { chargerSessionEnCours, brancherChampsCaisse, majBoutonDepart, validerCaisseDepart, viderChampsCaisse } from './session.js';
import { chargerStock, afficherGrille, chargerJournal, annulerDerniere } from './ventes.js';
import { majEcart } from './affichage.js';
import { ouvrirResume, fermerResume, confirmerCloture } from './cloture.js';
import { exporterSession } from './export.js';

/* Une fois le PIN accepté : je prépare tout ce que la caisse affiche.
   Les trois chargements sont indépendants, je les lance en même temps. */
async function demarrerCaisse() {
  afficherBadgePeriode();
  const [produits] = await Promise.all([
    chargerProduitsActifs().catch(e => {
      console.error('Produits non chargés :', e);
      toast('⚠️ Produits indisponibles, rechargez la page');
      return [];
    }),
    chargerStock(),
    chargerSessionEnCours(),
  ]);
  etat.produits = produits;
  afficherGrille();           // après le stock, pour que les pastilles s'affichent dès la connexion
  await chargerJournal();     // après la session : le journal est celui de la session en cours
  majEcart();
}

/* Le badge « Matin » / « Après-midi » dans l'en-tête. */
function afficherBadgePeriode() {
  const matin = periode() === 'matin';
  const badge = $('session-badge');
  badge.textContent = matin ? '🌅 Matin' : '🌆 Après-midi';
  badge.className = 'header-badge ' + (matin ? 'badge-matin' : 'badge-aprem');
}

/* Chaque bouton du HTML porte un data-action : voici ce que chacun déclenche. */
brancherActions({
  theme:                 basculerTheme,
  deconnexion:           deconnecter,
  'relancer-chargement': chargerUtilisateurs,
  'pin-chiffre':         bouton => saisirChiffre(bouton.dataset.chiffre),
  'pin-effacer':         effacerChiffre,
  'pin-annuler':         annulerLogin,
  'valider-depart':      validerCaisseDepart,
  'vider-champs':        viderChampsCaisse,
  annuler:               annulerDerniere,
  exporter:              exporterSession,
  cloturer:              ouvrirResume,
  'fermer-resume':       fermerResume,
  'confirmer-cloture':   confirmerCloture,
});

/* Si le logo ne charge pas, je montre l'emoji de secours à la place. */
$('logo-login').addEventListener('error', () => {
  $('logo-login').classList.add('hidden');
  $('logo-secours').classList.remove('hidden');
});

initTheme();
brancherChampsCaisse();   // les champs existent dès le chargement de la page : je les écoute tout de suite
majBoutonDepart();
initLogin(demarrerCaisse);
