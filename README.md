# Pause Verlomme

Caisse de la cafétéria du lycée Roger Verlomme. Site statique (HTML / CSS / JavaScript, sans outil de build) + base Supabase.

- En ligne : https://pause-verlomme.web.app (déployé tout seul à chaque push sur `main`)
- Miroir : GitHub Pages

## Les pages

| Page | Fichier | Rôle |
|---|---|---|
| Caisse | `index.html` + `js/caisse/` | connexion par PIN, session, ventes, clôture, export |
| Stock | `stock.html` + `js/stock/` | stock restant, Appro (achats), Bilan |
| Admin | `admin.html` + `js/admin/` | produits, utilisateurs, export complet, purge |

Chaque page HTML ne contient que la structure. Toute la logique est dans `js/`, un fichier par responsabilité, avec des commentaires qui expliquent chaque choix.

## Le code partagé (`js/`)

- `config.js` : adresse Supabase et clé publique (à un seul endroit)
- `api.js` : l'unique fonction qui parle à Supabase
- `utils.js` : formatage des montants et dates, échappement du HTML, messages
- `catalogue.js` : liste des produits actifs
- `stock-calculs.js` : le calcul du stock restant, partagé entre la caisse et la page Stock
- `theme.js` : mode clair / sombre

Les montants sont toujours en **centimes**. Le stock et les ventes retrouvent un produit **par son nom**.

## Base de données

`supabase_securite.sql` décrit tout l'état voulu de la base (colonnes, protections RLS, fonctions). Il se colle dans Supabase > SQL Editor et peut être relancé sans risque : il ne supprime ni ne modifie aucune donnée.

À lancer **avant** de mettre en ligne une version du code qui en dépend.

## Sécurité en deux lignes

- La clé publique est visible dans le navigateur : c'est normal. Ce sont les règles RLS qui protègent les données.
- Les PIN ne quittent jamais la base : la caisse les fait vérifier par le serveur (blocage 60 s après 5 erreurs), l'admin se connecte par e-mail + mot de passe.

## Déploiement

Pousser sur `main` déploie automatiquement. Pour tester une modification sans toucher au site en ligne, travailler sur une autre branche.
