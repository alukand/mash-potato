-- The Shape and the Empty Chair.
--
--   * THE SHAPE (round_lines). After locking a card, a member draws the film as
--     one line: opening to credits, "had me" at the top, "lost me" at the
--     bottom. 24 samples, 0 to 100. The Reveal lays everyone's line over the
--     others.
--   * THE EMPTY CHAIR (round_guesses). Someone missed the night. The others,
--     after their own Reveal, each seal one guess about the missing card:
--     which category it scores highest, and whether it lands higher or lower
--     than the guesser's own. It opens when the missing member locks in.
--
-- THE ONE RULE carries over whole: your own first, then everyone else's.
--
--   * A line is as telling as a score. While a round is blind you read your
--     own line and nothing else, not even whether anyone else drew one. After
--     the reveal you need a locked card AND a line of your own; until you draw,
--     you are told only how many are waiting.
--   * A guess is made by someone who has seen the scores, so its content is
--     derived from them. The member it is about learns only WHO left one until
--     their own card is locked.
--
-- Both tables are RPC-only. There is no free text in either, so nothing here
-- needs the wordlist or the report queue. No tallies are kept or computed: who
-- guesses well is not a ranking this app has.

-- ---- the shape ----------------------------------------------------------------

create table public.round_lines (
  session_id uuid not null references public.reveal_sessions (id) on delete cascade,
  member_id  uuid not null references public.profiles (id) on delete cascade,
  points     smallint[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, member_id),
  constraint round_lines_points_shape check (
    cardinality(points) = 24
    and array_ndims(points) = 1
    and array_position(points, null::smallint) is null
    and 0 <= all (points)
    and 100 >= all (points)
  )
);
create index round_lines_member_idx on public.round_lines (member_id);

alter table public.round_lines enable row level security;
revoke all on public.round_lines from public, anon, authenticated;

-- Save your line. Blind: as often as you like, once your card is locked.
-- Revealed: once, and only if you had not drawn (you may have seen the others).
create function public.save_round_line(p_session_id uuid, p_points smallint[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s     public.reveal_sessions;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  -- the row lock is what a reveal waits on, so a redraw can never land after
  -- its author has seen the other lines
  select * into s from public.reveal_sessions where id = p_session_id for update;
  if s.id is null or not public.is_group_member(s.group_id) then
    raise exception 'that round is not in your groups';
  end if;
  if not public.has_locked_scorecard(s.id) then
    raise exception 'lock in your scores first';
  end if;

  if s.state = 'blind' then
    insert into public.round_lines (session_id, member_id, points)
    values (s.id, v_uid, p_points)
    on conflict (session_id, member_id)
      do update set points = excluded.points, updated_at = now();
    return;
  end if;

  begin
    insert into public.round_lines (session_id, member_id, points)
    values (s.id, v_uid, p_points);
  exception when unique_violation then
    raise exception 'your line is already in';
  end;
  -- wake the other phones, the way a late card does
  update public.reveal_sessions set state = state where id = s.id;
end;
$$;
revoke all on function public.save_round_line(uuid, smallint[]) from public, anon;
grant execute on function public.save_round_line(uuid, smallint[]) to authenticated;

-- What you may see of a round's lines.
--   mine     your own line, always
--   waiting  how many others have drawn: only revealed, card locked, not drawn
--   lines    everyone's, yours included: only revealed, card locked, drawn
create function public.round_line_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  s         public.reveal_sessions;
  v_mine    smallint[];
  v_open    boolean;
  v_waiting integer;
  v_lines   jsonb;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  select * into s from public.reveal_sessions where id = p_session_id;
  if s.id is null or not public.is_group_member(s.group_id) then
    raise exception 'that round is not in your groups';
  end if;

  select l.points into v_mine
    from public.round_lines l where l.session_id = s.id and l.member_id = v_uid;
  v_open := s.state = 'revealed' and public.has_locked_scorecard(s.id);

  if v_open and v_mine is null then
    select count(*) into v_waiting
      from public.round_lines l
      join public.group_members gm on gm.group_id = s.group_id and gm.user_id = l.member_id
     where l.session_id = s.id;
  elsif v_open then
    select coalesce(jsonb_agg(jsonb_build_object('member_id', l.member_id, 'points', to_jsonb(l.points))
                              order by l.created_at, l.member_id), '[]'::jsonb)
      into v_lines
      from public.round_lines l
      join public.group_members gm on gm.group_id = s.group_id and gm.user_id = l.member_id
     where l.session_id = s.id;
  end if;

  return jsonb_build_object('mine', to_jsonb(v_mine), 'waiting', v_waiting, 'lines', v_lines);
end;
$$;
revoke all on function public.round_line_state(uuid) from public, anon;
grant execute on function public.round_line_state(uuid) to authenticated;

-- ---- the empty chair ------------------------------------------------------------

create table public.round_guesses (
  session_id   uuid not null references public.reveal_sessions (id) on delete cascade,
  guesser_id   uuid not null references public.profiles (id) on delete cascade,
  target_id    uuid not null references public.profiles (id) on delete cascade,
  category_key text not null check (char_length(category_key) between 1 and 64),
  side         text not null check (side in ('higher', 'lower')),
  created_at   timestamptz not null default now(),
  primary key (session_id, guesser_id, target_id),
  constraint round_guesses_not_yourself check (guesser_id <> target_id)
);
create index round_guesses_guesser_idx on public.round_guesses (guesser_id);
create index round_guesses_target_idx on public.round_guesses (target_id);

alter table public.round_guesses enable row level security;
revoke all on public.round_guesses from public, anon, authenticated;

-- Who can still be guessed about: in the group when the scores dropped, still
-- in it, no locked card, and only for a week after the reveal, so someone who
-- drifted away does not haunt every night.
create function public.empty_chairs(p_session_id uuid)
returns table (member_id uuid)
language sql stable security definer set search_path = '' as $$
  select gm.user_id
    from public.reveal_sessions rs
    join public.group_members gm on gm.group_id = rs.group_id and gm.joined_at <= rs.revealed_at
   where rs.id = p_session_id
     and rs.state = 'revealed'
     and now() < rs.revealed_at + interval '7 days'
     and not exists (
       select 1 from public.member_scores ms
        where ms.session_id = rs.id and ms.member_id = gm.user_id and ms.locked);
$$;
revoke all on function public.empty_chairs(uuid) from public, anon, authenticated;

create function public.seal_round_guess(
  p_session_id uuid, p_target_id uuid, p_category_key text, p_side text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  s     public.reveal_sessions;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  select * into s from public.reveal_sessions where id = p_session_id for update;
  if s.id is null or not public.is_group_member(s.group_id) then
    raise exception 'that round is not in your groups';
  end if;
  if s.state <> 'revealed' or not public.has_locked_scorecard(s.id) then
    raise exception 'lock in your scores first';
  end if;
  -- one refusal for "not eligible" and "blocked": a block is never announced
  if p_target_id = v_uid
     or not exists (select 1 from public.empty_chairs(s.id) c where c.member_id = p_target_id)
     or public.is_blocked_pair(v_uid, p_target_id) then
    raise exception 'there is no empty chair to guess about';
  end if;
  if p_side is null or p_side not in ('higher', 'lower') then
    raise exception 'pick higher or lower';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(coalesce(s.rubric, '[]'::jsonb)) e
     where e ->> 'key' = p_category_key) then
    raise exception 'pick a category from this round';
  end if;

  begin
    insert into public.round_guesses (session_id, guesser_id, target_id, category_key, side)
    values (s.id, v_uid, p_target_id, p_category_key, p_side);
  exception when unique_violation then
    raise exception 'your guess is already sealed';
  end;
end;
$$;
revoke all on function public.seal_round_guess(uuid, uuid, text, text) from public, anon;
grant execute on function public.seal_round_guess(uuid, uuid, text, text) to authenticated;

-- What you may see of a round's guesses.
--   chairs    who you can still guess about (needs your own locked card)
--   guesses   your own, plus every guess about someone who has now locked in
--   from      who left a guess about YOU: names only, while your card is open
-- A blind round says nothing at all.
create function public.round_guess_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  s         public.reveal_sessions;
  v_chairs  jsonb;
  v_guesses jsonb;
  v_from    jsonb;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  select * into s from public.reveal_sessions where id = p_session_id;
  if s.id is null or not public.is_group_member(s.group_id) then
    raise exception 'that round is not in your groups';
  end if;
  if s.state <> 'revealed' then
    return jsonb_build_object('chairs', '[]'::jsonb, 'guesses', '[]'::jsonb, 'from', '[]'::jsonb);
  end if;

  if not public.has_locked_scorecard(s.id) then
    select coalesce(jsonb_agg(g.guesser_id order by g.created_at, g.guesser_id), '[]'::jsonb)
      into v_from
      from public.round_guesses g
      join public.group_members gm on gm.group_id = s.group_id and gm.user_id = g.guesser_id
     where g.session_id = s.id and g.target_id = v_uid
       and not public.is_blocked_pair(v_uid, g.guesser_id);
    return jsonb_build_object('chairs', '[]'::jsonb, 'guesses', '[]'::jsonb, 'from', v_from);
  end if;

  select coalesce(jsonb_agg(c.member_id order by c.member_id), '[]'::jsonb) into v_chairs
    from public.empty_chairs(s.id) c
   where c.member_id <> v_uid
     and not public.is_blocked_pair(v_uid, c.member_id)
     and not exists (
       select 1 from public.round_guesses g
        where g.session_id = s.id and g.guesser_id = v_uid and g.target_id = c.member_id);

  select coalesce(jsonb_agg(jsonb_build_object(
           'guesser_id', g.guesser_id,
           'target_id', g.target_id,
           'category_key', g.category_key,
           'side', g.side,
           'open', t.locked) order by g.created_at, g.guesser_id), '[]'::jsonb)
    into v_guesses
    from public.round_guesses g
    join public.group_members gg on gg.group_id = s.group_id and gg.user_id = g.guesser_id
    join public.group_members gt on gt.group_id = s.group_id and gt.user_id = g.target_id
    cross join lateral (
      select exists (
        select 1 from public.member_scores ms
         where ms.session_id = s.id and ms.member_id = g.target_id and ms.locked) as locked) t
   where g.session_id = s.id
     and (g.guesser_id = v_uid or t.locked)
     and (g.guesser_id = v_uid or not public.is_blocked_pair(v_uid, g.guesser_id))
     and (g.target_id = v_uid or not public.is_blocked_pair(v_uid, g.target_id))
     -- the pair themselves may have blocked each other since
     and not public.is_blocked_pair(g.guesser_id, g.target_id);

  return jsonb_build_object('chairs', v_chairs, 'guesses', v_guesses, 'from', '[]'::jsonb);
end;
$$;
revoke all on function public.round_guess_state(uuid) from public, anon;
grant execute on function public.round_guess_state(uuid) to authenticated;

-- ---- your history is yours to take ------------------------------------------------

create function public.my_round_lines()
returns table (session_id uuid, title_name text, points smallint[], created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.session_id, t.name, l.points, l.created_at
    from public.round_lines l
    join public.reveal_sessions rs on rs.id = l.session_id
    join public.titles t on t.id = rs.title_id
   where l.member_id = (select auth.uid())
   order by l.created_at desc;
$$;
revoke all on function public.my_round_lines() from public, anon;
grant execute on function public.my_round_lines() to authenticated;

-- Yours to export: the guesses you made. The ones about you are theirs.
create function public.my_round_guesses()
returns table (session_id uuid, title_name text, category_key text, side text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.session_id, t.name, g.category_key, g.side, g.created_at
    from public.round_guesses g
    join public.reveal_sessions rs on rs.id = g.session_id
    join public.titles t on t.id = rs.title_id
   where g.guesser_id = (select auth.uid())
   order by g.created_at desc;
$$;
revoke all on function public.my_round_guesses() from public, anon;
grant execute on function public.my_round_guesses() to authenticated;
