-- A chat message a moderator leaves up comes back.
--
-- Three reports hide a chat message from everyone but its sender, the way they
-- hide a comment. Dismissing the reports has always brought the comment back,
-- because otherwise three bad-faith reports are a permanent mute no moderator
-- can undo. Messages never got that half: the queue did not say they were
-- hidden, and "leave it up" left them hidden.
--
-- A DM is the exception. One report hides a message there, and only from the
-- person who reported it, so nobody is muted and it is their own wish. It
-- stays hidden for them, and the queue does not offer to put it back.

-- Unchanged from 20261003120000 but for the message branch, which now also
-- leaves out a message that is already removed, as the other two do.
create or replace function public.moderation_queue()
returns table (
  kind           text,
  content_id     uuid,
  body           text,
  author_id      uuid,
  author_name    text,
  author_banned  boolean,
  report_count   integer,
  reasons        text[],
  first_reported timestamptz,
  already_hidden boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_moderator() then
    raise exception 'not a moderator';
  end if;

  return query
  select 'comment'::text, c.id, c.body, c.author_id, p.display_name, p.banned,
         count(r.*)::integer,
         array_remove(array_agg(r.reason), null),
         min(r.created_at),
         c.auto_hidden
    from public.comment_reports r
    join public.title_comments c on c.id = r.comment_id
    join public.profiles p on p.id = c.author_id
   where r.resolved_at is null and not c.removed
   group by c.id, c.body, c.author_id, p.display_name, p.banned, c.auto_hidden

  union all

  select 'message'::text, m.id, m.body, m.sender_id, p.display_name, p.banned,
         count(r.*)::integer,
         array_remove(array_agg(r.reason), null),
         min(r.created_at),
         m.auto_hidden and c.kind <> 'dm'
    from public.message_reports r
    join public.messages m on m.id = r.message_id
    join public.conversations c on c.id = m.conversation_id
    join public.profiles p on p.id = m.sender_id
   where r.resolved_at is null and not m.deleted and not m.removed
   group by m.id, m.body, m.sender_id, p.display_name, p.banned, m.auto_hidden, c.kind

  union all

  -- a take or a fight argument, by its own kind
  select rp.kind, rp.id, rp.body, rp.author_id, p.display_name, p.banned,
         count(r.*)::integer,
         array_remove(array_agg(r.reason), null),
         min(r.created_at),
         rp.auto_hidden
    from public.round_post_reports r
    join public.round_posts rp on rp.id = r.post_id
    join public.profiles p on p.id = rp.author_id
   where r.resolved_at is null and not rp.removed
   group by rp.kind, rp.id, rp.body, rp.author_id, p.display_name, p.banned, rp.auto_hidden

   order by 9 asc;   -- oldest first: the 24-hour clock starts at first report
end;
$$;
revoke all on function public.moderation_queue() from public, anon;
grant execute on function public.moderation_queue() to authenticated;

-- Unchanged from 20261003120000 but for dismissing a message.
create or replace function public.resolve_report(
  p_kind text,
  p_content_id uuid,
  p_action text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mod    uuid := (select auth.uid());
  v_author uuid;
begin
  if not public.is_moderator() then
    raise exception 'not a moderator';
  end if;
  if p_kind not in ('comment', 'message', 'take', 'argument') then
    raise exception 'that is not something you can moderate';
  end if;
  if p_action not in ('dismiss', 'remove', 'ban') then
    raise exception 'that is not an action';
  end if;

  if p_kind = 'comment' then
    select author_id into v_author from public.title_comments where id = p_content_id;
    if v_author is null then raise exception 'that comment is gone'; end if;

    if p_action = 'dismiss' then
      -- clear the auto-hide too, or a dismissed report still censors
      update public.title_comments set auto_hidden = false where id = p_content_id;
    else
      update public.title_comments set removed = true where id = p_content_id;
    end if;

    update public.comment_reports
       set resolved_at = now(), resolved_by = v_mod,
           resolution = case p_action when 'dismiss' then 'dismissed'
                                      when 'remove'  then 'removed'
                                      else 'banned' end
     where comment_id = p_content_id and resolved_at is null;
  elsif p_kind = 'message' then
    select sender_id into v_author from public.messages where id = p_content_id;
    if v_author is null then raise exception 'that message is gone'; end if;

    if p_action = 'dismiss' then
      -- the same rule as a comment, except in a DM (see the header)
      update public.messages m set auto_hidden = false
       where m.id = p_content_id and m.auto_hidden
         and exists (select 1 from public.conversations c
                      where c.id = m.conversation_id and c.kind <> 'dm');
    else
      update public.messages set removed = true where id = p_content_id;
    end if;

    update public.message_reports
       set resolved_at = now(), resolved_by = v_mod,
           resolution = case p_action when 'dismiss' then 'dismissed'
                                      when 'remove'  then 'removed'
                                      else 'banned' end
     where message_id = p_content_id and resolved_at is null;
  else
    select author_id into v_author from public.round_posts
     where id = p_content_id and kind = p_kind;
    if v_author is null then raise exception 'that post is gone'; end if;

    if p_action = 'dismiss' then
      update public.round_posts set auto_hidden = false where id = p_content_id;
    else
      update public.round_posts set removed = true where id = p_content_id;
    end if;

    update public.round_post_reports
       set resolved_at = now(), resolved_by = v_mod,
           resolution = case p_action when 'dismiss' then 'dismissed'
                                      when 'remove'  then 'removed'
                                      else 'banned' end
     where post_id = p_content_id and resolved_at is null;
  end if;

  if p_action = 'ban' then
    update public.profiles set banned = true where id = v_author;
  end if;

  insert into public.moderation_actions
    (moderator_id, action, target_kind, target_id, target_user_id, note)
  values (v_mod,
          case p_action when 'dismiss' then 'dismiss'
                        when 'remove'  then 'remove'
                        else 'ban' end,
          p_kind, p_content_id, v_author, nullif(btrim(p_note), ''));
end;
$$;
revoke all on function public.resolve_report(text, uuid, text, text) from public, anon;
grant execute on function public.resolve_report(text, uuid, text, text) to authenticated;
