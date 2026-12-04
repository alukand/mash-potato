-- Who may drop the Reveal (20261203120000_reveal_when_all_in).
--
-- The owner or the starter can always reveal once the quorum is met. Anyone
-- else can reveal ONLY when every card the round is open to has locked, and
-- only with a locked card of their own in a group they still belong to.
-- Cast: Ana (owner), Ben, Cara, Dan (members), Eve (outsider).

create extension if not exists pgtap with schema extensions;

begin;
select plan(16);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ana@test.dev', '{"display_name":"Ana"}', now(), now()),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'ben@test.dev', '{"display_name":"Ben"}', now(), now()),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'cara@test.dev', '{"display_name":"Cara"}', now(), now()),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'dan@test.dev', '{"display_name":"Dan"}', now(), now()),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'eve@test.dev', '{"display_name":"Eve"}', now(), now());

insert into public.titles (id, tmdb_id, media_type, name, year)
values ('77777777-7777-7777-7777-777777777777', null, 'movie', 'Fixture Film', 2024);

set local role authenticated;
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';

insert into public.groups (id, name, owner_id)
values ('99999999-9999-9999-9999-999999999999', 'Test Crew',
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into public.group_members (group_id, user_id, role)
values ('99999999-9999-9999-9999-999999999999', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'member'),
       ('99999999-9999-9999-9999-999999999999', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'member'),
       ('99999999-9999-9999-9999-999999999999', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'member');

-- Three rounds, all started by Ana.
insert into public.reveal_sessions (id, group_id, title_id, created_by, rubric)
values ('a1000000-0000-4000-8000-000000000001', '99999999-9999-9999-9999-999999999999',
        '77777777-7777-7777-7777-777777777777', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        '[{"key":"story","label":"Story","weight":20}]'),
       ('a1000000-0000-4000-8000-000000000002', '99999999-9999-9999-9999-999999999999',
        '77777777-7777-7777-7777-777777777777', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        '[{"key":"story","label":"Story","weight":20}]'),
       ('a1000000-0000-4000-8000-000000000003', '99999999-9999-9999-9999-999999999999',
        '77777777-7777-7777-7777-777777777777', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        '[{"key":"story","label":"Story","weight":20}]');

-- ================= round 1: the everyday case =================
-- Ben and Cara lock. Dan says he is in but has not locked. Ana has not answered.
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '{"story":8}', true);
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '{"story":3}', true);
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
insert into public.session_rsvps (session_id, member_id, status)
values ('a1000000-0000-4000-8000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'in');

-- 1: a locked member cannot go without someone who said they are in
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000001')$$,
  'P0001', 'not authorised to reveal this session',
  'member: cannot reveal while someone who is in has not locked');

-- 2: a draft is not a lock (Dan saves an unlocked card: still waiting on him)
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', '{"story":5}', false);
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000001')$$,
  'P0001', 'not authorised to reveal this session',
  'member: an unlocked draft neither reveals nor counts as in');

-- 3: Dan locks, but Ana never answered and the invite window is open
update public.member_scores set locked = true
  where session_id = 'a1000000-0000-4000-8000-000000000001'
    and member_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000001')$$,
  'P0001', 'not authorised to reveal this session',
  'member: an unanswered invite inside the window still holds a member''s reveal');

-- Ana locks: the last card is in.
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"story":9}', true);

-- 4: an outsider is nobody here, however complete the round is
set local request.jwt.claims to '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000001')$$,
  'P0001', 'not authorised to reveal this session',
  'outsider: a non-member cannot reveal a complete round');

-- 5/6: every card is in, so a plain member drops it
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
select lives_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000001')$$,
  'member: with every card locked, anyone who scored can reveal');
select is(
  (select state::text from public.reveal_sessions where id = 'a1000000-0000-4000-8000-000000000001'),
  'revealed', 'member: the round is revealed');

-- ================= round 2: passes, and a member with no card =================
-- Ana and Ben lock; Cara passes; Dan never answers.
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"story":7}', true);
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '{"story":6}', true);
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
insert into public.session_rsvps (session_id, member_id, status)
values ('a1000000-0000-4000-8000-000000000002', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'pass');

-- 7: Cara passed and has no card: not hers to drop
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000002')$$,
  'P0001', 'not authorised to reveal this session',
  'member: no locked card of your own, no reveal');

-- 8: Dan's invite is still open, so Ben waits
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000002')$$,
  'P0001', 'not authorised to reveal this session',
  'member: an open invite is the host''s call, not a member''s');

-- 9: once the window lapses the unanswered invite is a pass, and Ben can
reset role;
update public.reveal_sessions set created_at = now() - interval '25 hours'
  where id = 'a1000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select lives_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000002')$$,
  'member: after the invite window, the cards that are in are every card');

-- ================= round 3: the host's call, and a member who left =================
-- Ana, Ben and Dan lock. Cara is in but still scoring.
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"story":7}', true);
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000003', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '{"story":6}', true);
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000003', 'dddddddd-dddd-dddd-dddd-dddddddddddd', '{"story":2}', true);
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
insert into public.session_rsvps (session_id, member_id, status)
values ('a1000000-0000-4000-8000-000000000003', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'in');

-- 10: Dan leaves the group. His locked card stays, but he is no longer a member.
reset role;
delete from public.group_members
  where group_id = '99999999-9999-9999-9999-999999999999'
    and user_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
update public.session_rsvps set status = 'pass'
  where session_id = 'a1000000-0000-4000-8000-000000000003'
    and member_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
set local role authenticated;
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'P0001', 'not authorised to reveal this session',
  'former member: a locked card left behind does not reveal');

-- 11: Cara changes her mind back to in: someone is still scoring again
reset role;
update public.session_rsvps set status = 'in'
  where session_id = 'a1000000-0000-4000-8000-000000000003'
    and member_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'P0001', 'not authorised to reveal this session',
  'member: still cannot go without someone who is in');

-- 12: the starter left the group. Having started the round does not make a
-- former member the host (Dan left above; make the round his).
reset role;
update public.reveal_sessions set created_by = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
  where id = 'a1000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'P0001', 'not authorised to reveal this session',
  'former member: having started the round does not make them the host');

-- 13/14: the starter deleted their account, so created_by is NULL. An unknown
-- starter must read as "not the host": Cara is still in and has not locked,
-- so nobody but the owner may go without her.
reset role;
update public.reveal_sessions set created_by = null
  where id = 'a1000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'P0001', 'not authorised to reveal this session',
  'member: a round with no starter still waits on the owner');
set local request.jwt.claims to '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}';
select throws_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'P0001', 'not authorised to reveal this session',
  'outsider: a round with no starter is not open to anyone');

-- 15/16: going without her is the owner's call, and it still works
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
select lives_ok(
  $$select public.reveal_session('a1000000-0000-4000-8000-000000000003')$$,
  'host: the owner can still reveal while someone is scoring');
select is(
  (select state::text from public.reveal_sessions where id = 'a1000000-0000-4000-8000-000000000003'),
  'revealed', 'host: the round is revealed');

select * from finish();
rollback;
