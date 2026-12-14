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
  values (c, auth.uid(), jsonb_build_array(jsonb_build_object('uid', auth.uid(), 'name', left(display_name(),20))), greatest(3, least(4, p_max)))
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
