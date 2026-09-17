alter table public.student_accounts add column if not exists failed_login_count integer not null default 0;
alter table public.student_accounts add column if not exists locked_until timestamptz;
alter table public.lost_items add column if not exists expires_at timestamptz not null default (now()+interval '30 days');
alter table public.lost_items add column if not exists moderation_status text not null default 'visible' check(moderation_status in('visible','hidden'));
alter table public.return_requests add column if not exists owner_confirmed_at timestamptz;
alter table public.return_requests add column if not exists requester_confirmed_at timestamptz;

create table if not exists public.content_reports(
  id uuid primary key default gen_random_uuid(), reporter_id text not null references public.student_accounts(student_id) on delete cascade,
  target_type text not null check(target_type in('item','chat','user')), target_id text not null, reason text not null,
  status text not null default 'open' check(status in('open','resolved','dismissed')), admin_note text, created_at timestamptz not null default now(), resolved_at timestamptz
);
create index if not exists content_reports_status_created_idx on public.content_reports(status,created_at desc);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from anon,authenticated;

create table if not exists public.admin_audit_log(
  id bigint generated always as identity primary key, admin_id text not null, action text not null, target text, detail text, created_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon,authenticated;

create or replace function private.prevent_school_spam() returns trigger language plpgsql security definer set search_path='' as $$
declare recent_count integer;
begin
  if tg_table_name='lost_items' then select count(*) into recent_count from public.lost_items where reporter_student_id=new.reporter_student_id and created_at>now()-interval '10 minutes';
  elsif tg_table_name='chat_messages' then select count(*) into recent_count from public.chat_messages where sender_id=new.sender_id and created_at>now()-interval '1 minute';
  else select count(*) into recent_count from public.inquiries where student_id=new.student_id and created_at>now()-interval '1 hour'; end if;
  if (tg_table_name='lost_items' and recent_count>=5) or (tg_table_name='chat_messages' and recent_count>=25) or (tg_table_name='inquiries' and recent_count>=5) then raise exception '짧은 시간에 너무 많이 등록했습니다. 잠시 후 다시 시도해 주세요.'; end if;
  return new;
end $$;
drop trigger if exists school_item_spam_guard on public.lost_items;
create trigger school_item_spam_guard before insert on public.lost_items for each row execute function private.prevent_school_spam();
drop trigger if exists school_chat_spam_guard on public.chat_messages;
create trigger school_chat_spam_guard before insert on public.chat_messages for each row execute function private.prevent_school_spam();
drop trigger if exists school_inquiry_spam_guard on public.inquiries;
create trigger school_inquiry_spam_guard before insert on public.inquiries for each row execute function private.prevent_school_spam();

create or replace function public.student_sign_in(p_student_id text,p_student_name text,p_password text) returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.student_accounts%rowtype;raw_token text;
begin
  select * into account from public.student_accounts where student_id=btrim(p_student_id) for update;
  if account.locked_until>now() then return jsonb_build_object('_error','로그인 시도가 많아 잠시 잠겼습니다. 10분 후 다시 시도해 주세요.'); end if;
  if account.student_id is null or account.student_name<>btrim(p_student_name) or account.password_hash<>extensions.crypt(p_password,account.password_hash) then
    if account.student_id is not null then update public.student_accounts set failed_login_count=failed_login_count+1,locked_until=case when failed_login_count+1>=5 then now()+interval '10 minutes' else null end where student_id=account.student_id; end if;
    return jsonb_build_object('_error','학번, 이름 또는 비밀번호가 맞지 않아요.');
  end if;
  if account.account_status='rejected' then raise exception '이용이 제한된 계정입니다. 관리자에게 문의해 주세요.';end if;
  raw_token:=gen_random_uuid()::text||gen_random_uuid()::text;
  insert into public.student_sessions(token_hash,student_id) values(encode(extensions.digest(raw_token,'sha256'),'hex'),account.student_id);
  update public.student_accounts set last_login_at=now(),failed_login_count=0,locked_until=null where student_id=account.student_id;
  return jsonb_build_object('token',raw_token,'studentId',account.student_id,'studentName',account.student_name,'isAdmin',account.is_student_admin);
end $$;

create or replace function public.student_notification_action(p_session_token text,p_action text,p_notification_id uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;
  if p_action='read' then update public.student_notifications set is_read=true where id=p_notification_id and student_id=sid;
  elsif p_action='read-all' then update public.student_notifications set is_read=true where student_id=sid;
  elsif p_action='delete-all' then delete from public.student_notifications where student_id=sid;
  else raise exception '지원하지 않는 알림 작업입니다.';end if;
end $$;

create or replace function public.student_renew_item(p_session_token text,p_item_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare sid text;begin sid:=private.student_for_session(p_session_token);update public.lost_items set expires_at=now()+interval '30 days',updated_at=now() where id=p_item_id and reporter_student_id=sid and item_status='active';if not found then raise exception '연장할 게시물을 찾을 수 없어요.';end if;end $$;

create or replace function public.student_report_content(p_session_token text,p_target_type text,p_target_id text,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;rid uuid;begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;if char_length(btrim(p_reason)) not between 3 and 300 then raise exception '신고 사유를 3자 이상 입력해 주세요.';end if;
insert into public.content_reports(reporter_id,target_type,target_id,reason) values(sid,p_target_type,p_target_id,btrim(p_reason)) returning id into rid;return rid;end $$;

create or replace function public.student_return_action(p_session_token text,p_request_id uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare sid text;r public.return_requests%rowtype;newstatus text;
begin sid:=private.student_for_session(p_session_token);select * into r from public.return_requests where id=p_request_id for update;if sid is null or (sid<>r.student_id and sid<>r.owner_student_id) then raise exception '권한이 없습니다.';end if;
  if p_action='accept' and sid=r.owner_student_id then update public.return_requests set status='chatting',updated_at=now() where id=r.id;insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(r.id,r.item_id,r.student_id,r.owner_student_id) on conflict do nothing;
  elsif p_action='meeting' and sid=r.owner_student_id then update public.return_requests set status='meeting',updated_at=now() where id=r.id;
  elsif p_action='confirm-delivery' and sid=r.owner_student_id then update public.return_requests set owner_confirmed_at=now(),updated_at=now() where id=r.id;
  elsif p_action='confirm-receipt' and sid=r.student_id then update public.return_requests set requester_confirmed_at=now(),updated_at=now() where id=r.id;
  elsif p_action='reject' and sid=r.owner_student_id then update public.return_requests set status='rejected',updated_at=now() where id=r.id;
  elsif p_action='cancel' and sid=r.student_id then update public.return_requests set status='cancelled',updated_at=now() where id=r.id;
  else raise exception '현재 상태에서 처리할 수 없는 요청입니다.';end if;
  select * into r from public.return_requests where id=p_request_id;
  if r.owner_confirmed_at is not null and r.requester_confirmed_at is not null and r.status<>'completed' then update public.return_requests set status='completed',updated_at=now() where id=r.id;update public.lost_items set item_status='completed',completed_at=now() where id=r.item_id;update public.chat_rooms set status='closed' where return_request_id=r.id;end if;
end $$;

create or replace function public.student_chat_messages(p_session_token text,p_chat_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;begin sid:=private.student_for_session(p_session_token);if not exists(select 1 from public.chat_rooms where id=p_chat_id and(owner_id=sid or requester_id=sid)) then raise exception '채팅방 접근 권한이 없습니다.';end if;
update public.chat_messages set read_at=now() where chat_room_id=p_chat_id and sender_id<>sid and read_at is null;
select coalesce(jsonb_agg(jsonb_build_object('id',id,'senderId',sender_id,'senderLabel',case when sent_as_admin then '관리자' else sender_id end,'sentAsAdmin',sent_as_admin,'message',message,'createdAt',created_at,'readAt',read_at,'mine',sender_id=sid) order by created_at),'[]') into result from public.chat_messages where chat_room_id=p_chat_id;return result;end $$;

create or replace function private.notify_opposite_match() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.student_notifications(student_id,item_id,message)
select distinct i.reporter_student_id,new.id,'등록한 물건과 비슷한 '||case when new.post_type='found' then '습득물' else '분실 신고' end||'이 올라왔습니다: '||new.name
from public.lost_items i where i.reporter_student_id is not null and i.reporter_student_id<>new.reporter_student_id and i.post_type<>new.post_type and i.category=new.category and i.item_status='active' and i.created_at>now()-interval '60 days' limit 20;return new;end $$;
drop trigger if exists notify_opposite_match on public.lost_items;
create trigger notify_opposite_match after insert on public.lost_items for each row execute function private.notify_opposite_match();

create or replace function public.student_admin_operations(p_session_token text,p_action text,p_target text,p_value text default null) returns void language plpgsql security definer set search_path='' as $$
declare sid text;begin sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
if p_action='report-resolve' then update public.content_reports set status=coalesce(p_value,'resolved'),resolved_at=now() where id=p_target::uuid;
elsif p_action='hide-item' then update public.lost_items set moderation_status='hidden' where id=p_target::uuid;
elsif p_action='restore-item' then update public.lost_items set moderation_status='visible' where id=p_target::uuid;
else raise exception '지원하지 않는 관리자 작업입니다.';end if;
insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,p_action,p_target,p_value);end $$;

create or replace function public.student_admin_operations_data(p_session_token text,p_resource text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;begin sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
if p_resource='reports' then select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]') into result from public.content_reports r;
elsif p_resource='audit' then select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]') into result from public.admin_audit_log a limit 200;
elsif p_resource='metrics' then select jsonb_build_object('todayPosts',(select count(*) from public.lost_items where created_at>=current_date),'openReports',(select count(*) from public.content_reports where status='open'),'expiredPosts',(select count(*) from public.lost_items where item_status='active' and expires_at<=now()),'pendingReturns',(select count(*) from public.return_requests where status not in('completed','rejected','cancelled'))) into result;
else raise exception '지원하지 않는 관리자 조회입니다.';end if;return result;end $$;

drop view if exists public.lost_items_public;
create view public.lost_items_public with(security_invoker=true) as select id,name,category,found_place,found_date,feature,storage_place,photo_url,private_question,claimed,claim_student_masked,claim_expires_at,post_type,reporter_masked,handoff_type,return_location,item_status,completed_at,created_at,updated_at,expires_at,moderation_status from public.lost_items where moderation_status='visible' and (item_status<>'active' or expires_at>now());
grant select on public.lost_items_public to anon,authenticated;
grant select(expires_at,moderation_status) on public.lost_items to anon,authenticated;

revoke execute on function public.student_notification_action(text,text,uuid),public.student_renew_item(text,uuid),public.student_report_content(text,text,text,text),public.student_admin_operations(text,text,text,text),public.student_admin_operations_data(text,text) from public;
grant execute on function public.student_notification_action(text,text,uuid),public.student_renew_item(text,uuid),public.student_report_content(text,text,text,text),public.student_admin_operations(text,text,text,text),public.student_admin_operations_data(text,text) to anon,authenticated;
