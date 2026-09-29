-- School launch safety workflows: matching, moderation, return confirmation, and audit coverage.

create or replace function private.notify_opposite_match()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate record;
  match_score integer;
  notified_new_owner integer := 0;
begin
  if new.item_status <> 'active' or new.moderation_status <> 'visible' then return new; end if;

  for candidate in
    select i.*
    from public.lost_items i
    where i.id <> new.id
      and i.reporter_student_id is not null
      and i.reporter_student_id <> new.reporter_student_id
      and i.post_type <> new.post_type
      and i.category = new.category
      and i.item_status = 'active'
      and i.moderation_status = 'visible'
      and i.created_at > now() - interval '60 days'
    order by i.created_at desc
    limit 40
  loop
    match_score := 3;
    if lower(candidate.name) = lower(new.name)
       or lower(candidate.name) like '%' || lower(new.name) || '%'
       or lower(new.name) like '%' || lower(candidate.name) || '%' then match_score := match_score + 3; end if;
    if candidate.found_place <> '미상' and new.found_place <> '미상'
       and (lower(candidate.found_place) like '%' || lower(new.found_place) || '%'
         or lower(new.found_place) like '%' || lower(candidate.found_place) || '%') then match_score := match_score + 2; end if;
    if candidate.found_date is not null and new.found_date is not null
       and abs(candidate.found_date - new.found_date) <= 7 then match_score := match_score + 2; end if;
    if lower(candidate.feature) like '%' || lower(new.name) || '%'
       or lower(new.feature) like '%' || lower(candidate.name) || '%' then match_score := match_score + 1; end if;

    if match_score >= 5 then
      insert into public.student_notifications(student_id,item_id,message)
      values(candidate.reporter_student_id,new.id,'등록한 물건과 비슷한 ' || case when new.post_type='found' then '습득물' else '분실 신고' end || '이 올라왔어요: ' || new.name);

      if new.reporter_student_id is not null and notified_new_owner < 3 then
        insert into public.student_notifications(student_id,item_id,message)
        values(new.reporter_student_id,candidate.id,'등록한 물건과 비슷한 기존 게시물을 찾았어요: ' || candidate.name);
        notified_new_owner := notified_new_owner + 1;
      end if;
    end if;
  end loop;
  return new;
end $$;

create or replace function public.student_report_content(p_session_token text,p_target_type text,p_target_id text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;rid uuid;open_count integer;owner_id text;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.';end if;
  if p_target_type not in ('item','chat','user') then raise exception '신고 대상을 확인해 주세요.';end if;
  if char_length(btrim(p_reason)) not between 3 and 300 then raise exception '신고 사유를 3자 이상 입력해 주세요.';end if;
  if exists(select 1 from public.content_reports where reporter_id=sid and target_type=p_target_type and target_id=p_target_id and status='open') then
    raise exception '이미 신고한 대상입니다.';
  end if;
  insert into public.content_reports(reporter_id,target_type,target_id,reason) values(sid,p_target_type,p_target_id,btrim(p_reason)) returning id into rid;

  if p_target_type='item' then
    select count(distinct reporter_id) into open_count from public.content_reports where target_type='item' and target_id=p_target_id and status='open';
    if open_count >= 3 then
      update public.lost_items set moderation_status='hidden',updated_at=now() where id=p_target_id::uuid and moderation_status='visible' returning reporter_student_id into owner_id;
      if found then
        insert into public.admin_audit_log(admin_id,action,target,detail) values('SYSTEM','auto-hide-reported-item',p_target_id,open_count || '건의 신고 누적');
        if owner_id is not null then insert into public.student_notifications(student_id,item_id,message) values(owner_id,p_target_id::uuid,'신고가 누적되어 게시물이 관리자 확인 전까지 임시로 숨겨졌어요.'); end if;
      end if;
    end if;
  end if;
  return rid;
end $$;

create or replace function public.student_return_action(p_session_token text,p_request_id uuid,p_action text)
returns void language plpgsql security definer set search_path='' as $$
declare sid text;r public.return_requests%rowtype;
begin
  sid:=private.student_for_session(p_session_token);
  select * into r from public.return_requests where id=p_request_id for update;
  if sid is null or r.id is null or (sid<>r.student_id and sid<>r.owner_student_id) then raise exception '권한이 없습니다.';end if;
  if r.status in ('completed','rejected','cancelled') then raise exception '이미 종료된 반환 요청입니다.';end if;

  if p_action='accept' and sid=r.owner_student_id and r.status='requested' then
    update public.return_requests set status='chatting',updated_at=now() where id=r.id;
    insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(r.id,r.item_id,r.student_id,r.owner_student_id) on conflict do nothing;
  elsif p_action='meeting' and sid=r.owner_student_id and r.status in ('chatting','accepted') then
    update public.return_requests set status='meeting',updated_at=now() where id=r.id;
  elsif p_action='confirm-delivery' and sid=r.owner_student_id and r.status in ('chatting','meeting','accepted') and r.owner_confirmed_at is null then
    update public.return_requests set owner_confirmed_at=now(),updated_at=now() where id=r.id;
    insert into public.student_notifications(student_id,item_id,message) values(r.student_id,r.item_id,'물건을 보관한 학생이 전달 완료를 확인했어요. 물건을 받았다면 수령 확인을 눌러주세요.');
  elsif p_action='confirm-receipt' and sid=r.student_id and r.status in ('chatting','meeting','accepted') and r.requester_confirmed_at is null then
    update public.return_requests set requester_confirmed_at=now(),updated_at=now() where id=r.id;
    insert into public.student_notifications(student_id,item_id,message) values(r.owner_student_id,r.item_id,'요청한 학생이 물건 수령을 확인했어요. 전달했다면 전달 완료를 눌러주세요.');
  elsif p_action='reject' and sid=r.owner_student_id and r.status='requested' then
    update public.return_requests set status='rejected',updated_at=now() where id=r.id;
  elsif p_action='cancel' and sid=r.student_id and r.status='requested' then
    update public.return_requests set status='cancelled',updated_at=now() where id=r.id;
  else raise exception '현재 상태에서 처리할 수 없는 요청입니다.';end if;

  select * into r from public.return_requests where id=p_request_id;
  if r.owner_confirmed_at is not null and r.requester_confirmed_at is not null then
    update public.return_requests set status='completed',updated_at=now() where id=r.id;
    update public.lost_items set item_status='completed',completed_at=now(),updated_at=now() where id=r.item_id;
    update public.chat_rooms set status='closed' where return_request_id=r.id;
    insert into public.student_notifications(student_id,item_id,message) values(r.student_id,r.item_id,'양쪽 확인이 완료되어 분실물이 반환 완료 처리됐어요.');
    insert into public.student_notifications(student_id,item_id,message) values(r.owner_student_id,r.item_id,'양쪽 확인이 완료되어 분실물이 반환 완료 처리됐어요.');
  end if;
end $$;

create or replace function public.student_manage_own_item(p_session_token text,p_item_id uuid,p_action text)
returns void language plpgsql security definer set search_path='' as $$
declare sid text; affected integer := 0;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.'; end if;
  if p_action = 'delete' then
    delete from public.lost_items where id=p_item_id and reporter_student_id=sid;
    get diagnostics affected = row_count;
  elsif p_action = 'complete' then
    if exists(select 1 from public.return_requests where item_id=p_item_id and owner_student_id=sid and status not in ('completed','rejected','cancelled')) then
      raise exception '진행 중인 반환 요청에서 전달 완료를 눌러 양쪽 확인을 마쳐주세요.';
    end if;
    update public.lost_items set item_status='completed',completed_at=now(),updated_at=now() where id=p_item_id and reporter_student_id=sid and item_status='active';
    get diagnostics affected = row_count;
    if affected>0 then update public.chat_rooms set status='closed' where item_id=p_item_id; end if;
  else raise exception '잘못된 요청입니다.'; end if;
  if affected=0 then raise exception '처리할 수 없는 게시물입니다.'; end if;
end $$;

create or replace function public.student_admin_action(p_session_token text,p_action text,p_target text,p_value text default null)
returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  if p_action='account-status' then
    if p_value not in('approved','rejected') then raise exception '올바르지 않은 계정 상태입니다.';end if;
    update public.student_accounts set account_status=p_value where student_id=p_target and not is_student_admin;
    if p_value='rejected' then delete from public.student_sessions where student_id=p_target;end if;
  elsif p_action='reset-password' then
    if char_length(p_value) not between 8 and 72 then raise exception '새 비밀번호는 8자 이상으로 입력해 주세요.';end if;
    update public.student_accounts set password_hash=extensions.crypt(p_value,extensions.gen_salt('bf')) where student_id=p_target and not is_student_admin;
    if not found then raise exception '초기화할 수 없는 계정입니다.';end if;
    delete from public.student_sessions where student_id=p_target;
  elsif p_action='return-status' then update public.return_requests set status=p_value where id=p_target::uuid;
  elsif p_action='complete-item' then update public.lost_items set item_status='completed',completed_at=now(),updated_at=now() where id=p_target::uuid;
  elsif p_action='delete-item' then delete from public.lost_items where id=p_target::uuid;
  else raise exception '지원하지 않는 관리자 작업입니다.';end if;
  insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,p_action,p_target,left(coalesce(p_value,''),300));
end $$;

create or replace function public.student_admin_operations_data(p_session_token text,p_resource text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
  if p_resource='reports' then
    select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('report_count',(select count(distinct x.reporter_id) from public.content_reports x where x.target_type=r.target_type and x.target_id=r.target_id and x.status='open'),'auto_hidden',case when r.target_type='item' then exists(select 1 from public.lost_items i where i.id=r.target_id::uuid and i.moderation_status='hidden') else false end) order by r.created_at desc),'[]') into result from public.content_reports r;
  elsif p_resource='audit' then select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]') into result from (select * from public.admin_audit_log order by created_at desc limit 200) a;
  elsif p_resource='metrics' then select jsonb_build_object('todayPosts',(select count(*) from public.lost_items where created_at>=current_date),'openReports',(select count(*) from public.content_reports where status='open'),'autoHidden',(select count(*) from public.lost_items where moderation_status='hidden'),'expiredPosts',(select count(*) from public.lost_items where item_status='active' and expires_at<=now()),'pendingReturns',(select count(*) from public.return_requests where status not in('completed','rejected','cancelled'))) into result;
  else raise exception '지원하지 않는 관리자 조회입니다.';end if;
  return result;
end $$;

create or replace function public.student_admin_send_message(p_session_token text,p_chat_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;mid uuid;participant text;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  if char_length(btrim(p_message)) not between 1 and 500 then raise exception '메시지를 입력해 주세요.';end if;
  if not exists(select 1 from public.chat_rooms where id=p_chat_id) then raise exception '채팅방을 찾을 수 없습니다.';end if;
  insert into public.chat_messages(chat_room_id,sender_id,message,sent_as_admin) values(p_chat_id,sid,btrim(p_message),true) returning id into mid;
  for participant in select requester_id from public.chat_rooms where id=p_chat_id union select owner_id from public.chat_rooms where id=p_chat_id loop
    if participant<>sid then insert into public.student_notifications(student_id,message) values(participant,'관리자가 채팅 메시지를 보냈습니다.');end if;
  end loop;
  insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,'admin-chat-message',p_chat_id::text,'관리자 채팅 메시지 전송');
  return mid;
end $$;

create or replace function public.student_admin_update_item(p_session_token text,p_item_id uuid,p_name text,p_category text,p_found_place text,p_found_date date,p_feature text,p_storage_place text,p_photo_url text,p_post_type text,p_handoff_type text,p_return_location text)
returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  update public.lost_items set name=btrim(p_name),category=p_category,found_place=btrim(p_found_place),found_date=p_found_date,feature=btrim(p_feature),storage_place=coalesce(btrim(p_storage_place),''),photo_url=nullif(p_photo_url,''),post_type=p_post_type,handoff_type=nullif(p_handoff_type,''),return_location=nullif(btrim(p_return_location),''),updated_at=now() where id=p_item_id;
  if not found then raise exception '수정할 게시물을 찾을 수 없습니다.';end if;
  insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,'admin-update-item',p_item_id::text,left(btrim(p_name),120));
end $$;

revoke execute on function public.student_report_content(text,text,text,text),public.student_return_action(text,uuid,text),public.student_manage_own_item(text,uuid,text),public.student_admin_action(text,text,text,text),public.student_admin_operations_data(text,text),public.student_admin_send_message(text,uuid,text),public.student_admin_update_item(text,uuid,text,text,text,date,text,text,text,text,text,text) from public;
grant execute on function public.student_report_content(text,text,text,text),public.student_return_action(text,uuid,text),public.student_manage_own_item(text,uuid,text),public.student_admin_action(text,text,text,text),public.student_admin_operations_data(text,text),public.student_admin_send_message(text,uuid,text),public.student_admin_update_item(text,uuid,text,text,text,date,text,text,text,text,text,text) to anon,authenticated;
