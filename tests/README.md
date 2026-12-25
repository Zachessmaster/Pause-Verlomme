# Tests

Deux jeux de tests, qui ne servent que pour le développement (ils ne sont pas publiés sur le site).

## Tests de la base (`tests/sql/`)

Vérifient `supabase_securite.sql` sur un vrai PostgreSQL local : ce que la clé publique peut / ne peut pas faire, le blocage du PIN, la remise à zéro du stock, le renommage d'un produit, et que le script peut être relancé sans erreur.

Il faut un PostgreSQL local (socket `/tmp/pgtest`, port 5544, base `t`). `reset_db.sh` recrée la base, `run_tests.sh` lance les vérifications.

## Tests de l'application (`tests/e2e/`)

Ouvrent les vraies pages dans Chromium (Playwright) avec une fausse base Supabase en mémoire qui applique les mêmes règles d'accès que le SQL.

```
pip install playwright && playwright install chromium
python3 -m http.server 8099        # à la racine du dépôt
python3 tests/e2e/test_e2e.py
```

`comparer_appro.py` rejoue les mêmes actions sur deux versions du site et vérifie que l'Appro, le Stock et le Bilan donnent exactement les mêmes écritures et les mêmes écrans.

Limite : la fausse base n'est pas Supabase. Le test final reste un essai réel.
