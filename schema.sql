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

-- ===================== Private hands =====================
-- Resource cards, development cards, the deck order and private log lines live in game_secrets,
-- which no player can read. games.state only holds what everyone may see (card counts, not cards).
-- Each player gets their own view from game_view / save_state, with only their own hand filled in.
create table if not exists public.game_secrets (
  game_id uuid primary key references public.games(id) on delete cascade,
  hands jsonb not null default '{}'::jsonb,   -- {uid: {res:{wood..ore}, dev:[{t,f}]}}
  deck jsonb not null default '[]'::jsonb,    -- development cards, drawn from the end
  plog jsonb not null default '{}'::jsonb     -- private log lines {key: html}, shown only to their seat
);
alter table public.game_secrets enable row level security;  -- no policies: only the functions below can touch it
revoke all on public.game_secrets from public, anon, authenticated;

create or replace function public._view(g public.games) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.game_secrets; st jsonb := g.state; me text := auth.uid()::text; seats jsonb; myi int; ps jsonb := '[]'::jsonb; p jsonb; i int;
begin
  if st is null then return to_jsonb(g); end if;
  select * into s from game_secrets where game_id = g.id;
  if not found then return to_jsonb(g); end if;
  seats := st->'seats';
  select (o - 1)::int into myi from jsonb_array_elements_text(seats) with ordinality a(u, o) where u = me;
  for i in 0 .. jsonb_array_length(st->'P') - 1 loop
    p := st->'P'->i;
    if seats->>i = me then p := p || jsonb_build_object('res', s.hands->me->'res', 'dev', s.hands->me->'dev');
    elsif g.status <> 'finished' then
      p := p || jsonb_build_object('dev', coalesce((select jsonb_agg('{"t":"?"}'::jsonb) from generate_series(1, coalesce((p->>'nd')::int, 0))), '[]'::jsonb));
    end if;
    ps := ps || jsonb_build_array(p);
  end loop;
  st := st || jsonb_build_object('P', ps);
  if g.status <> 'finished' then
    st := st || jsonb_build_object('deck', coalesce((select jsonb_agg(to_jsonb('?'::text)) from generate_series(1, coalesce((st->>'dk')::int, 0))), '[]'::jsonb));
  end if;
  st := st || jsonb_build_object('log', coalesce((select jsonb_agg(case when jsonb_typeof(x) = 'object' and (x->>'p')::int = myi
      then x || jsonb_build_object('x', s.plog->(x->>'k')) else x end order by o)
    from jsonb_array_elements(st->'log') with ordinality a(x, o)), '[]'::jsonb));
  return to_jsonb(g) || jsonb_build_object('state', st);
end $$;

-- Splits a full game state into its public part (stored in games.state) and secrets, then saves both.
create or replace function public._store(p_id uuid, st jsonb, h jsonb, dk jsonb, pl jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare seats jsonb := st->'seats'; n int := jsonb_array_length(st->'P'); i int; t int; p jsonb; r jsonb; c jsonb; ps jsonb := '[]'::jsonb;
  lg jsonb := '[]'::jsonb; npl jsonb := '{}'::jsonb; x jsonb; k text; fin boolean; cb jsonb := '[]'::jsonb; vpn int;
begin
  -- private log lines: keep the text in secrets, leave a keyed placeholder in the shared log
  for x in select a.x from jsonb_array_elements(coalesce(st->'log', '[]'::jsonb)) with ordinality a(x, o) order by o loop
    if jsonb_typeof(x) = 'object' then
      k := coalesce(x->>'k', substr(md5(random()::text || clock_timestamp()::text), 1, 12));
      npl := npl || jsonb_build_object(k, coalesce(pl->k, x->'x', '""'::jsonb));
      x := jsonb_build_object('p', x->'p', 'k', k);
    end if;
    lg := lg || jsonb_build_array(x);
  end loop;
  st := st || jsonb_build_object('log', lg);
  -- a hidden victory point card can win the game for the current player
  t := (st->>'t')::int;
  if jsonb_typeof(st->'win') is distinct from 'number' and coalesce(st->>'phase', '') not in ('sbp', 'order', 'setup') then
    p := st->'P'->t;
    vpn := (p->'cnt'->>'settle')::int + 2 * (p->'cnt'->>'city')::int
      + case when (st->>'long')::int = t then 2 else 0 end + case when (st->>'army')::int = t then 2 else 0 end
      + (select count(*) from jsonb_array_elements(h->(seats->>t)->'dev') d where d->>'t' = 'vp');
    if vpn >= 10 then st := st || jsonb_build_object('win', t, 'tEnd', (extract(epoch from now()) * 1000)::bigint); end if;
  end if;
  fin := jsonb_typeof(st->'win') = 'number';
  for i in 0 .. n - 1 loop
    p := st->'P'->i; r := h->(seats->>i)->'res'; c := p->'cnt';
    -- expansion only: whether this player could build anything (used to skip them in the special building phase)
    cb := cb || to_jsonb(
      ((r->>'wood')::int >= 1 and (r->>'brick')::int >= 1 and (c->>'road')::int < 15)
      or ((r->>'wood')::int >= 1 and (r->>'brick')::int >= 1 and (r->>'sheep')::int >= 1 and (r->>'wheat')::int >= 1 and (c->>'settle')::int < 5)
      or ((r->>'wheat')::int >= 2 and (r->>'ore')::int >= 3 and (c->>'settle')::int > 0 and (c->>'city')::int < 4)
      or ((r->>'sheep')::int >= 1 and (r->>'wheat')::int >= 1 and (r->>'ore')::int >= 1 and jsonb_array_length(dk) > 0));
    p := p || jsonb_build_object('nr', (r->>'wood')::int + (r->>'brick')::int + (r->>'sheep')::int + (r->>'wheat')::int + (r->>'ore')::int,
      'nd', jsonb_array_length(h->(seats->>i)->'dev'),
      'res', case when fin then r else '{"wood":0,"brick":0,"sheep":0,"wheat":0,"ore":0}'::jsonb end,
      'dev', case when fin then h->(seats->>i)->'dev' else '[]'::jsonb end);
    ps := ps || jsonb_build_array(p);
  end loop;
  st := st || jsonb_build_object('P', ps, 'dk', jsonb_array_length(dk), 'deck', case when fin then dk else '[]'::jsonb end);
  if coalesce((st->>'big')::boolean, false) then st := st || jsonb_build_object('cb', cb); else st := st - 'cb'; end if;
  update games set state = st, version = version + 1, updated_at = now(),
    status = case when fin then 'finished' else 'playing' end where id = p_id;
  insert into game_secrets(game_id, hands, deck, plog) values (p_id, h, dk, npl)
  on conflict (game_id) do update set hands = excluded.hands, deck = excluded.deck, plog = excluded.plog;
end $$;

-- Host starts the game with the initial board. The server shuffles the deck again so nobody knows its order.
drop function if exists public.start_game(uuid, jsonb);
create or replace function public.start_game(p_id uuid, p_state jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g public.games; h jsonb := '{}'::jsonb; u text;
begin
  select * into g from games where id = p_id and host = auth.uid() and status = 'lobby' and jsonb_array_length(players) >= 3 for update;
  if not found then raise exception 'Only the host can start, with at least 3 players'; end if;
  if (select count(*) from jsonb_array_elements_text(p_state->'seats') s(u) where g.players @> jsonb_build_array(jsonb_build_object('uid', s.u)))
     <> jsonb_array_length(g.players) or jsonb_array_length(p_state->'seats') <> jsonb_array_length(g.players) then
    raise exception 'Seats do not match the players in the room'; end if;
  for u in select * from jsonb_array_elements_text(p_state->'seats') loop
    h := h || jsonb_build_object(u, jsonb_build_object('res', '{"wood":0,"brick":0,"sheep":0,"wheat":0,"ore":0}'::jsonb, 'dev', '[]'::jsonb));
  end loop;
  perform _store(p_id, p_state || jsonb_build_object('win', null),
    h, coalesce((select jsonb_agg(d order by random()) from jsonb_array_elements(p_state->'deck') d), '[]'::jsonb), '{}'::jsonb);
  select * into g from games where id = p_id;
  return _view(g);
end $$;

-- A player saves their move: the new shared state, how each hand changed (p_delta: {uid: {wood: +1, ...}}),
-- and moves only the server may resolve (p_ops): buy, play a card, clear new-card flags, steal, monopoly,
-- and a timed-out player's random discard. When the turn timer finishes an idle player's turn from another
-- player's page, clr and steal name that player in "u".
-- Returns the caller's view, or null if someone else saved first (reload and try again).
drop function if exists public.save_state(uuid, int, jsonb, boolean);
create or replace function public.save_state(p_id uuid, p_version int, p_state jsonb, p_delta jsonb default '{}'::jsonb, p_ops jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.games; s public.game_secrets; st jsonb := p_state; h jsonb; dk jsonb; pl jsonb; me text := auth.uid()::text;
  k text; d jsonb; r text; n int; tot int; i int; myi int; v text; op jsonb; who text; wi int; em jsonb := '{"wood":"🌲","brick":"🧱","sheep":"🐑","wheat":"🌾","ore":"⛰️"}';
begin
  select * into g from games where id = p_id for update;
  if not found or g.version <> p_version or g.status <> 'playing'
     or not g.players @> jsonb_build_array(jsonb_build_object('uid', auth.uid())) then return null; end if;
  select * into s from game_secrets where game_id = p_id for update;
  h := s.hands; dk := s.deck; pl := s.plog;
  if (st->'seats') is distinct from (g.state->'seats') and g.state->>'phase' <> 'order' then return null; end if;
  for k, d in select * from jsonb_each(coalesce(p_delta, '{}'::jsonb)) loop
    if not h ? k then return null; end if;
    foreach r in array array['wood','brick','sheep','wheat','ore'] loop
      n := (h->k->'res'->>r)::int + coalesce((d->>r)::int, 0);
      if n < 0 then return null; end if;   -- that hand changed meanwhile: reload
      h := jsonb_set(h, array[k, 'res', r], to_jsonb(n));
    end loop;
  end loop;
  select (o - 1)::int into myi from jsonb_array_elements_text(st->'seats') with ordinality a(u, o) where u = me;
  for op in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    if op ? 'buy' then
      if jsonb_array_length(dk) = 0 then return null; end if;
      h := jsonb_set(h, array[me, 'dev'], (h->me->'dev') || jsonb_build_array(jsonb_build_object('t', dk->-1, 'f', 1)));
      dk := dk - (-1);
    elsif op ? 'play' then
      select (o - 1)::int into i from jsonb_array_elements(h->me->'dev') with ordinality a(x, o)
        where x->>'t' = op->>'play' and coalesce((x->>'f')::int, 0) = 0 order by o limit 1;
      if i is null then return null; end if;
      h := jsonb_set(h, array[me, 'dev'], (h->me->'dev') - i);
    elsif op ? 'clr' then
      who := coalesce(op->>'u', me);
      if not h ? who then return null; end if;
      h := jsonb_set(h, array[who, 'dev'], coalesce((select jsonb_agg(x || '{"f":0}'::jsonb order by o) from jsonb_array_elements(h->who->'dev') with ordinality a(x, o)), '[]'::jsonb));
    elsif op ? 'disc' then
      -- a timed-out player discards n random cards to the bank
      v := op->>'disc'; n := least(coalesce((op->>'n')::int, 0), 20);
      if not h ? v then return null; end if;
      for i in 1 .. n loop
        select e.key into r from jsonb_each_text(h->v->'res') e, generate_series(1, e.value::int) order by random() limit 1;
        exit when r is null;
        h := jsonb_set(h, array[v, 'res', r], to_jsonb((h->v->'res'->>r)::int - 1));
        st := jsonb_set(st, array['bank', r], to_jsonb(coalesce((st->'bank'->>r)::int, 0) + 1));
      end loop;
    elsif op ? 'steal' then
      v := op->>'steal'; who := coalesce(op->>'u', me);
      select (o - 1)::int into wi from jsonb_array_elements_text(st->'seats') with ordinality a(u, o) where u = who;
      if not h ? v or not h ? who or v = who then return null; end if;
      select e.key into r from jsonb_each_text(h->v->'res') e, generate_series(1, e.value::int) order by random() limit 1;
      if r is not null then
        h := jsonb_set(h, array[v, 'res', r], to_jsonb((h->v->'res'->>r)::int - 1));
        h := jsonb_set(h, array[who, 'res', r], to_jsonb((h->who->'res'->>r)::int + 1));
      end if;
      -- fill in the stealer's private log line (the client wrote it with a {{r}} placeholder); only the stealer sees it
      st := st || jsonb_build_object('log', (select jsonb_agg(case when jsonb_typeof(x) = 'object' and x->>'k' = op->>'k'
          then x || jsonb_build_object('p', wi, 'x', replace(coalesce(x->>'x', ''), '{{r}}', coalesce((em->>r) || ' ' || r, 'nothing')))
          else x end order by o) from jsonb_array_elements(st->'log') with ordinality a(x, o)));
    elsif op ? 'mono' then
      r := op->>'mono'; tot := 0;
      if not em ? r then return null; end if;
      for i in 0 .. jsonb_array_length(st->'seats') - 1 loop
        v := st->'seats'->>i;
        if v = me then continue; end if;
        n := (h->v->'res'->>r)::int; tot := tot + n;
        h := jsonb_set(h, array[v, 'res', r], '0'::jsonb);
        st := jsonb_set(st, array['P', i::text, 's'], coalesce(st->'P'->i->'s', '{}'::jsonb)
          || jsonb_build_object('monoLost', coalesce((st->'P'->i->'s'->>'monoLost')::int, 0) + n));
      end loop;
      h := jsonb_set(h, array[me, 'res', r], to_jsonb((h->me->'res'->>r)::int + tot));
      st := jsonb_set(st, array['P', myi::text, 's'], coalesce(st->'P'->myi->'s', '{}'::jsonb)
        || jsonb_build_object('monoN', coalesce((st->'P'->myi->'s'->>'monoN')::int, 0) + tot));
      st := st || jsonb_build_object('log', (select jsonb_agg(case when jsonb_typeof(x) = 'string'
          then to_jsonb(replace(x #>> '{}', '{{mono}}', tot::text)) else x end order by o) from jsonb_array_elements(st->'log') with ordinality a(x, o)));
    end if;
  end loop;
  if jsonb_array_length(coalesce(st->'deck', '[]'::jsonb)) <> jsonb_array_length(dk) then return null; end if;
  perform _store(p_id, st, h, dk, pl);
  select * into g from games where id = p_id;
  return _view(g);
end $$;

-- The caller's view of a game by room code (null if they are not in it).
create or replace function public.game_view(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g public.games;
begin
  select * into g from games where code = upper(trim(p_code)) and players @> jsonb_build_array(jsonb_build_object('uid', auth.uid()));
  if not found then return null; end if;
  return _view(g);
end $$;

-- Games that started before private hands: move their hands and deck into game_secrets.
do $$ declare g record; h jsonb; i int; begin
  for g in select * from games where state is not null and not exists (select 1 from game_secrets s where s.game_id = games.id) loop
    h := '{}'::jsonb;
    for i in 0 .. jsonb_array_length(g.state->'P') - 1 loop
      h := h || jsonb_build_object(g.state->'seats'->>i, jsonb_build_object('res', g.state->'P'->i->'res', 'dev', coalesce(g.state->'P'->i->'dev', '[]'::jsonb)));
    end loop;
    perform _store(g.id, g.state, h, coalesce(g.state->'deck', '[]'::jsonb), '{}'::jsonb);
  end loop;
end $$;

revoke execute on function public._view(public.games), public._store(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;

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
revoke execute on function public.create_game(int), public.join_game(text), public.leave_game(uuid), public.start_game(uuid, jsonb), public.save_state(uuid, int, jsonb, jsonb, jsonb), public.game_view(text), public.add_chat(uuid, text), public.display_name() from public, anon;
revoke execute on function public.display_name() from authenticated;
grant execute on function public.create_game(int), public.join_game(text), public.leave_game(uuid), public.start_game(uuid, jsonb), public.save_state(uuid, int, jsonb, jsonb, jsonb), public.game_view(text), public.add_chat(uuid, text) to authenticated;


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
