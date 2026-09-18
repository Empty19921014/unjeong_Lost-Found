alter table public.chat_rooms add column if not exists requester_hidden_at timestamptz;
alter table public.chat_rooms add column if not exists owner_hidden_at timestamptz;

create or replace function public.student_delete_closed_chat_from_list(p_session_token text,p_chat_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare sid text;room public.chat_rooms%rowtype;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료되었어요.';end if;
  select * into room from public.chat_rooms where id=p_chat_id for update;
  if room.id is null or room.status<>'closed' or (sid<>room.requester_id and sid<>room.owner_id) then raise exception '종료된 본인의 채팅만 삭제할 수 있어요.';end if;
  if sid=room.requester_id then update public.chat_rooms set requester_hidden_at=now() where id=room.id;
  else update public.chat_rooms set owner_hidden_at=now() where id=room.id;end if;
end $$;

create or replace function public.student_chat_list(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료되었어요.';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'itemId',c.item_id,'itemName',i.name,'status',c.status,'otherId',a.student_id,'otherName',case when coalesce(p.chat_anonymous,false) then '익명 학생' else a.student_name end,'otherAnonymous',coalesce(p.chat_anonymous,false),'lastMessage',(select m.message from public.chat_messages m where m.chat_room_id=c.id order by m.created_at desc limit 1),'unread',(select count(*) from public.chat_messages m where m.chat_room_id=c.id and m.sender_id<>sid and m.read_at is null)) order by c.created_at desc),'[]'::jsonb) into result
  from public.chat_rooms c join public.lost_items i on i.id=c.item_id join public.student_accounts a on a.student_id=case when c.owner_id=sid then c.requester_id else c.owner_id end left join public.student_profiles p on p.student_id=a.student_id
  where (c.owner_id=sid and c.owner_hidden_at is null) or (c.requester_id=sid and c.requester_hidden_at is null);
  return result;
end $$;

revoke execute on function public.student_delete_closed_chat_from_list(text,uuid) from public;
grant execute on function public.student_delete_closed_chat_from_list(text,uuid) to anon,authenticated;
