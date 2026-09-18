alter table public.student_profiles add column if not exists chat_anonymous boolean not null default false;

create or replace function public.student_chat_list(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'itemId',c.item_id,'itemName',i.name,'status',c.status,'otherId',a.student_id,'otherName',case when coalesce(p.chat_anonymous,false) then '익명 학생' else a.student_name end,'otherAnonymous',coalesce(p.chat_anonymous,false),'lastMessage',(select m.message from public.chat_messages m where m.chat_room_id=c.id order by m.created_at desc limit 1),'unread',(select count(*) from public.chat_messages m where m.chat_room_id=c.id and m.sender_id<>sid and m.read_at is null)) order by c.created_at desc),'[]'::jsonb) into result
  from public.chat_rooms c join public.lost_items i on i.id=c.item_id join public.student_accounts a on a.student_id=case when c.owner_id=sid then c.requester_id else c.owner_id end left join public.student_profiles p on p.student_id=a.student_id where c.owner_id=sid or c.requester_id=sid;
  return result;
end $$;

create or replace function public.student_chat_privacy_update(p_session_token text,p_chat_anonymous boolean) returns void language plpgsql security definer set search_path='' as $$
declare sid text;begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;insert into public.student_profiles(student_id,nickname,chat_anonymous) select a.student_id,a.student_name,coalesce(p_chat_anonymous,false) from public.student_accounts a where a.student_id=sid on conflict(student_id) do update set chat_anonymous=excluded.chat_anonymous,updated_at=now();end $$;

revoke execute on function public.student_chat_list(text),public.student_chat_privacy_update(text,boolean) from public;
grant execute on function public.student_chat_list(text),public.student_chat_privacy_update(text,boolean) to anon,authenticated;
