-- =====================================================================
-- Pause Verlomme — base de données : sécurité et fonctions
-- À coller dans Supabase > SQL Editor > Run.
-- Peut être relancé autant de fois qu'on veut sans rien casser (idempotent).
-- Aucune donnée n'est supprimée ni modifiée par ce script.
--
-- Ce que je fais ici :
--  1. Je m'assure que les colonnes dont l'appli a besoin existent.
--  2. J'active le RLS (protection ligne par ligne) sur toutes les tables.
--  3. La caisse et la page Stock (clé publique « anon ») gardent seulement
--     les droits dont elles ont besoin.
--  4. Les codes PIN ne sont jamais lisibles : la caisse passe par des
--     fonctions qui les vérifient côté serveur, avec un blocage après
--     5 erreurs.
--  5. L'admin passe par une vraie connexion (e-mail + mot de passe),
--     réservée aux comptes marqués « admin ».
--  6. Deux opérations sensibles passent par des fonctions : renommer un
--     produit (sans perdre son stock) et remettre le stock à zéro.
-- =====================================================================

begin;

-- 1. Colonnes nécessaires -------------------------------------------------
-- sessions.cloturee : la clôture marque la session au lieu de supprimer les ventes
alter table public.sessions add column if not exists cloturee boolean not null default false;

-- ventes : qui a vendu, l'emoji du produit et l'heure (affichés dans le journal et l'export)
alter table public.ventes add column if not exists user_nom text;
alter table public.ventes add column if not exists emoji    text;
alter table public.ventes add column if not exists heure    text;

-- Compteur d'erreurs de PIN (utilisé seulement par les fonctions ci-dessous)
create table if not exists public.pin_essais (
  user_id       bigint primary key,
  echecs        integer not null default 0,
  bloque_jusqua timestamptz
);

-- 2. RLS activé partout ---------------------------------------------------
alter table public.produits   enable row level security;
alter table public.users      enable row level security;
alter table public.sessions   enable row level security;
alter table public.ventes     enable row level security;
alter table public.stock      enable row level security;
alter table public.pin_essais enable row level security;

-- 3. Rien d'autre que les fonctions ne touche aux PIN ni au compteur -------
revoke all on public.users      from anon;
revoke all on public.pin_essais from anon, authenticated;

-- 4. Je repars d'une base propre : j'efface les anciennes règles ------------
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('produits', 'users', 'sessions', 'ventes', 'stock', 'pin_essais')
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- 5. Qui est admin ? Un compte dont app_metadata.role = 'admin'.
--    (app_metadata ne peut pas être modifié par l'utilisateur lui-même :
--     même si les inscriptions étaient ouvertes, personne ne peut s'auto-promouvoir.)
create or replace function public.est_admin()
returns boolean
language sql
stable
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;

revoke all on function public.est_admin() from public;
grant execute on function public.est_admin() to authenticated;

-- 6. L'admin connecté peut tout faire --------------------------------------
create policy admin_tout on public.produits for all to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy admin_tout on public.users    for all to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy admin_tout on public.sessions for all to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy admin_tout on public.ventes   for all to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy admin_tout on public.stock    for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- 7. La caisse et la page Stock (clé publique « anon ») ---------------------
-- Produits : lecture seule
create policy anon_lecture on public.produits for select to anon using (true);

-- Stock (Appro + page Stock) : lire, ajouter, modifier.
-- PAS de suppression : la remise à zéro passe par reinitialiser_stock() (PIN vérifié).
create policy anon_lecture on public.stock for select to anon using (true);
create policy anon_ajout   on public.stock for insert to anon with check (true);
create policy anon_modif   on public.stock for update to anon using (true) with check (true);

-- Sessions : lire, créer, mettre à jour (jamais supprimer)
create policy anon_lecture on public.sessions for select to anon using (true);
create policy anon_ajout   on public.sessions for insert to anon with check (true);
create policy anon_modif   on public.sessions for update to anon using (true) with check (true);

-- Ventes : lire, ajouter, et annuler seulement les ventes de moins de 24 h
create policy anon_lecture on public.ventes for select to anon using (true);
create policy anon_ajout   on public.ventes for insert to anon with check (true);
create policy anon_annule  on public.ventes for delete to anon
  using (created_at > now() - interval '24 hours');

-- Utilisateurs et compteur d'essais : aucune règle pour anon (les PIN restent privés)

-- 8. Connexion par PIN ------------------------------------------------------
-- La liste affichée au login : jamais de PIN dedans.
create or replace function public.lister_utilisateurs()
returns table (id bigint, nom text, emoji text, role text)
language sql
security definer
set search_path = public
as $$
  select u.id::bigint, u.nom::text, u.emoji::text, u.role::text
  from public.users u
  where u.actif
  order by u.id
$$;

-- Vérifie un PIN. Renvoie la personne si le code est bon, RIEN sinon.
-- Après 5 erreurs de suite sur la même personne, elle est bloquée 60 secondes
-- (assez court pour ne pas gêner la cafétéria, assez long pour qu'on ne puisse
-- pas tester les 10 000 codes possibles).
create or replace function public.verifier_pin(p_id bigint, p_pin text)
returns table (id bigint, nom text, emoji text, role text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   record;
  v_bloque timestamptz;
begin
  -- Déjà bloqué ? Je ne réponds même pas.
  select e.bloque_jusqua into v_bloque from public.pin_essais e where e.user_id = p_id;
  if v_bloque is not null and v_bloque > now() then
    return;
  end if;

  select u.id::bigint as uid, u.nom::text as unom, u.emoji::text as uemoji, u.role::text as urole
    into v_user
    from public.users u
   where u.actif and u.id = p_id and u.pin::text = p_pin;

  if found then
    -- Bon code : j'oublie les erreurs passées
    delete from public.pin_essais e where e.user_id = p_id;
    return query select v_user.uid, v_user.unom, v_user.uemoji, v_user.urole;
  elsif exists (select 1 from public.users u where u.actif and u.id = p_id) then
    -- Mauvais code pour une vraie personne : j'ajoute une erreur, et je bloque à la 5e
    insert into public.pin_essais as e (user_id, echecs) values (p_id, 1)
    on conflict (user_id) do update
      set echecs        = case when e.echecs + 1 >= 5 then 0 else e.echecs + 1 end,
          bloque_jusqua = case when e.echecs + 1 >= 5 then now() + interval '60 seconds' else e.bloque_jusqua end;
  end if;
end
$$;

-- Combien de secondes reste-t-il avant de pouvoir réessayer ? (0 = pas bloqué)
create or replace function public.pin_bloque_secondes(p_id bigint)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select greatest(0, ceil(extract(epoch from (e.bloque_jusqua - now())))::integer)
       from public.pin_essais e where e.user_id = p_id),
    0)
$$;

-- 9. Remise à zéro du stock de la semaine, protégée par le PIN d'un gestionnaire.
-- Je teste le code contre chaque gestionnaire actif, via verifier_pin(), pour
-- que les erreurs comptent dans le blocage.
-- Je renvoie un texte (et non une erreur) : une erreur annulerait aussi le
-- comptage des essais ratés, et le blocage ne servirait à rien.
create or replace function public.reinitialiser_stock(p_pin text, p_semaine text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  for r in select u.id as uid from public.users u where u.actif and u.role = 'admin' order by u.id loop
    if exists (select 1 from public.verifier_pin(r.uid, p_pin)) then
      delete from public.stock where semaine = p_semaine;
      return 'ok';
    end if;
  end loop;

  if exists (select 1 from public.pin_essais e
               join public.users u on u.id = e.user_id
              where u.actif and u.role = 'admin' and e.bloque_jusqua > now()) then
    return 'pin_bloque';
  end if;
  return 'pin_invalide';
end
$$;

-- 10. Renommer un produit SANS perdre son stock ni son historique -----------
-- Le stock et les ventes retrouvent un produit par son nom : si on change le
-- nom seulement dans « produits », ils se détachent. Cette fonction change les
-- trois tables en une seule opération (tout passe, ou rien). Admin seulement.
create or replace function public.renommer_produit(p_id bigint, p_nom text)
returns void
language plpgsql
as $$
declare
  v_ancien text;
  v_nom    text := btrim(p_nom);
begin
  if not public.est_admin() then raise exception 'non_autorise'; end if;
  if v_nom = '' then raise exception 'nom_vide'; end if;

  select p.nom into v_ancien from public.produits p where p.id = p_id;
  if v_ancien is null then raise exception 'produit_introuvable'; end if;
  if v_ancien = v_nom then return; end if;
  if exists (select 1 from public.produits p where p.nom = v_nom and p.id <> p_id) then
    raise exception 'nom_deja_pris';
  end if;

  update public.produits set nom     = v_nom where id = p_id;
  update public.stock    set produit = v_nom where produit = v_ancien;
  update public.ventes   set produit = v_nom where produit = v_ancien;
end
$$;

-- 11. Qui a le droit d'appeler quoi ----------------------------------------
revoke all on function public.lister_utilisateurs()                from public;
revoke all on function public.verifier_pin(bigint, text)           from public;
revoke all on function public.pin_bloque_secondes(bigint)          from public;
revoke all on function public.reinitialiser_stock(text, text)      from public;
revoke all on function public.renommer_produit(bigint, text)       from public;

grant execute on function public.lister_utilisateurs()             to anon, authenticated;
grant execute on function public.verifier_pin(bigint, text)        to anon, authenticated;
grant execute on function public.pin_bloque_secondes(bigint)       to anon, authenticated;
grant execute on function public.reinitialiser_stock(text, text)   to anon, authenticated;
grant execute on function public.renommer_produit(bigint, text)    to authenticated;

-- Je dis à l'API de relire le schéma (sinon les nouvelles fonctions peuvent
-- rester invisibles quelques minutes).
notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- À FAIRE UNE SEULE FOIS (déjà fait) : donner le rôle admin à TON compte.
-- 1) Supabase > Authentication > Users > Add user > Create new user
--    (e-mail + mot de passe, coche « Auto Confirm User »).
-- 2) Remplace l'e-mail ci-dessous par le tien et lance cette ligne :
--
-- update auth.users
--    set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
--  where email = 'TON_EMAIL@exemple.com';
--
-- 3) Recommandé : Authentication > Sign In / Providers > désactive
--    « Allow new users to sign up ».
-- =====================================================================
