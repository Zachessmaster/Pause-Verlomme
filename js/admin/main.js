/* =====================================================
   Admin — point d'entrée
   =====================================================
     auth.js         → connexion e-mail + mot de passe
     produits.js     → ajouter / modifier / supprimer les produits
     utilisateurs.js → gérer les personnes et leurs PIN
     parametres.js   → export complet, purge
   ===================================================== */

import { $, afficher, masquer, brancherActions } from '../utils.js';
import { initTheme, basculerTheme } from '../theme.js';
import { initAuth, connecter, deconnecter, reprendreSession } from './auth.js';
import { chargerProduits, afficherProduits, ouvrirProduit, fermerProduit, sauvegarderProduit, supprimerProduit } from './produits.js';
import { chargerUtilisateurs, afficherUtilisateurs, ouvrirUtilisateur, fermerUtilisateur, sauvegarderUtilisateur, supprimerUtilisateur } from './utilisateurs.js';
import { exporterToutesVentes, purgerBase } from './parametres.js';

async function ouvrirPanneau() {
  masquer('screen-admin-login');
  afficher('screen-admin');
  await chargerProduits();
  afficherProduits();
}

/* Les trois onglets : chacun recharge ses données quand on l'ouvre. */
function changerOnglet(nom) {
  ['produits', 'users', 'params'].forEach(n => {
    $('tab-' + n).classList.toggle('active', n === nom);
    $('tab-btn-' + n).classList.toggle('active', n === nom);
  });
  if (nom === 'produits') chargerProduits().then(afficherProduits);
  if (nom === 'users') chargerUtilisateurs().then(afficherUtilisateurs);
}

brancherActions({
  theme:               basculerTheme,
  onglet:              bouton => changerOnglet(bouton.dataset.onglet),
  'produit-ouvrir':    bouton => ouvrirProduit(bouton.dataset.id),
  'produit-nouveau':   () => ouvrirProduit(null),
  'produit-fermer':    fermerProduit,
  'produit-enregistrer': sauvegarderProduit,
  'produit-supprimer': supprimerProduit,
  'user-ouvrir':       bouton => ouvrirUtilisateur(bouton.dataset.id),
  'user-nouveau':      () => ouvrirUtilisateur(null),
  'user-fermer':       fermerUtilisateur,
  'user-enregistrer':  sauvegarderUtilisateur,
  'user-supprimer':    supprimerUtilisateur,
  'exporter-ventes':   exporterToutesVentes,
  deconnexion:         deconnecter,
  purger:              purgerBase,
});

/* Le formulaire de connexion : Entrée dans le mot de passe valide aussi. */
$('admin-form').addEventListener('submit', e => { e.preventDefault(); connecter(); });

initTheme();
initAuth(ouvrirPanneau);
reprendreSession().then(connecte => { if (connecte) ouvrirPanneau(); });
