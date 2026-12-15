-- Island Settlers: run this once in Supabase > SQL Editor.

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  host uuid not null references auth.users(id) on delete cascade,
  status text not null default 'lobby',          -- lobby | playing | finished
  players jsonb not null default '[]'::jsonb,     -- [{uid, name}] in seat order
  max_players int not null default 4,
  state jsonb,                                    -- full game state once started
  version int not null default 0,
  chat jsonb not null default '[]'::jsonb,        -- [{uid, name, t, x}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.games enable row level security;

-- Players can read the games they are in. All writes go through the functions below.
drop policy if exists "players read their games" on public.games;
create policy "players read their games" on public.games for select to authenticated
  using (players @> jsonb_build_array(jsonb_build_object('uid', auth.uid())));

-- Live updates
do $$ begin
  alter publication supabase_realtime add table public.games;
exception when duplicate_object then null; end $$;

create or replace function public.display_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(u.raw_user_meta_data->>'name',''),
    nullif(u.raw_user_meta_data->>'full_name',''),
    nullif(u.raw_user_meta_data->>'user_name',''),
    split_part(coalesce(u.email,''),'@',1),
    'Guest')
  from auth.users u where u.id = auth.uid()
$$;

create or replace function public.create_game(p_max int default 4) returns public.games
language plpgsql security definer set search_path = public as $$
declare g public.games; c text; i int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  loop
    c := (select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random()*31)::int, 1), '') from generate_series(1,5));
    exit when not exists (select 1 from games where code = c);
    i := i + 1; if i > 20 then raise exception 'Could not make a room code'; end if;
  end loop;
  insert into games(code, host, players, max_players)
  values (c, auth.uid(), jsonb_build_array(jsonb_build_object('uid', auth.uid(), 'name', left(display_name(),20))), greatest(3, least(6, p_max)))
  returning * into g;
  return g;
end $$;

create or replace function public.join_game(p_code text) returns public.games
language plpgsql security definer set search_path = public as $$
declare g public.games;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from games where code = upper(trim(p_code)) for update;
  if not found then raise exception 'No game with that code'; end if;
  if g.players @> jsonb_build_array(jsonb_build_object('uid', auth.uid())) then return g; end if;
  if g.status <> 'lobby' then raise exception 'That game has already started'; end if;
  if jsonb_array_length(g.players) >= g.max_players then raise exception 'That game is full'; end if;
  update games set players = players || jsonb_build_array(jsonb_build_object('uid', auth.uid(), 'name', left(display_name(),20))),
    updated_at = now(), version = version + 1
  where id = g.id returning * into g;
  return g;
end $$;

create or replace function public.leave_game(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update games set players = (select coalesce(jsonb_agg(p),'[]'::jsonb) from jsonb_array_elements(players) p where p->>'uid' <> auth.uid()::text),
    version = version + 1, updated_at = now()
  where id = p_id and status = 'lobby' and host <> auth.uid();
  delete from games where id = p_id and status = 'lobby' and host = auth.uid();
end $$;

-- Host starts the game with the initial state.
create or replace function public.start_game(p_id uuid, p_state jsonb) returns public.games
language plpgsql security definer set search_path = public as $$
declare g public.games;
begin
  update games set state = p_state, status = 'playing', version = version + 1, updated_at = now()
  where id = p_id and host = auth.uid() and status = 'lobby' and jsonb_array_length(players) >= 3
  returning * into g;
  if not found then raise exception 'Only the host can start, with at least 3 players'; end if;
  return g;
end $$;

-- Any player saves a new state. Fails if someone else saved first (version mismatch).
create or replace function public.save_state(p_id uuid, p_version int, p_state jsonb, p_finished boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  update games set state = p_state, version = version + 1, updated_at = now(),
    status = case when p_finished then 'finished' else status end
  where id = p_id and version = p_version and status = 'playing'
    and players @> jsonb_build_array(jsonb_build_object('uid', auth.uid()))
  returning version into v;
  return v;  -- null means conflict: reload and try again
end $$;

-- Chat lives outside the game state so it never blocks a move.
create or replace function public.add_chat(p_id uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(trim(p_text)) = 0 then return; end if;
  update games set chat = (
      select coalesce(jsonb_agg(m order by n), '[]'::jsonb) from (
        select m, n from jsonb_array_elements(chat || jsonb_build_array(jsonb_build_object(
          'uid', auth.uid(), 'name', left(display_name(),20), 't', now(), 'x', left(p_text, 200))))
          with ordinality as a(m, n)
        order by n desc limit 100) last100),
    updated_at = now()
  where id = p_id and players @> jsonb_build_array(jsonb_build_object('uid', auth.uid()));
end $$;

-- Only signed-in players (guests count) may call these; display_name is internal only.
revoke execute on function public.create_game(int), public.join_game(text), public.leave_game(uuid), public.start_game(uuid, jsonb), public.save_state(uuid, int, jsonb, boolean), public.add_chat(uuid, text), public.display_name() from public, anon;
revoke execute on function public.display_name() from authenticated;
grant execute on function public.create_game(int), public.join_game(text), public.leave_game(uuid), public.start_game(uuid, jsonb), public.save_state(uuid, int, jsonb, boolean), public.add_chat(uuid, text) to authenticated;


-- Player profiles and game history: one row per finished game, one row per player in it.
create table if not exists public.game_results (
  game_id uuid primary key,
  code text not null,
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  duration_s int,
  expansion boolean not null default false,
  turns int not null default 0,
  winner_uid uuid,
  standings jsonb not null default '[]'::jsonb   -- [{uid, name, color, vp, place}] best first
);
create table if not exists public.player_results (
  game_id uuid not null references public.game_results(game_id) on delete cascade,
  uid uuid not null,
  seat int not null,
  name text not null,
  color text,
  vp int not null default 0,
  place int not null,
  won boolean not null default false,
  knights int not null default 0,
  longest_road boolean not null default false,
  strongest_army boolean not null default false,
  stats jsonb not null default '{}'::jsonb,       -- the per-player recap counters (p.s)
  finished_at timestamptz not null default now(),
  primary key (game_id, uid)
);
create index if not exists player_results_uid_idx on public.player_results(uid, finished_at desc);
create index if not exists game_results_winner_idx on public.game_results(winner_uid);
alter table public.game_results enable row level security;
alter table public.player_results enable row level security;
-- No policies: rows are written by the trigger below and read through player_history().

-- Turn a finished game's state into result rows. Safe to call twice.
create or replace function public.record_game_result(g public.games) returns void
language plpgsql security definer set search_path = public as $$
declare s jsonb := g.state; fin timestamptz; st timestamptz; pr jsonb;
begin
  if s is null or s->'win' is null or jsonb_typeof(s->'win') <> 'number' then return; end if;
  if jsonb_typeof(s->'seats') <> 'array' or jsonb_typeof(s->'P') <> 'array' then return; end if;
  fin := coalesce(to_timestamp((s->>'tEnd')::double precision / 1000), g.updated_at, now());
  st := case when s ? 't0' then to_timestamp((s->>'t0')::double precision / 1000) else g.created_at end;
  select coalesce(jsonb_agg(to_jsonb(r2)), '[]'::jsonb) into pr
  from (select r.*, rank() over (order by won desc, vp desc) as place from (
    select i - 1 as seat, s->'seats'->>(i - 1)::int as uid,
      left(coalesce(nullif(p->>'n',''), 'Player'), 40) as name, p->>'c' as color,
      coalesce((p->'cnt'->>'settle')::int,0) + 2*coalesce((p->'cnt'->>'city')::int,0)
        + case when (s->>'long')::int = i - 1 then 2 else 0 end
        + case when (s->>'army')::int = i - 1 then 2 else 0 end
        + (select count(*) from jsonb_array_elements(coalesce(p->'dev','[]'::jsonb)) d where d->>'t' = 'vp')::int as vp,
      (s->>'win')::int = i - 1 as won, coalesce((p->>'k')::int,0) as knights,
      (s->>'long')::int is not distinct from i - 1 as lr, (s->>'army')::int is not distinct from i - 1 as sa,
      coalesce(p->'s','{}'::jsonb) as stats
    from jsonb_array_elements(s->'P') with ordinality a(p, i)
    where s->'seats'->>(i - 1)::int is not null) r) r2;

  insert into game_results(game_id, code, started_at, finished_at, duration_s, expansion, turns, winner_uid, standings)
  select g.id, g.code, st, fin,
    case when s ? 't0' and s ? 'tEnd' then (((s->>'tEnd')::double precision - (s->>'t0')::double precision) / 1000)::int end,
    coalesce((s->>'big')::boolean, false),
    coalesce((select sum(v::int) from jsonb_each_text(coalesce(s->'stats','{}'::jsonb)) e(k, v)), 0),
    (select (x->>'uid')::uuid from jsonb_array_elements(pr) x where (x->>'won')::boolean limit 1),
    coalesce((select jsonb_agg(jsonb_build_object('uid', x->>'uid', 'name', x->>'name', 'color', x->>'color', 'vp', (x->>'vp')::int, 'place', (x->>'place')::int)
      order by (x->>'place')::int, (x->>'seat')::int) from jsonb_array_elements(pr) x), '[]'::jsonb)
  on conflict (game_id) do nothing;
  if not found then return; end if;

  insert into player_results(game_id, uid, seat, name, color, vp, place, won, knights, longest_road, strongest_army, stats, finished_at)
  select g.id, uid, seat, name, color, vp, place, won, knights, lr, sa, stats, fin
  from jsonb_to_recordset(pr) as x(uid uuid, seat int, name text, color text, vp int, place int, won boolean, knights int, lr boolean, sa boolean, stats jsonb)
  on conflict do nothing;
end $$;

create or replace function public.games_record_result() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'finished' or (new.state is not null and new.state->>'win' is not null) then
    if not exists (select 1 from game_results where game_id = new.id) then
      begin
        perform record_game_result(new);
      exception when others then
        raise warning 'record_game_result failed for %: %', new.id, sqlerrm;  -- never block a save
      end;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists games_record_result on public.games;
create trigger games_record_result after insert or update of status, state on public.games
  for each row execute function public.games_record_result();

-- A player's profile: their name, and every finished game they played (newest first).
create or replace function public.player_history(p_uid uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select coalesce(p_uid, auth.uid()) uid)
  select jsonb_build_object(
    'uid', (select uid from me),
    'me', (select uid from me) = auth.uid(),
    'name', coalesce(
      (select name from player_results where uid = (select uid from me) order by finished_at desc limit 1),
      case when p_uid is null or p_uid = auth.uid() then display_name() end),
    'since', (select created_at from auth.users where id = (select uid from me)),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.game_id, 'code', g.code, 'at', r.finished_at, 'dur', g.duration_s, 'exp', g.expansion,
        'turns', g.turns, 'seat', r.seat, 'vp', r.vp, 'place', r.place, 'won', r.won, 'k', r.knights,
        'lr', r.longest_road, 'sa', r.strongest_army, 's', r.stats, 'st', g.standings) order by r.finished_at desc)
      from (select * from player_results where uid = (select uid from me) order by finished_at desc limit 500) r
      join game_results g using (game_id)), '[]'::jsonb))
  where auth.uid() is not null
$$;

revoke execute on function public.record_game_result(public.games), public.games_record_result() from public, anon, authenticated;
revoke execute on function public.player_history(uuid) from public, anon;
grant execute on function public.player_history(uuid) to authenticated;
revoke all on public.game_results, public.player_results from anon;

-- Record any games that finished before this existed.
select public.record_game_result(g) from public.games g
where g.state->>'win' is not null and not exists (select 1 from public.game_results r where r.game_id = g.id);
