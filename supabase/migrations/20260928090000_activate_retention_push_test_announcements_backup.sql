create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.school_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  is_active boolean not null default true,
  created_by text not null references public.student_accounts(student_id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists school_announcements_active_created_idx on public.school_announcements(is_active, created_at desc);
alter table public.school_announcements enable row level security;
drop policy if exists school_announcements_public_read on public.school_announcements;
create policy school_announcements_public_read on public.school_announcements for select to anon, authenticated using (is_active);
revoke all on public.school_announcements from anon, authenticated;
grant select(id,title,body,is_active,created_at,updated_at) on public.school_announcements to anon, authenticated;

create or replace function public.student_admin_announcement(
  p_session_token text,
  p_action text,
  p_announcement_id uuid default null,
  p_title text default null,
  p_body text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text; result_id uuid;
begin
  sid := private.student_admin_for_session(p_session_token);
  if sid is null then raise exception '관리자 권한이 필요합니다.'; end if;
  if p_action = 'create' then
    if char_length(btrim(coalesce(p_title,''))) not between 1 and 60 or char_length(btrim(coalesce(p_body,''))) not between 1 and 500 then
      raise exception '공지 제목과 내용을 확인해 주세요.';
    end if;
    insert into public.school_announcements(title,body,created_by) values(btrim(p_title),btrim(p_body),sid) returning id into result_id;
  elsif p_action = 'delete' then
    update public.school_announcements set is_active=false,updated_at=now() where id=p_announcement_id and is_active returning id into result_id;
    if result_id is null then raise exception '삭제할 공지를 찾을 수 없습니다.'; end if;
  else raise exception '지원하지 않는 공지 작업입니다.';
  end if;
  insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,'announcement-'||p_action,result_id::text,left(coalesce(p_title,''),120));
  return result_id;
end $$;

create or replace function public.student_send_test_push(p_session_token text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text; notification_id uuid;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.'; end if;
  if not exists(select 1 from public.push_subscriptions where student_id=sid) then raise exception '먼저 이 기기에서 푸시 알림을 켜주세요.'; end if;
  if exists(select 1 from public.student_notifications where student_id=sid and message='푸시 알림 테스트가 정상적으로 전송되었습니다.' and created_at>now()-interval '1 minute') then
    raise exception '테스트 알림은 1분 후 다시 보낼 수 있어요.';
  end if;
  insert into public.student_notifications(student_id,message) values(sid,'푸시 알림 테스트가 정상적으로 전송되었습니다.') returning id into notification_id;
  return notification_id;
end $$;

create or replace function public.student_admin_backup(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text; result jsonb;
begin
  sid := private.student_admin_for_session(p_session_token);
  if sid is null then raise exception '관리자 권한이 필요합니다.'; end if;
  select jsonb_build_object(
    'exportedAt', now(),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'created_by' order by i.created_at desc) from public.lost_items i),'[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('studentId',a.student_id,'studentName',a.student_name,'status',a.account_status,'isAdmin',a.is_student_admin,'createdAt',a.created_at,'lastLoginAt',a.last_login_at) order by a.created_at) from public.student_accounts a),'[]'::jsonb),
    'returns', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from public.return_requests r),'[]'::jsonb),
    'inquiries', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from public.inquiries q),'[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from public.school_announcements n),'[]'::jsonb),
    'audit', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from public.admin_audit_log l),'[]'::jsonb)
  ) into result;
  insert into public.admin_audit_log(admin_id,action,detail) values(sid,'data-backup','민감한 비밀번호·세션·푸시 키를 제외한 운영 백업');
  return result;
end $$;

create or replace function private.cleanup_school_data() returns jsonb language plpgsql security definer set search_path='' as $$
declare sessions_count integer; notifications_count integer; inquiries_count integer; reports_count integer; audit_count integer; claims_count integer; hidden_count integer;
begin
  delete from public.student_sessions where expires_at < now(); get diagnostics sessions_count = row_count;
  delete from public.student_notifications where created_at < now()-interval '90 days'; get diagnostics notifications_count = row_count;
  delete from public.claim_requests where expires_at < now()-interval '7 days'; get diagnostics claims_count = row_count;
  delete from public.inquiries where created_at < now()-interval '365 days'; get diagnostics inquiries_count = row_count;
  delete from public.content_reports where status in('resolved','dismissed') and resolved_at < now()-interval '365 days'; get diagnostics reports_count = row_count;
  delete from public.admin_audit_log where created_at < now()-interval '365 days'; get diagnostics audit_count = row_count;
  update public.lost_items set moderation_status='hidden',updated_at=now() where item_status='active' and expires_at<=now() and moderation_status='visible'; get diagnostics hidden_count = row_count;
  return jsonb_build_object('expiredSessions',sessions_count,'oldNotifications',notifications_count,'oldClaims',claims_count,'oldInquiries',inquiries_count,'oldReports',reports_count,'oldAudit',audit_count,'expiredItemsHidden',hidden_count);
end $$;

do $$ begin
  if exists(select 1 from cron.job where jobname='school-data-retention-daily') then perform cron.unschedule('school-data-retention-daily'); end if;
  perform cron.schedule('school-data-retention-daily','20 18 * * *','select private.cleanup_school_data()');
end $$;

revoke execute on function public.student_admin_announcement(text,text,uuid,text,text), public.student_send_test_push(text), public.student_admin_backup(text) from public;
grant execute on function public.student_admin_announcement(text,text,uuid,text,text), public.student_send_test_push(text), public.student_admin_backup(text) to anon, authenticated;
