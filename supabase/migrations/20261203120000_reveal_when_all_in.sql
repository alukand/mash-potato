-- The Reveal, without waiting on one person.
--
-- Until now only the group owner or whoever started the round could drop the
-- scores. On a movie night that is one person everyone turns to; in a group
-- that scores over a day or two it is worse: the last card locks at midnight
-- and nothing happens until the owner next opens the app.
--
-- New rule: once EVERY card is in, anyone who locked one can reveal. "Every
-- card" is the same eligible set the quorum already counts (and the same set
-- src/lib/rsvp.ts computes): scored, answered 'in', or unanswered while the
-- 24h invite window is open. If even one of those people has not locked, the
-- round still waits on the owner or the starter, exactly as before, because
-- going without someone is a call for the host to make.
--
-- Nothing about what a reveal exposes changes: it still opens per member
-- (has_locked_scorecard), and a reveal with every card locked shows nobody
-- anything they were not already owed.
--
-- The interval below must stay in sync with RSVP_WINDOW_MS in src/lib/rsvp.ts.

create or replace function public.reveal_session(p_session_id uuid)
returns public.reveal_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.reveal_sessions;
  v_me uuid := (select auth.uid());
  v_group uuid;
  v_created_at timestamptz;
  v_created_by uuid;
  v_host boolean;
  v_eligible int;
  v_waiting int;
  v_locked int;
begin
  select group_id, created_at, created_by
    into v_group, v_created_at, v_created_by
    from public.reveal_sessions where id = p_session_id;

  -- coalesce, because created_by is NULL once the starter deletes their
  -- account: `NULL = v_me` is unknown, and an unknown here would make the
  -- `if not v_host` below skip the whole check. Unknown starter means "not
  -- the host". The starter is the host only while still in the group.
  v_host := coalesce(
    v_group is not null
    and (
      public.is_group_owner(v_group)
      or (
        v_created_by = v_me
        and exists (
          select 1 from public.group_members gm
          where gm.group_id = v_group and gm.user_id = v_me)
      )
    ),
    false);

  -- Everyone the round is still open to, and how many of them have not locked.
  select count(*),
         count(*) filter (where not exists (
           select 1 from public.member_scores ms
           where ms.session_id = p_session_id
             and ms.member_id = gm.user_id and ms.locked))
    into v_eligible, v_waiting
    from public.group_members gm
    where gm.group_id = v_group
      and (
        exists (
          select 1 from public.member_scores ms
          where ms.session_id = p_session_id and ms.member_id = gm.user_id
        )
        or exists (
          select 1 from public.session_rsvps r
          where r.session_id = p_session_id
            and r.member_id = gm.user_id and r.status = 'in'
        )
        or (
          now() < v_created_at + interval '24 hours'
          and not exists (
            select 1 from public.session_rsvps r
            where r.session_id = p_session_id and r.member_id = gm.user_id
          )
        )
      );

  if not v_host then
    -- Not the owner or the starter: allowed only when there is nobody left to
    -- wait for, and only for a current member whose own card is locked.
    if v_group is null
       or v_waiting > 0
       or not exists (
         select 1 from public.group_members gm
         where gm.group_id = v_group and gm.user_id = v_me)
       or not exists (
         select 1 from public.member_scores ms
         where ms.session_id = p_session_id
           and ms.member_id = v_me and ms.locked)
    then
      raise exception 'not authorised to reveal this session';
    end if;
  end if;

  select count(*) into v_locked
    from public.member_scores
    where session_id = p_session_id and locked;

  if v_locked < least(2, greatest(v_eligible, 1)) then
    raise exception 'the reveal needs a second locked scorecard';
  end if;

  update public.reveal_sessions
    set state = 'revealed', revealed_at = now()
    where id = p_session_id and state = 'blind'
    returning * into v_session;

  return v_session;
end;
$$;

revoke all on function public.reveal_session(uuid) from public, anon;
grant execute on function public.reveal_session(uuid) to authenticated;
