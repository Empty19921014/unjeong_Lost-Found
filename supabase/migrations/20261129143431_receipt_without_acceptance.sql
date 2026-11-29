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
  ) and r.status in ('requested','chatting','meeting','accepted') then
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
