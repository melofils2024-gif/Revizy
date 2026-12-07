-- MIGRATION_22_site_visits.sql
-- Visites du site, y compris les visiteurs non inscrits (anonymes).
-- À appliquer manuellement dans Supabase (SQL Editor).
--
-- Aucune donnée personnelle en clair : l'identifiant visiteur (cookie
-- aléatoire) et l'adresse IP sont stockés hachés (SHA-256 + sel serveur).
-- Aucun accès direct anon/authenticated : seul le serveur (clé service) lit
-- et écrit cette table.

create table if not exists public.site_visits (
  id bigserial primary key,
  visitor_hash text not null,
  ip_hash text,
  path text not null,
  referrer text,
  device text,
  browser text,
  country text,
  connecte boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists site_visits_created_at_idx
  on public.site_visits (created_at desc);
create index if not exists site_visits_visitor_idx
  on public.site_visits (visitor_hash, created_at desc);
create index if not exists site_visits_path_idx
  on public.site_visits (path);

alter table public.site_visits enable row level security;

drop policy if exists "site_visits_no_direct_access" on public.site_visits;
create policy "site_visits_no_direct_access"
  on public.site_visits
  for all
  to anon, authenticated
  using (false)
  with check (false);

-- Entretien (facultatif) : purge des visites de plus de 180 jours.
-- delete from public.site_visits where created_at < now() - interval '180 days';
