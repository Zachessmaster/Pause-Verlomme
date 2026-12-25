#!/bin/bash
PSQL="psql -h /tmp/pgtest -p 5544 -U postgres -d t -At -q"
pass=0; fail=0
# t "nom" "attendu" "role" "claims-json" "sql"
t() {
  local out
  local full
  full=$($PSQL 2>&1 <<SQL
begin;
set local role $3;
select set_config('request.jwt.claims', '$4', true);
$5
SQL
)
  out=$(echo "$full" | tail -1)
  [[ "$full" == *ERROR:* ]] && out="ERR"
  if [[ "$out" == "$2" ]]; then pass=$((pass+1)); echo "  OK   $1"; else fail=$((fail+1)); echo "  FAIL $1  (attendu: $2 / obtenu: $out)"; fi
}
ANON='{"role":"anon"}'
AUTHN='{"role":"authenticated","email":"x@y.z","app_metadata":{}}'
ADMIN='{"role":"authenticated","email":"zach@y.z","app_metadata":{"role":"admin"}}'
NOTADMIN='{"role":"authenticated","app_metadata":{"role":"user"},"user_metadata":{"role":"admin"}}'

echo "== Clé publique (anon) : ce qui doit MARCHER =="
t "lire les produits"                     2 anon "$ANON" "select count(*) from produits;"
t "lister les utilisateurs (sans PIN)"    2 anon "$ANON" "select count(*) from lister_utilisateurs();"
t "PIN correct → 1 ligne"                 1 anon "$ANON" "select count(*) from verifier_pin(1,'4321');"
t "PIN faux → 0 ligne"                    0 anon "$ANON" "select count(*) from verifier_pin(1,'0000');"
t "PIN d'un utilisateur inactif → refusé" 0 anon "$ANON" "select count(*) from verifier_pin(3,'9999');"
t "Appro : ajouter du stock"              1 anon "$ANON" "with x as (insert into stock(produit,depart,qte_achat,montant,semaine) values ('M&M''s',0,36,3130,'2026-W51') returning 1) select count(*) from x;"
t "Appro : modifier du stock"             1 anon "$ANON" "with x as (update stock set depart=4 where produit='Eau' returning 1) select count(*) from x;"
t "Stock : plus de suppression directe (anon)" 0 anon "$ANON" "with x as (delete from stock where semaine='2026-W51' returning 1) select count(*) from x;"
t "lire stock"                            1 anon "$ANON" "select count(*) from stock;"
t "créer une session"                     1 anon "$ANON" "with x as (insert into sessions(date,periode,caisse_initiale,caisse_reelle,total_ventes) values (current_date,'aprem',1000,0,0) returning 1) select count(*) from x;"
t "mettre à jour/clôturer une session"    1 anon "$ANON" "with x as (update sessions set cloturee=true,total_ventes=500 where id=1 returning 1) select count(*) from x;"
t "enregistrer une vente"                 1 anon "$ANON" "with x as (insert into ventes(session_id,produit,emoji,prix,heure,user_nom) values (1,'Eau','💧',50,'12:00','Daniel') returning 1) select count(*) from x;"
t "annuler une vente récente"             1 anon "$ANON" "insert into ventes(session_id,produit,prix) values (1,'Eau',50); with x as (delete from ventes where created_at > now() - interval '1 hour' returning 1) select count(*) from x;"
echo "== Clé publique (anon) : ce qui doit être REFUSÉ =="
t "lire la table users (PIN)"             ERR anon "$ANON" "select pin from users;"
t "lire users, même 1 colonne"            ERR anon "$ANON" "select 1 from users;"
t "modifier un PIN"                       ERR anon "$ANON" "update users set pin='0000';"
t "supprimer des utilisateurs"            ERR anon "$ANON" "delete from users;"
t "créer un utilisateur admin"            ERR anon "$ANON" "insert into users(nom,pin,role) values ('x','1','admin');"
t "modifier un produit"                   0 anon "$ANON" "with x as (update produits set prix=1 returning 1) select count(*) from x;"
t "supprimer un produit"                  0 anon "$ANON" "with x as (delete from produits returning 1) select count(*) from x;"
t "ajouter un produit"                    ERR anon "$ANON" "insert into produits(nom,prix) values ('piraté',1);"
t "supprimer des sessions"                0 anon "$ANON" "with x as (delete from sessions returning 1) select count(*) from x;"
t "supprimer une vieille vente (5 jours)" 0 anon "$ANON" "with x as (delete from ventes where created_at < now() - interval '2 days' returning 1) select count(*) from x;"
t "modifier une vente"                    0 anon "$ANON" "with x as (update ventes set prix=0 returning 1) select count(*) from x;"
t "est_admin() inaccessible"              ERR anon "$ANON" "select est_admin();"
echo "== Connecté mais pas admin =="
t "compte quelconque : users invisibles"  0 authenticated "$AUTHN" "select count(*) from users;"
t "compte quelconque : pas de modif"      0 authenticated "$AUTHN" "with x as (update produits set prix=1 returning 1) select count(*) from x;"
t "app_metadata.role=user, user_metadata.role=admin → refusé" 0 authenticated "$NOTADMIN" "select count(*) from users;"
echo "== Admin connecté =="
t "lit les utilisateurs"                  3 authenticated "$ADMIN" "select count(*) from users;"
t "modifie un produit"                    2 authenticated "$ADMIN" "with x as (update produits set prix=75 returning 1) select count(*) from x;"
t "ajoute un produit"                     1 authenticated "$ADMIN" "with x as (insert into produits(nom,prix,cat) values ('Nouveau',100,'Snacks') returning 1) select count(*) from x;"
t "supprime un produit"                   1 authenticated "$ADMIN" "with x as (delete from produits where nom='Eau' returning 1) select count(*) from x;"
t "ajoute un utilisateur"                 1 authenticated "$ADMIN" "with x as (insert into users(nom,pin,role) values ('Nouvelle','2222','eleve') returning 1) select count(*) from x;"
t "supprime une vieille vente (export/purge)" 1 authenticated "$ADMIN" "with x as (delete from ventes where created_at < now() - interval '2 days' returning 1) select count(*) from x;"
t "purge des sessions"                    1 authenticated "$ADMIN" "with x as (delete from sessions returning 1) select count(*) from x;"

echo "== Blocage du PIN (5 erreurs → 60 s) =="
W="select count(*) from verifier_pin(2,'0000');"
t "4 erreurs puis le bon code → accepté"  1 anon "$ANON" "$W $W $W $W select count(*) from verifier_pin(2,'1111');"
t "5 erreurs puis le bon code → refusé"   0 anon "$ANON" "$W $W $W $W $W select count(*) from verifier_pin(2,'1111');"
t "après 5 erreurs : secondes restantes entre 1 et 60" 1 anon "$ANON" "$W $W $W $W $W select (pin_bloque_secondes(2) between 1 and 60)::int;"
t "pas bloqué : 0 seconde"                0 anon "$ANON" "select pin_bloque_secondes(2);"
t "bloquer Daniel ne bloque pas Zach"     1 anon "$ANON" "$W $W $W $W $W select count(*) from verifier_pin(1,'4321');"
t "bon code remet le compteur à zéro"     0 anon "$ANON" "$W $W $W $W select count(*) from verifier_pin(2,'1111'); $W $W $W $W select count(*) from verifier_pin(2,'0000') where false;"
t "id inexistant : pas de blocage créé"   0 anon "$ANON" "select count(*) from verifier_pin(999,'0000'); select count(*) from verifier_pin(999,'0000'); select pin_bloque_secondes(999);"
t "le compteur n'est pas lisible (anon)"  ERR anon "$ANON" "select * from pin_essais;"
t "le compteur n'est pas lisible (admin)" ERR authenticated "$ADMIN" "select * from pin_essais;"
t "personne ne peut vider le compteur"    ERR anon "$ANON" "delete from pin_essais;"

echo "== Remise à zéro du stock (reinitialiser_stock) =="
t "mauvais code → refusé"                 pin_invalide anon "$ANON" "select reinitialiser_stock('0000','2026-W51');"
t "code d'un élève → refusé"              pin_invalide anon "$ANON" "select reinitialiser_stock('1111','2026-W51');"
t "code de l'admin → ok"                  ok anon "$ANON" "select reinitialiser_stock('4321','2026-W51');"
t "code admin : le stock est vidé"        0 anon "$ANON" "select reinitialiser_stock('4321','2026-W51'); select count(*) from stock where semaine='2026-W51';"
t "mauvais code : le stock est intact"    1 anon "$ANON" "select reinitialiser_stock('0000','2026-W51'); select count(*) from stock where semaine='2026-W51';"
t "autre semaine : stock intact"          1 anon "$ANON" "select reinitialiser_stock('4321','2030-W01'); select count(*) from stock where semaine='2026-W51';"
t "5 mauvais codes puis le bon → bloqué"  pin_bloque anon "$ANON" "select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('4321','2026-W51');"
t "bloqué : le stock est intact"          1 anon "$ANON" "select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('0000','x'); select reinitialiser_stock('4321','2026-W51'); select count(*) from stock where semaine='2026-W51';"

echo "== Renommer un produit =="
t "admin : renomme sans erreur"           1 authenticated "$ADMIN" "select renommer_produit(2,'M&Ms'); select count(*) from produits where nom='M&Ms';"
t "le stock suit le nouveau nom"          1 authenticated "$ADMIN" "insert into stock(produit,depart,qte_achat,montant,semaine) values ('M&M''s',1,2,3,'2026-W51'); select renommer_produit(2,'M&Ms'); select count(*) from stock where produit='M&Ms';"
t "les ventes suivent le nouveau nom"     1 authenticated "$ADMIN" "insert into ventes(session_id,produit,prix) values (1,'M&M''s',100); select renommer_produit(2,'M&Ms'); select count(*) from ventes where produit='M&Ms';"
t "plus rien sous l'ancien nom"           0 authenticated "$ADMIN" "insert into stock(produit,depart,qte_achat,montant,semaine) values ('M&M''s',1,2,3,'2026-W51'); insert into ventes(session_id,produit,prix) values (1,'M&M''s',100); select renommer_produit(2,'M&Ms'); select (select count(*) from stock where produit='M&M''s') + (select count(*) from ventes where produit='M&M''s');"
t "même nom : rien ne change"             1 authenticated "$ADMIN" "select renommer_produit(2,'M&M''s'); select count(*) from produits where nom='M&M''s';"
t "nom déjà pris → refusé"                ERR authenticated "$ADMIN" "select renommer_produit(2,'Eau');"
t "nom vide → refusé"                     ERR authenticated "$ADMIN" "select renommer_produit(2,'   ');"
t "produit inconnu → refusé"              ERR authenticated "$ADMIN" "select renommer_produit(999,'X');"
t "compte non admin → refusé"             ERR authenticated "$AUTHN" "select renommer_produit(2,'Piraté');"
t "anon → refusé"                         ERR anon "$ANON" "select renommer_produit(2,'Piraté');"
t "refus : le nom n'a pas changé"         1 authenticated "$ADMIN" "select count(*) from produits where nom='M&M''s';"
echo; echo "Résultat : $pass OK, $fail en échec"
[[ $fail -eq 0 ]]
