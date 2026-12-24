-- The Shape and the Empty Chair on vanilla Postgres. Plain-SQL twin of
-- supabase/tests/lines_and_guesses_test.sql.
--
-- Run after 20-grants.sql, so it also proves both tables stay RPC-only on a
-- project whose defaults hand every role everything.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.email, jsonb_build_object('display_name', u.name), now(), now()
  from (values
    ('f1000000-0000-4000-8000-000000000001'::uuid, 'ana@lines.test', 'Ana'),
    ('f1000000-0000-4000-8000-000000000002'::uuid, 'ben@lines.test', 'Ben'),
    ('f1000000-0000-4000-8000-000000000004'::uuid, 'dee@lines.test', 'Dee'),
    ('f1000000-0000-4000-8000-000000000005'::uuid, 'eve@lines.test', 'Eve')
  ) as u(id, email, name);
insert into public.titles (id, tmdb_id, media_type, name, year)
values ('f3000000-0000-4000-8000-000000000001', null, 'movie', 'Ronin', 1998);
insert into public.groups (id, name, owner_id)
values ('f2000000-0000-4000-8000-000000000001', 'Long Couch', 'f1000000-0000-4000-8000-000000000001');
insert into public.group_members (group_id, user_id, role, joined_at) values
  ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', 'member', now() - interval '9 days'),
  ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000004', 'member', now() - interval '9 days');
insert into public.reveal_sessions (id, group_id, title_id, created_by, rubric)
values ('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001',
        'f3000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001',
        '[{"key":"story","label":"Story","weight":30},{"key":"acting","label":"Acting","weight":20}]');

create function pg_temp.flat(v int) returns smallint[] language sql as
$$ select array_agg(v::smallint) from generate_series(1, 24) $$;
create function pg_temp.act(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"f1000000-0000-4000-8000-00000000000%s","role":"authenticated"}', n), true) $$;
grant execute on function pg_temp.flat(int), pg_temp.act(int) to authenticated;

-- PASS 1: RPC-only tables, anon shut out, the helper sealed.
do $$
begin
  if exists (
    select 1 from unnest(array['anon', 'authenticated']) r
      cross join unnest(array['public.round_lines', 'public.round_guesses']) t
      cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
     where has_table_privilege(r, t, p)) then
    raise exception 'FAIL 1: a client role holds a privilege on round_lines or round_guesses';
  end if;
  if exists (
    select 1 from unnest(array[
      'public.save_round_line(uuid, smallint[])', 'public.round_line_state(uuid)',
      'public.seal_round_guess(uuid, uuid, text, text)', 'public.round_guess_state(uuid)',
      'public.my_round_lines()', 'public.my_round_guesses()', 'public.empty_chairs(uuid)']) f
     where has_function_privilege('anon', f, 'EXECUTE'))
     or has_function_privilege('authenticated', 'public.empty_chairs(uuid)', 'EXECUTE') then
    raise exception 'FAIL 1: a function is exposed';
  end if;
  raise notice 'PASS 1: lines and guesses are RPC-only';
end $$;

-- PASS 2: while blind, your own line and nothing else.
set local role authenticated;
do $$
begin
  perform pg_temp.act(1);
  begin
    perform public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(50));
    raise exception 'FAIL 2: drew without a locked card';
  exception when raise_exception then
    if sqlerrm <> 'lock in your scores first' then raise; end if;
  end;
  insert into public.member_scores (session_id, member_id, scores, locked) values
    ('f4000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '{"story":8,"acting":9}', true);
  perform public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(70));
  perform pg_temp.act(2);
  insert into public.member_scores (session_id, member_id, scores, locked) values
    ('f4000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', '{"story":6,"acting":7}', true);
  if public.round_line_state('f4000000-0000-4000-8000-000000000001')
     <> '{"mine":null,"waiting":null,"lines":null}'::jsonb then
    raise exception 'FAIL 2: a blind round hints at another line';
  end if;
  if public.round_guess_state('f4000000-0000-4000-8000-000000000001')
     <> '{"chairs":[],"guesses":[],"from":[]}'::jsonb then
    raise exception 'FAIL 2: a blind round says something about guesses';
  end if;
  perform pg_temp.act(5);
  begin
    perform public.round_line_state('f4000000-0000-4000-8000-000000000001');
    raise exception 'FAIL 2: an outsider read the lines';
  exception when raise_exception then
    if sqlerrm <> 'that round is not in your groups' then raise; end if;
  end;
  raise notice 'PASS 2: blind means your own line only';
end $$;

-- PASS 3: after the reveal, card first, then line, then everyone's.
reset role;
update public.reveal_sessions set state = 'revealed', revealed_at = now()
 where id = 'f4000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
  perform pg_temp.act(4);
  if public.round_line_state('f4000000-0000-4000-8000-000000000001')
     <> '{"mine":null,"waiting":null,"lines":null}'::jsonb then
    raise exception 'FAIL 3: someone with no card was told about lines';
  end if;
  perform pg_temp.act(2);
  if public.round_line_state('f4000000-0000-4000-8000-000000000001')
     <> '{"mine":null,"waiting":1,"lines":null}'::jsonb then
    raise exception 'FAIL 3: a locked member who has not drawn should get a count only';
  end if;
  perform public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(20));
  if jsonb_array_length(public.round_line_state('f4000000-0000-4000-8000-000000000001') -> 'lines') <> 2 then
    raise exception 'FAIL 3: both lines should be open now';
  end if;
  begin
    perform public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(90));
    raise exception 'FAIL 3: redrew after seeing the others';
  exception when raise_exception then
    if sqlerrm <> 'your line is already in' then raise; end if;
  end;
  raise notice 'PASS 3: card, then line, then everyone''s; no second go';
end $$;

-- PASS 4: the sealed guess tells its subject who, and nothing else, until she scores.
do $$
declare r jsonb;
begin
  perform pg_temp.act(1);
  perform public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'lower');
  begin
    perform public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
      'f1000000-0000-4000-8000-000000000002', 'story', 'lower');
    raise exception 'FAIL 4: guessed about a card that is in';
  exception when raise_exception then
    if sqlerrm <> 'there is no empty chair to guess about' then raise; end if;
  end;
  perform pg_temp.act(2);
  if jsonb_array_length(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'guesses') <> 0 then
    raise exception 'FAIL 4: a bystander read a sealed guess';
  end if;
  perform pg_temp.act(4);
  r := public.round_guess_state('f4000000-0000-4000-8000-000000000001');
  if r <> '{"chairs":[],"guesses":[],"from":["f1000000-0000-4000-8000-000000000001"]}'::jsonb then
    raise exception 'FAIL 4: the guess leaked before she scored: %', r;
  end if;
  perform public.late_score_session('f4000000-0000-4000-8000-000000000001', '{"story":2,"acting":9}');
  if public.round_guess_state('f4000000-0000-4000-8000-000000000001') #>> '{guesses,0,side}' <> 'lower' then
    raise exception 'FAIL 4: the envelope did not open';
  end if;
  raise notice 'PASS 4: a guess stays sealed until its subject locks in';
end $$;

rollback;
