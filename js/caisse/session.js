/* =====================================================
   Caisse — la session et la caisse de départ
   =====================================================
   Une « session » = une demi-journée de vente (matin ou après-midi).
   Elle est créée quand je valide la caisse de départ, mise à jour à chaque
   vente, et clôturée à la fin (voir cloture.js).
   ===================================================== */

import { sb } from '../api.js';
import { $, dateJour, periode, toast, eur } from '../utils.js';
import { etat } from './etat.js';
import { majAffichage, majEcart } from './affichage.js';

/* ---------- Retrouver ou créer la session ---------- */

/* À l'ouverture de la caisse : s'il existe déjà une session ouverte pour
   cette demi-journée (ex. l'écran a été rechargé), je la reprends avec ses
   ventes. Sinon j'attends que quelqu'un valide la caisse de départ. */
export async function chargerSessionEnCours() {
  try {
    const sessions = await sb.lire(
      `sessions?date=eq.${dateJour()}&periode=eq.${periode()}&cloturee=eq.false&order=created_at.desc&limit=1`);
    if (sessions.length) await reprendreSession(sessions[0]);
    else { etat.sessionId = null; etat.departEnregistre = null; }
  } catch (e) {
    console.error('Chargement de la session impossible :', e);
    toast('⚠️ Connexion perdue');
  }
  majBoutonDepart();
}

async function reprendreSession(s) {
  etat.sessionId = s.id;
  etat.totalCents = s.total_ventes || 0;
  etat.departEnregistre = s.caisse_initiale || 0;

  // Je recharge les ventes pour pouvoir annuler après un rechargement de page
  try {
    const ventes = await sb.lire(`ventes?session_id=eq.${s.id}&order=created_at.asc&select=id,produit,emoji,prix,heure`);
    etat.historique = ventes.map(v => ({ id: v.id, nom: v.produit, emoji: v.emoji, prix: v.prix, heure: v.heure }));
    etat.totalCents = etat.historique.reduce((somme, v) => somme + v.prix, 0);
  } catch { /* je garde le total enregistré dans la session */ }

  $('input-debut').value = s.caisse_initiale ? (s.caisse_initiale / 100).toFixed(2) : '';
  $('input-fin').value   = s.caisse_reelle   ? (s.caisse_reelle   / 100).toFixed(2) : '';
  majAffichage();
  majEcart();
}

let creationEnCours = false;

async function creerSession(departCents) {
  if (creationEnCours || etat.sessionId) return;   // pas de session en double si on tape deux fois
  creationEnCours = true;
  try {
    const lignes = await sb.creer('sessions', {
      date: dateJour(),
      periode: periode(),
      caisse_initiale: departCents,
      caisse_reelle: 0,
      total_ventes: 0,
    });
    if (lignes[0]) {
      etat.sessionId = lignes[0].id;
      etat.totalCents = 0;
      etat.departEnregistre = departCents;
      majAffichage();
      toast('✅ Session démarrée !');
    }
  } catch (e) {
    console.error('Création de la session impossible :', e);
    toast('⚠️ Erreur création session');
  } finally {
    creationEnCours = false;
    majBoutonDepart();
  }
}

/* ---------- Enregistrer les montants de la session ---------- */

/* Je n'envoie jamais deux mises à jour en même temps : sinon elles pourraient
   arriver dans le désordre et un ancien total écraserait le bon.
   Pendant qu'une mise à jour tourne, si une autre est demandée, je note
   « à relancer » et je la refais juste après avec les valeurs les plus récentes. */
let miseAJourEnCours = false;
let aRelancer = false;

export async function enregistrerSession() {
  if (!etat.sessionId) return;
  if (miseAJourEnCours) { aRelancer = true; return; }
  miseAJourEnCours = true;
  try {
    do {
      aRelancer = false;
      if (!etat.sessionId) break;
      try {
        await sb.modifier(`sessions?id=eq.${etat.sessionId}`, {
          total_ventes: etat.totalCents,
          caisse_initiale: etat.departEnregistre,   // seulement le départ VALIDÉ, pas ce qui est en cours de frappe
          caisse_reelle: Math.round((parseFloat($('input-fin').value) || 0) * 100),
        });
      } catch (e) {
        console.warn('Mise à jour de la session impossible :', e);
      }
    } while (aRelancer);
  } finally {
    miseAJourEnCours = false;
  }
}

/* Quand on tape dans un champ, j'attends 0,6 s sans frappe avant d'enregistrer,
   pour ne pas envoyer une requête par chiffre. */
let minuteurEnregistrement;
export function enregistrerSessionPlusTard() {
  clearTimeout(minuteurEnregistrement);
  minuteurEnregistrement = setTimeout(enregistrerSession, 600);
}
export const annulerEnregistrementDiffere = () => clearTimeout(minuteurEnregistrement);

/* ---------- Bouton « caisse de départ » ---------- */

/* Trois états : « Valider » (pas encore de session), « Mettre à jour » (le
   montant tapé diffère de l'enregistré), « ✓ Enregistrée » (rien à faire). */
export function majBoutonDepart() {
  const bouton = $('btn-depart');
  const champVide = $('input-debut').value === '';
  const saisi = Math.round((parseFloat($('input-debut').value) || 0) * 100);
  bouton.classList.remove('ok');

  if (!etat.sessionId) {
    bouton.textContent = 'Valider';
    bouton.disabled = champVide || creationEnCours;
  } else if (saisi !== etat.departEnregistre) {
    bouton.textContent = 'Mettre à jour';
    bouton.disabled = champVide;
  } else {
    bouton.textContent = '✓ Enregistrée';
    bouton.disabled = true;
    bouton.classList.add('ok');
  }
}

export async function validerCaisseDepart() {
  const montant = parseFloat($('input-debut').value);
  if (isNaN(montant) || montant < 0) { toast('⚠️ Montant invalide'); return; }
  const centimes = Math.round(montant * 100);

  if (!etat.sessionId) {          // première validation : je démarre la session
    await creerSession(centimes);
    return;
  }
  etat.departEnregistre = centimes;   // session déjà ouverte : je mets le montant à jour
  await enregistrerSession();
  majBoutonDepart();
  majEcart();
  toast('✅ Caisse de départ mise à jour');
}

/* « Vider les champs » : j'efface les deux champs, c'est tout. Les ventes ne
   sont jamais touchées, et la caisse de départ déjà enregistrée reste. */
export function viderChampsCaisse() {
  $('input-debut').value = '';
  $('input-fin').value = '';
  majEcart();
  majBoutonDepart();
  if (etat.sessionId) {
    enregistrerSessionPlusTard();   // la caisse de fin enregistrée repasse à 0
    toast(`Champs vidés (départ enregistré : ${eur(etat.departEnregistre)})`);
  } else {
    toast('Champs vidés');
  }
}

/* ---------- Écoute des champs ---------- */

/* Je branche les champs UNE seule fois (sinon, après une déconnexion puis une
   reconnexion, chaque frappe serait traitée plusieurs fois). */
let champsBranches = false;
export function brancherChampsCaisse() {
  if (champsBranches) return;
  champsBranches = true;

  $('input-fin').addEventListener('input', () => {
    majEcart();
    enregistrerSessionPlusTard();
  });

  const champDebut = $('input-debut');
  champDebut.addEventListener('input', () => {
    majEcart();
    majBoutonDepart();
    enregistrerSessionPlusTard();
  });
  // Entrée = même action que le bouton « Valider » / « Mettre à jour »
  champDebut.addEventListener('keydown', e => {
    if (e.key === 'Enter' && champDebut.value !== '') {
      e.preventDefault();
      if (!$('btn-depart').disabled) validerCaisseDepart();
    }
  });
}
