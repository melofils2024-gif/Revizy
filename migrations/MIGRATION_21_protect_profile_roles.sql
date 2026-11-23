-- MIGRATION_21_protect_profile_roles.sql
-- Empêche l'auto-escalade de privilèges via modification du champ role sur profiles.
-- À appliquer manuellement dans Supabase (action sensible, validée par le propriétaire).

-- 1) Fonction trigger: interdit le changement de role par un utilisateur non privilégié.
create or replace function public.protect_profile_role_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  -- Le service_role (backend serveur) peut effectuer les changements contrôlés.
  if jwt_role = 'service_role' then
    return new;
  end if;

  -- Pour tout autre contexte (anon/authenticated), le role ne doit pas changer.
  if new.role is distinct from old.role then
    raise exception 'Modification du rôle interdite';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_role_changes on public.profiles;
create trigger trg_protect_profile_role_changes
before update on public.profiles
for each row
execute function public.protect_profile_role_changes();

-- 2) Recommandation complémentaire RLS (à valider avant application):
-- Remplacer la policy profiles_update_own par une policy qui empêche aussi
-- le changement de role via WITH CHECK. Exemple:
--
-- drop policy if exists "profiles_update_own" on public.profiles;
-- create policy "profiles_update_own"
--   on public.profiles for update
--   using (auth.uid() = id)
--   with check (
--     auth.uid() = id
--     and role = (select p.role from public.profiles p where p.id = auth.uid())
--   );
--
-- ATTENTION: vérifier la compatibilité avec votre version Supabase/PostgREST
-- avant application en production. Tester sur un environnement de staging.

comment on function public.protect_profile_role_changes() is
  'Bloque les changements de role sur profiles hors service_role (défense anti-escalade).';