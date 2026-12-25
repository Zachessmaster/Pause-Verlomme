/* =====================================================
   Pause Verlomme — petits outils partagés
   ===================================================== */

/* ---------- DOM ---------- */
export const $ = id => document.getElementById(id);
export const afficher = id => $(id).classList.remove('hidden');
export const masquer  = id => $(id).classList.add('hidden');

/* Je branche les boutons avec un attribut data-action="nom" plutôt qu'avec
   des onclick="…" écrits dans le HTML : le HTML reste du HTML, et toute la
   logique est dans le JS. `actions` associe chaque nom à une fonction. */
export function brancherActions(actions) {
  document.addEventListener('click', e => {
    const bouton = e.target.closest('[data-action]');
    if (!bouton) return;
    const action = actions[bouton.dataset.action];
    if (action) action(bouton, e);
  });
}

/* ---------- TEXTE ---------- */
/* Montant en centimes → « 1,50 € ». Je stocke toujours les prix en centimes
   pour ne jamais avoir d'erreur d'arrondi sur des décimales. */
export const eur = centimes => `${(centimes / 100).toFixed(2).replace('.', ',')} €`;

/* J'échappe un texte avant de l'insérer dans du HTML. Sans ça, un produit
   nommé « M&M's » casserait l'affichage, et un nom avec « < » pourrait
   injecter du code. */
export const esc = texte => String(texte)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/* ---------- DATES ---------- */
const deuxChiffres = n => String(n).padStart(2, '0');

/* Date du jour LOCALE au format AAAA-MM-JJ.
   (toISOString() donnerait la date en UTC, donc la veille entre minuit et 1 h.) */
export function dateLocale(date = new Date()) {
  return `${date.getFullYear()}-${deuxChiffres(date.getMonth() + 1)}-${deuxChiffres(date.getDate())}`;
}
export const dateJour = () => dateLocale();

/* Le lundi de la semaine en cours : sert à compter les ventes de la semaine. */
export function lundi() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dateLocale(d);
}

/* Numéro de semaine « 2026-W51 ». ATTENTION : la table `stock` est rangée par
   cette valeur, donc je garde EXACTEMENT le même calcul qu'avant pour ne
   perdre aucune donnée de stock existante. */
export function semaine() {
  const d = new Date();
  const jeudi = new Date(d);
  jeudi.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const annee = jeudi.getFullYear();
  const num = Math.ceil(((jeudi - new Date(annee, 0, 1)) / 86400000 + 1) / 7);
  return `${annee}-W${deuxChiffres(num)}`;
}

/* Matin avant midi, après-midi ensuite : c'est ce qui sépare les deux sessions. */
export const periode = () => (new Date().getHours() < 12 ? 'matin' : 'aprem');

/* ---------- MESSAGE TEMPORAIRE (« toast ») ---------- */
let minuteurToast;
export function toast(message, duree = 2500) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => el.classList.remove('show'), duree);
}
