-- ============================================================================
-- MIGRATION 23 — Index de performance (facultatif mais recommandé)
-- ----------------------------------------------------------------------------
-- À exécuter une seule fois dans le SQL Editor de Supabase.
-- Ces index accélèrent les requêtes réellement exécutées par le site et le
-- panneau admin : classement public, listes d'apprenants, déblocages,
-- épreuves et visites. Aucune donnée n'est modifiée.
--
-- Chaque index est créé seulement si sa table (et, pour profiles.points,
-- sa colonne) existe déjà : l'ordre d'application des migrations est libre.
-- ============================================================================

do $$
begin
  -- Classement public : profils clients triés par points.
  -- Nécessite la colonne points (voir migrations/schema_leaderboard.sql).
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'points'
  ) then
    execute 'create index if not exists idx_profiles_role_points on public.profiles (role, points desc)';
  end if;

  -- Espace élève / RLS : déblocages par utilisateur et par chapitre.
  if to_regclass('public.unlocked_chapters') is not null then
    execute 'create index if not exists idx_unlocked_chapters_user_chapter on public.unlocked_chapters (user_id, chapter_id)';
    execute 'create index if not exists idx_unlocked_chapters_unlocked_at on public.unlocked_chapters (unlocked_at desc)';
  end if;

  -- Panneau admin : achats d'épreuves et activité récente.
  if to_regclass('public.unlocked_epreuves') is not null then
    execute 'create index if not exists idx_unlocked_epreuves_user_epreuve on public.unlocked_epreuves (user_id, epreuve_id)';
    execute 'create index if not exists idx_unlocked_epreuves_created_at on public.unlocked_epreuves (created_at desc)';
  end if;

  -- Catalogue d'épreuves.
  if to_regclass('public.epreuves') is not null then
    execute 'create index if not exists idx_epreuves_created_at on public.epreuves (created_at desc)';
  end if;

  -- Abonnements actifs.
  if to_regclass('public.subscriptions') is not null then
    execute 'create index if not exists idx_subscriptions_user_expires on public.subscriptions (user_id, expires_at desc)';
  end if;

  -- Catalogue public : chapitres publiés d'un pays.
  if to_regclass('public.chapters') is not null then
    execute 'create index if not exists idx_chapters_pays_published on public.chapters (pays, published)';
  end if;

  -- Vue Visiteurs : 5 000 dernières visites, triées par date.
  if to_regclass('public.site_visits') is not null then
    execute 'create index if not exists idx_site_visits_created_at_desc on public.site_visits (created_at desc)';
  end if;
end $$;
