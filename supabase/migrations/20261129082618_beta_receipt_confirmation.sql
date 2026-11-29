alter table public.return_requests add column item_post_type text check (item_post_type in ('lost','found'));

update public.return_requests r set item_post_type=i.post_type
from public.lost_items i where i.id=r.item_id;

create function private.set_return_request_post_type()
returns trigger language plpgsql set search_path='' as $$
begin
  select post_type into new.item_post_type from public.lost_items where id=new.item_id;
  return new;
end $$;

create trigger set_return_request_post_type
before insert or update of item_id on public.return_requests
for each row execute function private.set_return_request_post_type();

create or replace function public.student_create_return_request(p_session_token text,p_item_id uuid,p_confirmation text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;sname text;ownerid text;rid uuid;flow text;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료되었어요.';end if;
  select reporter_student_id,post_type into ownerid,flow from public.lost_items where id=p_item_id and item_status='active' for update;
  if ownerid is null then raise exception '게시물 작성자 계정을 확인할 수 없어요.';end if;
  if ownerid=sid then raise exception '내 게시물에는 제보나 반환 요청을 보낼 수 없어요.';end if;
  if char_length(btrim(coalesce(p_confirmation,'')))<2 then
    if flow='lost' then raise exception '발견 상황을 입력해 주세요.';
    else raise exception '본인 물건임을 확인할 내용을 입력해 주세요.';
    end if;
  end if;
  select student_name into sname from public.student_accounts where student_id=sid;
  begin
    insert into public.return_requests(item_id,student_id,student_name,owner_student_id,confirmation)
    values(p_item_id,sid,sname,ownerid,left(btrim(p_confirmation),300)) returning id into rid;
  exception when unique_violation then
    if flow='lost' then raise exception '이미 이 물품에 습득 제보를 보냈어요.';
    else raise exception '이미 이 물품에 반환 요청을 보냈어요.';
    end if;
  end;
  insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(rid,p_item_id,sid,ownerid) on conflict(return_request_id) do nothing;
  if flow='lost' then
    insert into public.student_notifications(student_id,item_id,message) values
      (sid,p_item_id,'습득 제보가 접수되었습니다. 분실자와 바로 채팅할 수 있습니다.'),
      (ownerid,p_item_id,'내 LOST 게시물에 새로운 습득 제보가 들어왔습니다. 채팅을 확인해 주세요.');
  else
    insert into public.student_notifications(student_id,item_id,message) values
      (sid,p_item_id,'반환 요청이 접수되었습니다. 보관자와 바로 채팅할 수 있습니다.'),
      (ownerid,p_item_id,'내 FOUND 게시물에 새로운 반환 요청이 들어왔습니다. 채팅을 확인해 주세요.');
  end if;
  return rid;
end $$;

create or replace function public.student_return_action(p_session_token text,p_request_id uuid,p_action text)
returns void language plpgsql security definer set search_path='' as $$
declare sid text;r public.return_requests%rowtype;flow text;
begin
  sid:=private.student_for_session(p_session_token);
  select i.post_type into flow from public.lost_items i
    join public.return_requests rr on rr.item_id=i.id
    where rr.id=p_request_id and i.item_status='active'
      and sid in (rr.student_id,rr.owner_student_id) for update of i;
  if not found then raise exception '이미 완료된 물품이거나 권한이 없습니다.'; end if;
  select * into r from public.return_requests where id=p_request_id for update;
  if sid is null or r.id is null or (sid<>r.student_id and sid<>r.owner_student_id) then raise exception '권한이 없습니다.';end if;
  if r.status in ('completed','rejected','cancelled') then raise exception '이미 종료된 제보 또는 요청입니다.';end if;
  if p_action='accept' and sid=r.owner_student_id and r.status='requested' then
    update public.return_requests set status='chatting',updated_at=now() where id=r.id;
    insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(r.id,r.item_id,r.student_id,r.owner_student_id) on conflict do nothing;
    insert into public.student_notifications(student_id,item_id,message) values(r.student_id,r.item_id,case when flow='lost' then '분실자가 습득 제보를 확인했어요. 채팅에서 전달 방법을 정해 주세요.' else '보관자가 반환 요청을 수락했어요. 채팅에서 반환 방법을 정해 주세요.' end);
  elsif p_action='meeting' and sid=r.owner_student_id and r.status in ('chatting','accepted') then
    update public.return_requests set status='meeting',updated_at=now() where id=r.id;
  elsif p_action='confirm-delivery' and (
    (flow='found' and sid=r.owner_student_id and r.owner_confirmed_at is null)
    or (flow='lost' and sid=r.student_id and r.requester_confirmed_at is null)
  ) and r.status in ('chatting','meeting','accepted') then
    if flow='found' then
      update public.return_requests set owner_confirmed_at=now(),updated_at=now() where id=r.id;
      insert into public.student_notifications(student_id,item_id,message) values(r.student_id,r.item_id,'보관자가 전달 완료를 확인했어요. 물건을 받았다면 수령 완료를 눌러주세요.');
    else
      update public.return_requests set requester_confirmed_at=now(),updated_at=now() where id=r.id;
      insert into public.student_notifications(student_id,item_id,message) values(r.owner_student_id,r.item_id,'습득자가 전달 완료를 확인했어요. 물건을 받았다면 수령 완료를 눌러주세요.');
    end if;
  elsif p_action='confirm-receipt' and (
    (flow='found' and sid=r.student_id and r.requester_confirmed_at is null)
    or (flow='lost' and sid=r.owner_student_id and r.owner_confirmed_at is null)
  ) and r.status in ('chatting','meeting','accepted') then
    if flow='found' then
      update public.return_requests set requester_confirmed_at=now(),updated_at=now() where id=r.id;
      insert into public.student_notifications(student_id,item_id,message) values(r.owner_student_id,r.item_id,'요청자가 물건 수령을 확인했어요. 전달했다면 전달 완료를 눌러주세요.');
    else
      update public.return_requests set owner_confirmed_at=now(),updated_at=now() where id=r.id;
      insert into public.student_notifications(student_id,item_id,message) values(r.student_id,r.item_id,'분실자가 물건 수령을 확인했어요. 전달했다면 전달 완료를 눌러주세요.');
    end if;
  elsif p_action='reject' and sid=r.owner_student_id and r.status='requested' then
    update public.return_requests set status='rejected',updated_at=now() where id=r.id;
  elsif p_action='cancel' and sid=r.student_id and r.status='requested' then
    update public.return_requests set status='cancelled',updated_at=now() where id=r.id;
  else raise exception '현재 상태에서 처리할 수 없는 요청입니다.';end if;
  select * into r from public.return_requests where id=p_request_id;
  if p_action='confirm-receipt' then
    update public.return_requests set status='completed',updated_at=now() where id=r.id;
    update public.lost_items set item_status='completed',completed_at=now(),updated_at=now() where id=r.item_id;
    update public.return_requests set status='rejected',updated_at=now()
      where item_id=r.item_id and id<>r.id and status in ('requested','accepted','chatting','meeting');
    update public.chat_rooms set status='closed' where item_id=r.item_id;
    insert into public.student_notifications(student_id,item_id,message) values
      (r.student_id,r.item_id,'양쪽 확인이 완료되어 물품 전달이 완료 처리됐어요.'),
      (r.owner_student_id,r.item_id,'양쪽 확인이 완료되어 물품 전달이 완료 처리됐어요.');
  end if;
end $$;

create or replace function public.student_chat_list(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료되었어요.';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'requestId',c.return_request_id,'itemId',c.item_id,'itemName',i.name,'status',c.status,'otherId',a.student_id,'otherName',case when coalesce(p.chat_anonymous,false) then '익명 학생' else a.student_name end,'otherAnonymous',coalesce(p.chat_anonymous,false),'lastMessage',(select m.message from public.chat_messages m where m.chat_room_id=c.id order by m.created_at desc limit 1),'unread',(select count(*) from public.chat_messages m where m.chat_room_id=c.id and m.sender_id<>sid and m.read_at is null)) order by c.created_at desc),'[]'::jsonb) into result
  from public.chat_rooms c join public.lost_items i on i.id=c.item_id join public.student_accounts a on a.student_id=case when c.owner_id=sid then c.requester_id else c.owner_id end left join public.student_profiles p on p.student_id=a.student_id
  where (c.owner_id=sid and c.owner_hidden_at is null) or (c.requester_id=sid and c.requester_hidden_at is null);
  return result;
end $$;
