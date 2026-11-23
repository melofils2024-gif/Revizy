-- MIGRATION_20_admin_login_approvals.sql
-- Approbation explicite du propriétaire avant accès admin (2 admins autorisés).
-- À appliquer manuellement dans Supabase (action sensible, validée par le propriétaire).

create extension if not exists pgcrypto;

create table if not exists public.admin_login_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text not null,
  ip text,
  user_agent text,
  token_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by text,
  decision_ip text,
  details jsonb not null default '{}'::jsonb
);

create index if not exists admin_login_approvals_user_status_idx
  on public.admin_login_approvals (user_id, status, created_at desc);
create index if not exists admin_login_approvals_expires_idx
  on public.admin_login_approvals (expires_at);
create index if not exists admin_login_approvals_token_hash_idx
  on public.admin_login_approvals (token_hash);

alter table public.admin_login_approvals enable row level security;

-- Aucun accès direct client/anon/authenticated : accès uniquement via service role serveur.
drop policy if exists "admin_login_approvals_no_direct_access" on public.admin_login_approvals;
create policy "admin_login_approvals_no_direct_access"
  on public.admin_login_approvals
  for all
  to anon, authenticated
  using (false)
  with check (false);

comment on table public.admin_login_approvals is
  'Demandes d’approbation propriétaire pour connexion admin. Seul le serveur (service role) doit y accéder.';