-- TCK Chrono — séances de slalom : nombre de portes et pénalités (2 s = touche, 50 s = porte manquée).
-- À exécuter après 0010_find_api.sql. Ré-exécutable sans risque.

alter table public.sessions add column if not exists slalom jsonb;

-- La page athlète (lien /s/CODE) reçoit aussi les pénalités, pour afficher les temps avec pénalités.
drop function if exists public.public_session(text);
create function public.public_session(p_code text)
returns table (code text, created_at timestamptz, ended_at timestamptz, splits int, athletes jsonb, taps jsonb, updated_at timestamptz, title text, comment text, slalom jsonb)
language sql stable security definer set search_path = '' as $$
  select s.code, s.created_at, s.ended_at, s.splits, s.athletes, public.merged_taps(s.id), s.updated_at, s.title, s.comment, s.slalom
  from public.sessions s
  where s.code = upper(btrim(p_code))
$$;
revoke all on function public.public_session(text) from public;
grant execute on function public.public_session(text) to anon, authenticated;
