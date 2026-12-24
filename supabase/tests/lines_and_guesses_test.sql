-- The Shape (round_lines) and the Empty Chair (round_guesses).
-- Run with: npx supabase test db
--
-- Cast: Ana owns "Long Couch"; Ben, Cal and Dee are members; Eve is an
-- outsider; Fay joins after the reveal. Ana, Ben and Cal score "Ronin" and the
-- round is revealed; Dee missed the night and scores it later. Cal and Dee
-- have a block between them.

create extension if not exists pgtap with schema extensions;

begin;
select plan(57);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.email, jsonb_build_object('display_name', u.name), now(), now()
  from (values
    ('f1000000-0000-4000-8000-000000000001'::uuid, 'ana@lines.test', 'Ana'),
    ('f1000000-0000-4000-8000-000000000002'::uuid, 'ben@lines.test', 'Ben'),
    ('f1000000-0000-4000-8000-000000000003'::uuid, 'cal@lines.test', 'Cal'),
    ('f1000000-0000-4000-8000-000000000004'::uuid, 'dee@lines.test', 'Dee'),
    ('f1000000-0000-4000-8000-000000000005'::uuid, 'eve@lines.test', 'Eve'),
    ('f1000000-0000-4000-8000-000000000006'::uuid, 'fay@lines.test', 'Fay')
  ) as u(id, email, name);
insert into public.titles (id, tmdb_id, media_type, name, year)
values ('f3000000-0000-4000-8000-000000000001', null, 'movie', 'Ronin', 1998);
insert into public.groups (id, name, owner_id)
values ('f2000000-0000-4000-8000-000000000001', 'Long Couch', 'f1000000-0000-4000-8000-000000000001');
insert into public.group_members (group_id, user_id, role, joined_at)
select 'f2000000-0000-4000-8000-000000000001', id, 'member', now() - interval '30 days'
  from unnest(array['f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000003',
                    'f1000000-0000-4000-8000-000000000004']::uuid[]) id;
insert into public.user_blocks (blocker_id, blocked_id)
values ('f1000000-0000-4000-8000-000000000004', 'f1000000-0000-4000-8000-000000000003');
insert into public.reveal_sessions (id, group_id, title_id, created_by, rubric)
values ('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001',
        'f3000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001',
        '[{"key":"story","label":"Story","weight":30},{"key":"acting","label":"Acting","weight":20}]');

-- a line of 24 samples, all at one height
create function pg_temp.flat(v int) returns smallint[] language sql as
$$ select array_agg(v::smallint) from generate_series(1, 24) $$;
create function pg_temp.act(n int) returns void language sql as $$
  select set_config('request.jwt.claims',
    format('{"sub":"f1000000-0000-4000-8000-00000000000%s","role":"authenticated"}', n), true) $$;
grant execute on function pg_temp.flat(int), pg_temp.act(int) to authenticated, anon;

-- ======================= the tables are sealed ===================================
select is(
  (select count(*)::int from unnest(array['anon', 'authenticated']) r
     cross join unnest(array['public.round_lines', 'public.round_guesses']) t
     cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
    where has_table_privilege(r, t, p)),
  0, 'no client role holds anything on either table');
select is(
  (select count(*)::int from unnest(array[
     'public.save_round_line(uuid, smallint[])', 'public.round_line_state(uuid)',
     'public.seal_round_guess(uuid, uuid, text, text)', 'public.round_guess_state(uuid)',
     'public.my_round_lines()', 'public.my_round_guesses()', 'public.empty_chairs(uuid)']) f
    where has_function_privilege('anon', f, 'EXECUTE')),
  0, 'anon can call none of the functions');
select ok(not has_function_privilege('authenticated', 'public.empty_chairs(uuid)', 'EXECUTE'),
  'the eligibility helper is not an API');
select throws_ok($$insert into public.round_lines values ('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', '{}')$$, '23514', null, 'an empty line is refused');
select throws_ok($$insert into public.round_lines values ('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', (pg_temp.flat(50))[1:23])$$, '23514', null, '23 samples are refused');
select throws_ok($$insert into public.round_lines values ('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', pg_temp.flat(101))$$, '23514', null, '101 is refused');
select throws_ok($$insert into public.round_lines values ('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', pg_temp.flat(-1))$$, '23514', null, 'below zero is refused');
select throws_ok($$insert into public.round_lines values ('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', array_append((pg_temp.flat(50))[1:23], null))$$,
  '23514', null, 'a hole in the line is refused');

-- ======================= blind: your own line, and nothing else ===================
set local role authenticated;
select pg_temp.act(1);
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(50))$$,
  'P0001', 'lock in your scores first', 'no line before your card is locked');
insert into public.member_scores (session_id, member_id, scores, locked) values
  ('f4000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', '{"story":8,"acting":9}', true);
select lives_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(50))$$,
  'Ana draws once her card is locked');
select lives_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(70))$$,
  'and redraws while the round is blind');
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', array[1,2,3]::smallint[])$$,
  '23514', null, 'a short line is refused through the function too');

select pg_temp.act(2);
insert into public.member_scores (session_id, member_id, scores, locked) values
  ('f4000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', '{"story":6,"acting":7}', true);
select is(public.round_line_state('f4000000-0000-4000-8000-000000000001'),
  '{"mine":null,"waiting":null,"lines":null}'::jsonb,
  'THE ONE RULE: while blind Ben is not even told that Ana drew');
select lives_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(40))$$, 'Ben draws');
select is(public.round_line_state('f4000000-0000-4000-8000-000000000001') -> 'lines', 'null'::jsonb,
  'THE ONE RULE: having drawn, he still sees no other line while blind');
select is(public.round_line_state('f4000000-0000-4000-8000-000000000001') #>> '{mine,0}', '40', 'he reads his own back');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001'),
  '{"chairs":[],"guesses":[],"from":[]}'::jsonb, 'a blind round says nothing about guesses');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'higher')$$,
  'P0001', 'lock in your scores first', 'nobody guesses while the round is blind');

select pg_temp.act(3);
insert into public.member_scores (session_id, member_id, scores, locked) values
  ('f4000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000003', '{"story":3,"acting":7}', true);

select pg_temp.act(5);
select throws_ok($$select public.round_line_state('f4000000-0000-4000-8000-000000000001')$$,
  'P0001', 'that round is not in your groups', 'an outsider reads no lines');
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(50))$$,
  'P0001', 'that round is not in your groups', 'an outsider draws nothing');
select throws_ok($$select public.round_guess_state('f4000000-0000-4000-8000-000000000001')$$,
  'P0001', 'that round is not in your groups', 'an outsider reads no guesses');

-- ======================= the reveal ================================================
reset role;
update public.reveal_sessions set state = 'revealed', revealed_at = now()
 where id = 'f4000000-0000-4000-8000-000000000001';
insert into public.group_members (group_id, user_id, role, joined_at)
values ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000006', 'member', now() + interval '1 second');
set local role authenticated;

select pg_temp.act(4);
select is(public.round_line_state('f4000000-0000-4000-8000-000000000001'),
  '{"mine":null,"waiting":null,"lines":null}'::jsonb,
  'THE ONE RULE: Dee has not scored, so a revealed round still tells her nothing');
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(50))$$,
  'P0001', 'lock in your scores first', 'nor can she draw');

select pg_temp.act(3);
select is(public.round_line_state('f4000000-0000-4000-8000-000000000001'),
  '{"mine":null,"waiting":2,"lines":null}'::jsonb, 'Cal locked but did not draw: a count, and no line');
select lives_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(10))$$,
  'Cal draws after the reveal');
select is(jsonb_array_length(public.round_line_state('f4000000-0000-4000-8000-000000000001') -> 'lines'), 3,
  'and now sees all three');
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(90))$$,
  'P0001', 'your line is already in', 'no second go once you have seen the others');
select pg_temp.act(1);
select throws_ok($$select public.save_round_line('f4000000-0000-4000-8000-000000000001', pg_temp.flat(90))$$,
  'P0001', 'your line is already in', 'a line drawn while blind is final at the reveal');
select is(
  (select l ->> 'points' from jsonb_array_elements(
     public.round_line_state('f4000000-0000-4000-8000-000000000001') -> 'lines') l
    where l ->> 'member_id' = 'f1000000-0000-4000-8000-000000000001'),
  to_jsonb(pg_temp.flat(70))::text, 'the redraw is the line that counts');

-- ======================= the empty chair ============================================
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'chairs',
  '["f1000000-0000-4000-8000-000000000004"]'::jsonb, 'Ana may guess about Dee, and not about Fay, who joined later');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000001', 'story', 'higher')$$,
  'P0001', 'there is no empty chair to guess about', 'not about yourself');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000002', 'story', 'higher')$$,
  'P0001', 'there is no empty chair to guess about', 'not about someone whose card is in');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000006', 'story', 'higher')$$,
  'P0001', 'there is no empty chair to guess about', 'not about someone who was not in the group yet');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'humor', 'higher')$$,
  'P0001', 'pick a category from this round', 'only this round''s categories');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'sideways')$$,
  'P0001', 'pick higher or lower', 'only higher or lower');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', null)$$,
  'P0001', 'pick higher or lower', 'and not nothing');
select lives_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'lower')$$, 'Ana seals a guess');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'acting', 'higher')$$,
  'P0001', 'your guess is already sealed', 'one guess, no edits');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') #>> '{guesses,0,open}', 'false',
  'she reads her own back, still sealed');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'chairs', '[]'::jsonb,
  'and is not asked again');

select pg_temp.act(3);
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'chairs', '[]'::jsonb,
  'a blocked pair is never offered to each other');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'lower')$$,
  'P0001', 'there is no empty chair to guess about', 'and the refusal does not mention the block');
select pg_temp.act(2);
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'guesses', '[]'::jsonb,
  'Ben is not shown Ana''s sealed guess');

select pg_temp.act(4);
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001'),
  '{"chairs":[],"guesses":[],"from":["f1000000-0000-4000-8000-000000000001"]}'::jsonb,
  'THE ONE RULE: before she scores, Dee learns who left a guess and nothing in it');
select throws_ok($$select * from public.round_guesses$$, '42501', null, 'and cannot read the table');
select lives_ok($$select public.late_score_session('f4000000-0000-4000-8000-000000000001', '{"story":2,"acting":9}')$$,
  'Dee scores it late');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') #>> '{guesses,0,side}', 'lower',
  'the envelope opens for her');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') #>> '{guesses,0,open}', 'true', 'marked open');
select pg_temp.act(2);
select is(jsonb_array_length(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'guesses'), 1,
  'and for the rest of the table');
select throws_ok($$select public.seal_round_guess('f4000000-0000-4000-8000-000000000001',
    'f1000000-0000-4000-8000-000000000004', 'story', 'lower')$$,
  'P0001', 'there is no empty chair to guess about', 'too late to guess once her card is in');

-- ======================= your history, leaving, and the week ========================
select pg_temp.act(1);
select is((select count(*)::int from public.my_round_lines()), 1, 'Ana exports her line');
select is((select count(*)::int from public.my_round_guesses()), 1, 'and her guess');
select pg_temp.act(4);
select is((select count(*)::int from public.my_round_guesses()), 0, 'a guess about you is not in your export');

reset role;
delete from public.group_members where group_id = 'f2000000-0000-4000-8000-000000000001'
   and user_id = 'f1000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.act(2);
select is(jsonb_array_length(public.round_line_state('f4000000-0000-4000-8000-000000000001') -> 'lines'), 2,
  'a former member''s line leaves the picture');
select is(public.round_guess_state('f4000000-0000-4000-8000-000000000001') -> 'guesses', '[]'::jsonb,
  'and so does their guess');

reset role;
delete from public.member_scores where session_id = 'f4000000-0000-4000-8000-000000000001'
   and member_id = 'f1000000-0000-4000-8000-000000000004';
update public.reveal_sessions set revealed_at = now() - interval '7 days 1 minute'
 where id = 'f4000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.empty_chairs('f4000000-0000-4000-8000-000000000001')), 0,
  'after a week the chair is put away');
delete from public.profiles where id = 'f1000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.round_lines where member_id = 'f1000000-0000-4000-8000-000000000002'), 0,
  'deleting an account takes the line with it');

select * from finish();
rollback;
