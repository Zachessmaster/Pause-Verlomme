/* =====================================================
   Pause Verlomme — mode clair / sombre
   ===================================================== */

const CLE = 'theme';

/* Le navigateur peut refuser localStorage (navigation privée) :
   dans ce cas je reste simplement sur le thème clair. */
function themeEnregistre() {
  try { return localStorage.getItem(CLE) || 'light'; } catch { return 'light'; }
}

function appliquer(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const bouton = document.querySelector('.btn-icon');
  if (bouton) bouton.textContent = theme === 'dark' ? '☀️' : '🌙';
}

export function initTheme() {
  appliquer(themeEnregistre());
}

export function basculerTheme() {
  const suivant = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  appliquer(suivant);
  try { localStorage.setItem(CLE, suivant); } catch { /* sans importance */ }
}
