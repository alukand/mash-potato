-- Who may drop the Reveal (20261203120000_reveal_when_all_in): the twin of
-- supabase/tests/reveal_by_member_test.sql on plain Postgres.
-- The owner or the starter can always reveal once the quorum is met. Anyone
-- else can reveal ONLY when every card the round is open to has locked, and
-- only with a locked card of their own in a group they still belong to.
-- Cast: Ana (owner), Ben, Cara, Dan (members), Eve (outsider).

\set ON_ERROR_STOP on

begin;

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
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '{"story":8}', true);
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '{"story":3}', true);
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
insert into public.session_rsvps (session_id, member_id, status)
values ('a1000000-0000-4000-8000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'in');

-- PASS 1: a locked member cannot go without someone who said they are in
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL 1: a member revealed while someone in had not locked';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 1: a member cannot reveal while someone who is in has not locked';
    else raise; end if;
  end;
end $$;

-- PASS 2: a draft is not a lock
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'dddddddd-dddd-dddd-dddd-dddddddddddd', '{"story":5}', false);
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL 2: an unlocked draft revealed the round';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 2: an unlocked draft neither reveals nor counts as in';
    else raise; end if;
  end;
end $$;

-- PASS 3: Dan locks, but Ana never answered and the invite window is open
update public.member_scores set locked = true
  where session_id = 'a1000000-0000-4000-8000-000000000001'
    and member_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL 3: a member revealed past an open invite';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 3: an unanswered invite inside the window still holds a member''s reveal';
    else raise; end if;
  end;
end $$;

-- Ana locks: the last card is in.
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"story":9}', true);

-- PASS 4: an outsider is nobody here, however complete the round is
set local request.jwt.claims to '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000001');
    raise exception 'FAIL 4: a non-member revealed a round';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 4: a non-member cannot reveal a complete round';
    else raise; end if;
  end;
end $$;

-- PASS 5: every card is in, so a plain member drops it
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
do $$
declare st text;
begin
  perform public.reveal_session('a1000000-0000-4000-8000-000000000001');
  select state::text into st from public.reveal_sessions
    where id = 'a1000000-0000-4000-8000-000000000001';
  if st <> 'revealed' then raise exception 'FAIL 5: state is % after a member reveal', st; end if;
  raise notice 'PASS 5: with every card locked, anyone who scored can reveal';
end $$;

-- ================= round 2: passes, and a member with no card =================
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"story":7}', true);
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
insert into public.member_scores (session_id, member_id, scores, locked)
values ('a1000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '{"story":6}', true);
set local request.jwt.claims to '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}';
insert into public.session_rsvps (session_id, member_id, status)
values ('a1000000-0000-4000-8000-000000000002', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'pass');

-- PASS 6: Cara passed and has no card: not hers to drop
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000002');
    raise exception 'FAIL 6: a member with no card revealed the round';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 6: no locked card of your own, no reveal';
    else raise; end if;
  end;
end $$;

-- PASS 7: Dan's invite is still open, so Ben waits
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000002');
    raise exception 'FAIL 7: a member revealed past an open invite';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 7: an open invite is the host''s call, not a member''s';
    else raise; end if;
  end;
end $$;

-- PASS 8: once the window lapses the unanswered invite is a pass
reset role;
update public.reveal_sessions set created_at = now() - interval '25 hours'
  where id = 'a1000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  perform public.reveal_session('a1000000-0000-4000-8000-000000000002');
  raise notice 'PASS 8: after the invite window, the cards that are in are every card';
end $$;

-- ================= round 3: the host's call, and a member who left =================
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

-- PASS 9: Dan leaves the group; his locked card stays but reveals nothing
reset role;
delete from public.group_members
  where group_id = '99999999-9999-9999-9999-999999999999'
    and user_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
update public.session_rsvps set status = 'pass'
  where session_id = 'a1000000-0000-4000-8000-000000000003'
    and member_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
set local role authenticated;
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
    raise exception 'FAIL 9: a former member revealed the round';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 9: a locked card left behind by a former member does not reveal';
    else raise; end if;
  end;
end $$;

-- PASS 10: Cara is in again, so a member still cannot go without her
reset role;
update public.session_rsvps set status = 'in'
  where session_id = 'a1000000-0000-4000-8000-000000000003'
    and member_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
    raise exception 'FAIL 10: a member revealed while someone in had not locked';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 10: a member still cannot go without someone who is in';
    else raise; end if;
  end;
end $$;

-- PASS 11: the starter left the group: starting the round is not hosting it
reset role;
update public.reveal_sessions set created_by = 'dddddddd-dddd-dddd-dddd-dddddddddddd'
  where id = 'a1000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims to '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
    raise exception 'FAIL 11: a former member who started the round revealed it';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 11: having started the round does not make a former member the host';
    else raise; end if;
  end;
end $$;

-- PASS 12/13: the starter deleted their account (created_by is NULL). An
-- unknown starter must read as "not the host", never as unknown.
reset role;
update public.reveal_sessions set created_by = null
  where id = 'a1000000-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims to '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
    raise exception 'FAIL 12: a member revealed a round with no starter while someone was scoring';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 12: a round with no starter still waits on the owner';
    else raise; end if;
  end;
end $$;

set local request.jwt.claims to '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}';
do $$
begin
  begin
    perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
    raise exception 'FAIL 13: an outsider revealed a round with no starter';
  exception when raise_exception then
    if sqlerrm = 'not authorised to reveal this session' then
      raise notice 'PASS 13: a round with no starter is not open to an outsider';
    else raise; end if;
  end;
end $$;

-- PASS 14: going without her is the owner's call, and it still works
set local request.jwt.claims to '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}';
do $$
declare st text;
begin
  perform public.reveal_session('a1000000-0000-4000-8000-000000000003');
  select state::text into st from public.reveal_sessions
    where id = 'a1000000-0000-4000-8000-000000000003';
  if st <> 'revealed' then raise exception 'FAIL 14: state is % after the owner reveal', st; end if;
  raise notice 'PASS 14: the owner can still reveal while someone is scoring';
end $$;

do $$ begin raise notice '=== ALL 14 REVEAL-BY-MEMBER ASSERTIONS PASSED ==='; end $$;

rollback;
