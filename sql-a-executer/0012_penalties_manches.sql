-- TCK Chrono — pénalités pour tous les postes, réinitialisation de départ tracée, manches,
-- et données pour le mode spectateur.
-- À exécuter après 0011_slalom.sql. Ré-exécutable sans risque.
--
-- Accès :
--   • le coach (propriétaire de la séance) lit et écrit directement (RLS) ;
--   • un chronométreur invité (lien /t/JETON, sans compte) passe par des fonctions qui vérifient son jeton :
--     il peut ajouter / modifier / supprimer une pénalité QUEL QUE SOIT SON RÔLE, et réinitialiser
--     un départ s'il a le rôle « départ » ;
--   • les spectateurs et les athlètes (lien /s/CODE ou /v/CODE) lisent via public_session, sans rien écrire.

-- ───────────── Manches et mode de classement ─────────────
alter table public.sessions add column if not exists manches int check (manches between 1 and 20);
alter table public.sessions add column if not exists rank_mode text check (rank_mode in ('best', 'sum'));

-- ───────────── Pénalités ─────────────
create table if not exists public.penalties (
  id          uuid primary key,
  session_id  uuid not null references public.sessions(id) on delete cascade,
  athlete_id  text not null check (char_length(athlete_id) <= 64),
  manche      int not null check (manche between 1 and 20),
  seconds     numeric(6, 2) not null check (seconds between 0 and 9999),
  reason      text check (char_length(reason) <= 80),
  author      text not null check (char_length(author) <= 60),
  at          timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  timer_id    uuid references public.session_timers(id) on delete set null
);
create index if not exists penalties_session_idx on public.penalties (session_id);
alter table public.penalties enable row level security;

drop policy if exists "coach_manages_penalties" on public.penalties;
create policy "coach_manages_penalties" on public.penalties for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.coach_id = (select auth.uid())))
  with check (exists (select 1 from public.sessions s where s.id = session_id and s.coach_id = (select auth.uid())));
-- Les comptes connectés voient les séances (0007) : ils voient aussi leurs pénalités.
drop policy if exists "connected_read_penalties" on public.penalties;
create policy "connected_read_penalties" on public.penalties for select to authenticated using (true);
grant select, insert, update, delete on public.penalties to authenticated;

-- Pénalités d'une séance au format de l'app.
create or replace function public.session_penalties(p_session uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'athleteId', p.athlete_id, 'manche', p.manche, 'seconds', p.seconds, 'reason', p.reason,
    'author', p.author, 'at', extract(epoch from p.at) * 1000, 'updatedAt', extract(epoch from p.updated_at) * 1000,
    'deleted', p.deleted
  ) order by p.at), '[]'::jsonb)
  from public.penalties p where p.session_id = p_session
$$;
revoke all on function public.session_penalties(uuid) from public, anon, authenticated;

-- Chronométreur invité : ajouter / modifier / supprimer une pénalité (tous les rôles).
create or replace function public.timer_penalty(p_token text, p_pen jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare tm public.session_timers; sec numeric := (p_pen->>'seconds')::numeric; m int := (p_pen->>'manche')::int;
begin
  select * into tm from public.session_timers where token = p_token;
  if tm.id is null then raise exception 'Lien chronométreur invalide'; end if;
  if sec is null or sec < 0 or sec > 9999 then raise exception 'Pénalité invalide'; end if;
  if m is null or m < 1 or m > 20 then raise exception 'Manche invalide'; end if;
  insert into public.penalties (id, session_id, athlete_id, manche, seconds, reason, author, at, updated_at, deleted, timer_id)
  values (
    (p_pen->>'id')::uuid, tm.session_id, left(p_pen->>'athleteId', 64), m, sec,
    nullif(left(btrim(coalesce(p_pen->>'reason', '')), 80), ''),
    left(coalesce(nullif(btrim(p_pen->>'author'), ''), tm.name, 'Chronométreur'), 60),
    coalesce(to_timestamp((p_pen->>'at')::double precision / 1000), now()), now(),
    coalesce((p_pen->>'deleted')::boolean, false), tm.id
  )
  on conflict (id) do update
    -- L'auteur reste celui qui a créé la pénalité.
    set seconds = excluded.seconds, reason = excluded.reason, manche = excluded.manche, deleted = excluded.deleted,
        updated_at = now()
    -- Même séance seulement (un jeton ne touche pas une autre course).
    where public.penalties.session_id = tm.session_id;
  update public.session_timers set last_seen = now() where id = tm.id;
end
$$;
revoke all on function public.timer_penalty(text, jsonb) from public;
grant execute on function public.timer_penalty(text, jsonb) to anon, authenticated;

-- ───────────── Réinitialisation de départ (et autres annulations) : trace qui / quand ─────────────
create table if not exists public.tap_voids (
  session_id  uuid not null references public.sessions(id) on delete cascade,
  tap_id      text not null,
  voided      boolean not null default true,
  author      text not null check (char_length(author) <= 60),
  at          timestamptz not null default now(),
  primary key (session_id, tap_id)
);
alter table public.tap_voids enable row level security;
drop policy if exists "coach_reads_voids" on public.tap_voids;
create policy "coach_reads_voids" on public.tap_voids for select to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and s.coach_id = (select auth.uid())));
grant select on public.tap_voids to authenticated;

-- Chronométreur « départ » : réinitialiser un départ (faux départ, mauvais dossard…) de n'importe quel poste.
create or replace function public.timer_void(p_token text, p_tap_id text, p_voided boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare tm public.session_timers;
begin
  select * into tm from public.session_timers where token = p_token;
  if tm.id is null then raise exception 'Lien chronométreur invalide'; end if;
  if not ('start' = any (tm.roles)) then raise exception 'Ce chronométreur n''a pas le droit : départ'; end if;
  insert into public.tap_voids (session_id, tap_id, voided, author, at)
  values (tm.session_id, left(p_tap_id, 64), coalesce(p_voided, true), left(coalesce(tm.name, 'Chronométreur'), 60), now())
  on conflict (session_id, tap_id) do update set voided = excluded.voided, author = excluded.author, at = now();
  -- Ses propres taps : annulés aussi à la source.
  update public.remote_taps set voided = coalesce(p_voided, true), updated_at = now()
   where session_id = tm.session_id and id::text = p_tap_id;
  update public.session_timers set last_seen = now() where id = tm.id;
end
$$;
revoke all on function public.timer_void(text, text, boolean) from public;
grant execute on function public.timer_void(text, text, boolean) to anon, authenticated;

-- Taps fusionnés (coach + chronométreurs), annulations des chronométreurs appliquées, avec la trace.
create or replace function public.merged_taps(p_session uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with base as (
    select x as tap from public.sessions s, jsonb_array_elements(s.taps) x where s.id = p_session
    union all
    select jsonb_build_object(
      'id', r.id, 't', r.t, 'athleteId', r.athlete_id, 'kind', r.kind, 'voided', r.voided, 'by', coalesce(tm.name, 'Chronométreur')
    )
    from public.remote_taps r
    join public.session_timers tm on tm.id = r.timer_id
    join public.sessions s on s.id = r.session_id
    where r.session_id = p_session
      and not exists (select 1 from jsonb_array_elements(s.taps) x where x->>'id' = r.id::text)
  )
  select coalesce(jsonb_agg(
    case when v.tap_id is null then b.tap
         else b.tap || jsonb_build_object('voided', v.voided, 'voidedBy', v.author, 'voidedAt', extract(epoch from v.at) * 1000)
    end order by (b.tap->>'t')::double precision), '[]'::jsonb)
  from base b
  left join public.tap_voids v on v.session_id = p_session and v.tap_id = b.tap->>'id'
$$;
revoke all on function public.merged_taps(uuid) from public, anon, authenticated;

-- ───────────── Lecture : chronométreurs et spectateurs ─────────────
drop function if exists public.timer_session(text);
create function public.timer_session(p_token text)
returns table (
  code text, created_at timestamptz, ended_at timestamptz, splits int, athletes jsonb, taps jsonb,
  roles text[], timer_id uuid, timer_name text,
  manches int, rank_mode text, slalom jsonb, penalties jsonb, session_id uuid
)
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.session_timers set last_seen = now() where token = p_token;
  return query
    select s.code, s.created_at, s.ended_at, s.splits, s.athletes, public.merged_taps(s.id), tm.roles, tm.id, tm.name,
           s.manches, s.rank_mode, s.slalom, public.session_penalties(s.id), s.id
    from public.session_timers tm
    join public.sessions s on s.id = tm.session_id
    where tm.token = p_token;
end
$$;
revoke all on function public.timer_session(text) from public;
grant execute on function public.timer_session(text) to anon, authenticated;

drop function if exists public.public_session(text);
create function public.public_session(p_code text)
returns table (
  code text, created_at timestamptz, ended_at timestamptz, splits int, athletes jsonb, taps jsonb, updated_at timestamptz,
  title text, comment text, slalom jsonb, manches int, rank_mode text, penalties jsonb, mode text, general jsonb
)
language sql stable security definer set search_path = '' as $$
  select s.code, s.created_at, s.ended_at, s.splits, s.athletes, public.merged_taps(s.id), s.updated_at,
         s.title, s.comment, s.slalom, s.manches, s.rank_mode, public.session_penalties(s.id), s.mode, s.general
  from public.sessions s
  where s.code = upper(btrim(p_code))
$$;
revoke all on function public.public_session(text) from public;
grant execute on function public.public_session(text) to anon, authenticated;

-- ───────────── « Retrouve-toi » : nom de famille contenu dans le prénom (Martine MARTIN) ─────────────
create or replace function public.find_licensee(p_nom text, p_prenom text)
returns table (licence text, nom text, prenom text, club text, categorie text, embarcation text)
language plpgsql stable security definer set search_path = '' as $$
declare q text := public.compact(coalesce(p_prenom, '') || ' ' || coalesce(p_nom, ''));
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if char_length(btrim(coalesce(p_nom, ''))) < 2 or char_length(btrim(coalesce(p_prenom, ''))) < 2 then
    raise exception 'Indique ton nom de famille complet et au moins 2 lettres du prénom';
  end if;
  return query
    select l.licence, l.nom, l.prenom, l.club, l.categorie, l.embarcation
    from public.licensees l
    cross join lateral (select public.compact(l.nom) as n) c
    cross join lateral (select case
        when right(q, char_length(c.n)) = c.n then left(q, char_length(q) - char_length(c.n))
        when left(q, char_length(c.n)) = c.n then substr(q, char_length(c.n) + 1)
        else replace(q, c.n, '') end as rest) x
    where l.active
      and char_length(c.n) >= 2
      and position(c.n in q) > 0
      and char_length(x.rest) >= 2
      and public.compact(l.prenom) like x.rest || '%'
    order by l.prenom, l.club
    limit 5;
end
$$;
revoke all on function public.find_licensee(text, text) from public, anon;
grant execute on function public.find_licensee(text, text) to authenticated;

-- ───────────── Un lien chronométreur ne peut pas écraser un temps pris par le coach ─────────────
create or replace function public.timer_tap(p_token text, p_tap jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  tm   public.session_timers;
  ended timestamptz;
  k    text := p_tap->>'kind';
  t    double precision := (p_tap->>'t')::double precision;
begin
  select * into tm from public.session_timers where token = p_token;
  if tm.id is null then raise exception 'Lien chronométreur invalide'; end if;
  select ended_at into ended from public.sessions where id = tm.session_id;
  if ended is not null then raise exception 'Séance terminée'; end if;
  if not (k = any (tm.roles)) then raise exception 'Ce chronométreur n''a pas le droit : %', k; end if;
  if t is null or abs(t - extract(epoch from clock_timestamp()) * 1000) > 86400000 then raise exception 'Heure invalide'; end if;
  -- Tap du coach (pas de « by ») déjà dans la séance : intouchable depuis un lien chronométreur.
  if exists (select 1 from public.sessions s, jsonb_array_elements(s.taps) x
             where s.id = tm.session_id and x->>'id' = p_tap->>'id' and coalesce(x->>'by', '') = '') then
    raise exception 'Lien chronométreur invalide : ce temps appartient au coach';
  end if;

  insert into public.remote_taps (id, session_id, timer_id, t, athlete_id, kind, voided, updated_at)
  values ((p_tap->>'id')::uuid, tm.session_id, tm.id, t, p_tap->>'athleteId', k, coalesce((p_tap->>'voided')::boolean, false), now())
  on conflict (id) do update
    set athlete_id = excluded.athlete_id, kind = excluded.kind, voided = excluded.voided, updated_at = now()
    where public.remote_taps.timer_id = tm.id;
  update public.session_timers set last_seen = now() where id = tm.id;
end
$$;
revoke all on function public.timer_tap(text, jsonb) from public;
grant execute on function public.timer_tap(text, jsonb) to anon, authenticated;
