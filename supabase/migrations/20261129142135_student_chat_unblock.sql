create function public.student_chat_block_state(p_session_token text, p_chat_id uuid, p_unblock boolean default false)
returns text language plpgsql security definer set search_path='' as $$
declare
  sid text := private.student_for_session(p_session_token);
  peer text;
begin
  select case when c.owner_id=sid then c.requester_id else c.owner_id end into peer
  from public.chat_rooms c where c.id=p_chat_id and sid in (c.owner_id,c.requester_id);
  if peer is null then raise exception '채팅방에 접근할 수 없어요.'; end if;
  if p_unblock then
    delete from public.student_blocks where blocker_id=sid and blocked_id=peer;
  end if;
  if exists(select 1 from public.student_blocks where blocker_id=sid and blocked_id=peer) then
    return 'self';
  end if;
  if exists(select 1 from public.student_blocks where blocker_id=peer and blocked_id=sid) then
    return 'unavailable';
  end if;
  return 'available';
end $$;
revoke execute on function public.student_chat_block_state(text,uuid,boolean) from public;
grant execute on function public.student_chat_block_state(text,uuid,boolean) to anon,authenticated;
