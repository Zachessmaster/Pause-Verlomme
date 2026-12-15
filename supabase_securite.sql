-- =====================================================================
-- Pause Verlomme — sécurisation Supabase
-- À coller dans Supabase > SQL Editor > Run.
-- Peut être relancé sans danger (idempotent).
--
-- Ce que ça fait :
--  1. Active le RLS sur les 5 tables (c'est ce que demande l'alerte).
--  2. La caisse et la page Stock (anon) gardent seulement les droits
--     dont elles ont besoin. L'Appro fonctionne comme avant.
--  3. Les PIN ne sont plus lisibles : la caisse passe par 2 fonctions.
--  4. L'admin passe par une vraie connexion (e-mail + mot de passe),
--     réservée aux comptes marqués "admin".
--  5. Ajoute la colonne sessions.cloturee : la clôture garde l'historique.
-- =====================================================================

begin;

-- 1. Colonne de clôture --------------------------------------------------
alter table public.sessions
  add column if not exists cloturee boolean not null default false;

-- 2. RLS activé partout --------------------------------------------------
alter table public.produits enable row level security;
alter table public.users    enable row level security;
alter table public.sessions enable row level security;
alter table public.ventes   enable row level security;
alter table public.stock    enable row level security;

-- 3. Les PIN ne sont plus accessibles directement ------------------------
revoke all on public.users from anon;

-- 4. Nettoyage des anciennes règles (pour pouvoir relancer le script) -----
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('produits', 'users', 'sessions', 'ventes', 'stock')
  loop
    execute format('drop policy if exists %I on %I.%I',
                   r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- 5. Qui est admin ? Un compte dont app_metadata.role = 'admin'.
--    (app_metadata ne peut pas être modifié par l'utilisateur lui-même,
--     donc même si les inscriptions sont ouvertes, personne ne peut s'auto-promouvoir.)
create or replace function public.est_admin()
returns boolean
language sql
stable
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;

revoke all on function public.est_admin() from public;
grant execute on function public.est_admin() to authenticated;

-- 6. Règles pour l'admin connecté : tout ----------------------------------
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

-- 7. Règles pour la caisse / page Stock (clé publique "anon") --------------
-- Produits : lecture seule
create policy anon_lecture on public.produits for select to anon using (true);

-- Stock (Appro + page Stock) : comme avant
create policy anon_lecture   on public.stock for select to anon using (true);
create policy anon_ajout     on public.stock for insert to anon with check (true);
create policy anon_modif     on public.stock for update to anon using (true) with check (true);
create policy anon_suppr     on public.stock for delete to anon using (true);

-- Sessions : lire, créer, mettre à jour (jamais supprimer)
create policy anon_lecture on public.sessions for select to anon using (true);
create policy anon_ajout   on public.sessions for insert to anon with check (true);
create policy anon_modif   on public.sessions for update to anon using (true) with check (true);

-- Ventes : lire, ajouter, et annuler seulement les ventes de moins de 24 h
create policy anon_lecture on public.ventes for select to anon using (true);
create policy anon_ajout   on public.ventes for insert to anon with check (true);
create policy anon_annule  on public.ventes for delete to anon
  using (created_at > now() - interval '24 hours');

-- Utilisateurs : aucune règle pour anon (les PIN restent privés)

-- 8. Fonctions pour la connexion par PIN de la caisse ----------------------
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

create or replace function public.verifier_pin(p_id bigint, p_pin text)
returns table (id bigint, nom text, emoji text, role text)
language sql
security definer
set search_path = public
as $$
  select u.id::bigint, u.nom::text, u.emoji::text, u.role::text
  from public.users u
  where u.actif and u.id = p_id and u.pin::text = p_pin
$$;

revoke all on function public.lister_utilisateurs()        from public;
revoke all on function public.verifier_pin(bigint, text)   from public;
grant execute on function public.lister_utilisateurs()      to anon, authenticated;
grant execute on function public.verifier_pin(bigint, text) to anon, authenticated;

commit;

-- =====================================================================
-- ÉTAPE À FAIRE UNE FOIS : donner le rôle admin à TON compte.
-- 1) Supabase > Authentication > Users > Add user > Create new user
--    (e-mail + mot de passe, coche "Auto Confirm User").
-- 2) Remplace l'e-mail ci-dessous par le tien et lance cette ligne :
--
-- update auth.users
--    set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
--  where email = 'TON_EMAIL@exemple.com';
--
-- 3) Recommandé : Authentication > Sign In / Providers > désactive
--    "Allow new users to sign up".
-- =====================================================================
