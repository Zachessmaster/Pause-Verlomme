-- Imitation minimale de Supabase
create role anon nologin; create role authenticated nologin;
create schema auth;
create or replace function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.jwt() to anon, authenticated;

create table public.produits (id serial primary key, nom text, emoji text, prix int, cat text, actif boolean default true, ordre int);
create table public.users    (id serial primary key, nom text, pin text, role text, emoji text, actif boolean default true);
create table public.sessions (id serial primary key, date date, periode text, caisse_initiale int, caisse_reelle int, total_ventes int, created_at timestamptz default now());
create table public.ventes   (id serial primary key, session_id int, produit text, emoji text, prix int, heure text, user_nom text, created_at timestamptz default now());
create table public.stock    (id serial primary key, produit text, depart int, qte_achat int, montant int, semaine text);
-- comme sur Supabase : droits par défaut aux rôles API
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

insert into produits(nom,emoji,prix,cat,ordre) values ('Eau','💧',50,'Boissons',1),('M&M''s','🍫',100,'Snacks',2);
insert into users(nom,pin,role,emoji) values ('Zach','4321','admin','👨‍💼'),('Daniel','1111','eleve','🎒'),('Inactif','9999','eleve','x');
update users set actif=false where nom='Inactif';
insert into sessions(date,periode,caisse_initiale,caisse_reelle,total_ventes) values (current_date,'matin',2000,0,0);
insert into ventes(session_id,produit,emoji,prix,heure,created_at) values (1,'Eau','💧',50,'10:00', now() - interval '5 days');
insert into stock(produit,depart,qte_achat,montant,semaine) values ('Eau',0,60,3739,'2026-W51');
