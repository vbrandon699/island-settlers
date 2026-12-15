-- Local test database that looks enough like Supabase to run schema.sql (see dev/pg-shim.mjs).
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to authenticated, anon;
create publication supabase_realtime;
grant usage on schema public to authenticated, anon;
alter default privileges in schema public grant all on tables to anon, authenticated;  -- like Supabase
insert into auth.users(id, raw_user_meta_data) select ('00000000-0000-0000-0000-00000000000' || i)::uuid, jsonb_build_object('name', (array['Ann','Bob','Cy','Dee','Eve','Finn'])[i]) from generate_series(1, 6) i;
