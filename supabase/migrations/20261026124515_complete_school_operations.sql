-- Complete the school operations workflow without changing existing user data.

alter table public.return_requests
  add column if not exists meeting_at timestamptz,
  add column if not exists meeting_place text;

alter table public.student_accounts
  add column if not exists posting_restricted_until timestamptz;

create index if not exists return_requests_meeting_at_idx on public.return_requests(meeting_at) where meeting_at is not null;
create index if not exists student_accounts_posting_restricted_idx on public.student_accounts(posting_restricted_until) where posting_restricted_until is not null;

create or replace function private.notify_student_admins(
  p_message text,
  p_item_id uuid default null,
  p_exclude_one text default null,
  p_exclude_two text default null
) returns void language sql security definer set search_path='' as $$
  insert into public.student_notifications(student_id,item_id,message)
  select a.student_id,p_item_id,p_message
  from public.student_accounts a
  where a.is_student_admin
    and a.account_status='approved'
    and a.student_id is distinct from p_exclude_one
    and a.student_id is distinct from p_exclude_two;
$$;

create or replace function private.notify_admin_new_item()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.notify_student_admins(
    '새 ' || case when new.post_type='found' then '습득물' else '분실 신고' end || ' 게시물이 등록됐어요: ' || new.name,
    new.id
  );
  insert into public.admin_audit_log(admin_id,action,target,detail)
  values('SYSTEM','student-create-item',new.id::text,new.name);
  return new;
end $$;

drop trigger if exists notify_admin_new_item on public.lost_items;
create trigger notify_admin_new_item after insert on public.lost_items
for each row execute function private.notify_admin_new_item();

create or replace function private.notify_admin_new_chat()
returns trigger language plpgsql security definer set search_path='' as $$
declare item_name text;
begin
  select name into item_name from public.lost_items where id=new.item_id;
  perform private.notify_student_admins(
    '학생 간 새 채팅이 시작됐어요: ' || coalesce(item_name,'분실물'),
    new.item_id,
    new.requester_id,
    new.owner_id
  );
  insert into public.admin_audit_log(admin_id,action,target,detail)
  values('SYSTEM','student-chat-started',new.id::text,coalesce(item_name,'분실물'));
  return new;
end $$;

drop trigger if exists notify_admin_new_chat on public.chat_rooms;
create trigger notify_admin_new_chat after insert on public.chat_rooms
for each row execute function private.notify_admin_new_chat();

create or replace function private.notify_admin_item_completed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.item_status is distinct from 'completed' and new.item_status='completed' then
    perform private.notify_student_admins('분실물이 반환 완료 처리됐어요: ' || new.name,new.id);
    insert into public.admin_audit_log(admin_id,action,target,detail)
    values('SYSTEM','student-complete-item',new.id::text,new.name);
  end if;
  return new;
end $$;

drop trigger if exists notify_admin_item_completed on public.lost_items;
create trigger notify_admin_item_completed after update of item_status on public.lost_items
for each row execute function private.notify_admin_item_completed();

create or replace function private.guard_restricted_posting()
returns trigger language plpgsql security definer set search_path='' as $$
declare restricted_until timestamptz;
begin
  if new.reporter_student_id is null then return new; end if;
  select posting_restricted_until into restricted_until
  from public.student_accounts where student_id=new.reporter_student_id;
  if restricted_until is not null and restricted_until>now() then
    raise exception '신고 누적으로 게시물 등록이 일시 제한됐어요. 관리자에게 문의해 주세요.';
  end if;
  if (select count(*) from public.lost_items where reporter_student_id=new.reporter_student_id and created_at>now()-interval '1 hour')>=8 then
    raise exception '한 시간 동안 등록할 수 있는 게시물 수를 초과했어요. 잠시 후 다시 시도해 주세요.';
  end if;
  return new;
end $$;

drop trigger if exists guard_restricted_posting on public.lost_items;
create trigger guard_restricted_posting before insert on public.lost_items
for each row execute function private.guard_restricted_posting();

create or replace function public.student_report_content(p_session_token text,p_target_type text,p_target_id text,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;rid uuid;open_count integer;owner_id text;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.';end if;
  if p_target_type not in ('item','chat','user') then raise exception '신고 대상을 확인해 주세요.';end if;
  if char_length(btrim(p_reason)) not between 3 and 300 then raise exception '신고 사유를 3자 이상 입력해 주세요.';end if;
  if p_target_type='user' and p_target_id=sid then raise exception '자신을 신고할 수 없어요.';end if;
  if exists(select 1 from public.content_reports where reporter_id=sid and target_type=p_target_type and target_id=p_target_id and status='open') then
    raise exception '이미 신고한 대상입니다.';
  end if;
  insert into public.content_reports(reporter_id,target_type,target_id,reason) values(sid,p_target_type,p_target_id,btrim(p_reason)) returning id into rid;

  select count(distinct reporter_id) into open_count
  from public.content_reports where target_type=p_target_type and target_id=p_target_id and status='open';

  if p_target_type='item' and open_count>=3 then
    update public.lost_items set moderation_status='hidden',updated_at=now()
    where id=p_target_id::uuid and moderation_status='visible' returning reporter_student_id into owner_id;
    if found then
      insert into public.admin_audit_log(admin_id,action,target,detail) values('SYSTEM','auto-hide-reported-item',p_target_id,open_count || '건의 신고 누적');
      if owner_id is not null then insert into public.student_notifications(student_id,item_id,message) values(owner_id,p_target_id::uuid,'신고가 누적되어 게시물이 관리자 확인 전까지 임시로 숨겨졌어요.'); end if;
    end if;
  elsif p_target_type='user' and open_count>=3 then
    update public.student_accounts set posting_restricted_until=greatest(coalesce(posting_restricted_until,now()),now()+interval '24 hours')
    where student_id=p_target_id and not is_student_admin;
    if found then
      delete from public.student_sessions where student_id=p_target_id;
      insert into public.admin_audit_log(admin_id,action,target,detail) values('SYSTEM','auto-restrict-reported-user',p_target_id,open_count || '건의 신고 누적 · 24시간 제한');
    end if;
  end if;
  perform private.notify_student_admins('새 신고가 접수됐어요: ' || p_target_type || ' · ' || left(btrim(p_reason),80));
  return rid;
end $$;

create or replace function public.student_schedule_return(
  p_session_token text,
  p_request_id uuid,
  p_meeting_at timestamptz,
  p_meeting_place text
) returns void language plpgsql security definer set search_path='' as $$
declare sid text;r public.return_requests%rowtype;other_id text;
begin
  sid:=private.student_for_session(p_session_token);
  select * into r from public.return_requests where id=p_request_id for update;
  if sid is null or r.id is null or sid not in(r.student_id,r.owner_student_id) then raise exception '권한이 없습니다.';end if;
  if r.status not in('accepted','chatting','meeting') then raise exception '현재 상태에서는 반환 약속을 정할 수 없어요.';end if;
  if p_meeting_at<=now() or p_meeting_at>now()+interval '30 days' then raise exception '30일 안의 미래 시간을 선택해 주세요.';end if;
  if char_length(btrim(coalesce(p_meeting_place,''))) not between 2 and 100 then raise exception '반환 장소를 2자 이상 입력해 주세요.';end if;
  update public.return_requests set meeting_at=p_meeting_at,meeting_place=btrim(p_meeting_place),status='meeting',updated_at=now() where id=r.id;
  other_id:=case when sid=r.student_id then r.owner_student_id else r.student_id end;
  insert into public.student_notifications(student_id,item_id,message)
  values(other_id,r.item_id,'반환 약속이 정해졌어요: ' || to_char(p_meeting_at at time zone 'Asia/Seoul','MM월 DD일 HH24:MI') || ' · ' || btrim(p_meeting_place));
  insert into public.admin_audit_log(admin_id,action,target,detail)
  values('SYSTEM','return-meeting-scheduled',r.id::text,to_char(p_meeting_at at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI') || ' · ' || btrim(p_meeting_place));
end $$;

create or replace function private.process_item_expiry_reminders()
returns jsonb language plpgsql security definer set search_path='' as $$
declare reminded integer:=0;expired integer:=0;item record;
begin
  for item in select id,name,reporter_student_id,expires_at from public.lost_items
    where item_status='active' and moderation_status='visible' and reporter_student_id is not null
      and expires_at>now() and expires_at<=now()+interval '3 days'
  loop
    if not exists(select 1 from public.student_notifications n where n.student_id=item.reporter_student_id and n.item_id=item.id and n.message like '게시 기간이 3일 이내에 끝나요:%' and n.created_at>now()-interval '7 days') then
      insert into public.student_notifications(student_id,item_id,message) values(item.reporter_student_id,item.id,'게시 기간이 3일 이내에 끝나요: ' || item.name || ' · 필요하면 마이페이지에서 30일 연장해 주세요.');
      reminded:=reminded+1;
    end if;
  end loop;
  update public.lost_items set moderation_status='hidden',updated_at=now()
  where item_status='active' and moderation_status='visible' and expires_at<=now();
  get diagnostics expired=row_count;
  return jsonb_build_object('reminded',reminded,'expiredHidden',expired);
end $$;

do $$ begin
  if exists(select 1 from cron.job where jobname='school-item-expiry-reminders') then perform cron.unschedule('school-item-expiry-reminders'); end if;
  perform cron.schedule('school-item-expiry-reminders','0 */6 * * *','select private.process_item_expiry_reminders()');
end $$;

create or replace function public.student_admin_operations_data(p_session_token text,p_resource text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
  if p_resource='reports' then
    select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('report_count',(select count(distinct x.reporter_id) from public.content_reports x where x.target_type=r.target_type and x.target_id=r.target_id and x.status='open'),'auto_hidden',case when r.target_type='item' then exists(select 1 from public.lost_items i where i.id=r.target_id::uuid and i.moderation_status='hidden') else false end) order by r.created_at desc),'[]') into result from public.content_reports r;
  elsif p_resource='audit' then select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]') into result from (select * from public.admin_audit_log order by created_at desc limit 200) a;
  elsif p_resource='metrics' then
    select jsonb_build_object(
      'todayPosts',(select count(*) from public.lost_items where created_at>=current_date),
      'weekPosts',(select count(*) from public.lost_items where created_at>=now()-interval '7 days'),
      'weekReturns',(select count(*) from public.lost_items where completed_at>=now()-interval '7 days'),
      'averageReturnHours',(select coalesce(round(avg(extract(epoch from (completed_at-created_at))/3600)::numeric,1),0) from public.lost_items where completed_at is not null and completed_at>=now()-interval '30 days'),
      'openReports',(select count(*) from public.content_reports where status='open'),
      'restrictedUsers',(select count(*) from public.student_accounts where posting_restricted_until>now()),
      'autoHidden',(select count(*) from public.lost_items where moderation_status='hidden'),
      'expiredPosts',(select count(*) from public.lost_items where item_status='active' and expires_at<=now()),
      'pendingReturns',(select count(*) from public.return_requests where status not in('completed','rejected','cancelled'))
    ) into result;
  else raise exception '지원하지 않는 관리자 조회입니다.';end if;
  return result;
end $$;

revoke execute on function public.student_schedule_return(text,uuid,timestamptz,text) from public;
grant execute on function public.student_schedule_return(text,uuid,timestamptz,text) to anon,authenticated;
revoke execute on function private.notify_student_admins(text,uuid,text,text) from public;
revoke execute on function private.process_item_expiry_reminders() from public;
