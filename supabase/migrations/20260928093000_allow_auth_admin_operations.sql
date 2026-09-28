create or replace function private.resolve_school_admin(p_session_token text) returns text language plpgsql security definer set search_path='' stable as $$
declare sid text;
begin
  sid := private.student_admin_for_session(p_session_token);
  if sid is null and coalesce(auth.jwt()->'app_metadata'->>'role','')='admin' then
    select student_id into sid from public.student_accounts where is_student_admin order by created_at limit 1;
  end if;
  return sid;
end $$;

create or replace function public.student_admin_announcement(p_session_token text,p_action text,p_announcement_id uuid default null,p_title text default null,p_body text default null) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text; result_id uuid;
begin sid:=private.resolve_school_admin(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
if p_action='create' then if char_length(btrim(coalesce(p_title,''))) not between 1 and 60 or char_length(btrim(coalesce(p_body,''))) not between 1 and 500 then raise exception '공지 제목과 내용을 확인해 주세요.';end if;insert into public.school_announcements(title,body,created_by) values(btrim(p_title),btrim(p_body),sid) returning id into result_id;
elsif p_action='delete' then update public.school_announcements set is_active=false,updated_at=now() where id=p_announcement_id and is_active returning id into result_id;if result_id is null then raise exception '삭제할 공지를 찾을 수 없습니다.';end if;
else raise exception '지원하지 않는 공지 작업입니다.';end if;
insert into public.admin_audit_log(admin_id,action,target,detail) values(sid,'announcement-'||p_action,result_id::text,left(coalesce(p_title,''),120));return result_id;end $$;

create or replace function public.student_admin_backup(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin sid:=private.resolve_school_admin(p_session_token);if sid is null then raise exception '관리자 권한이 필요합니다.';end if;
select jsonb_build_object('exportedAt',now(),'items',coalesce((select jsonb_agg(to_jsonb(i)-'created_by' order by i.created_at desc) from public.lost_items i),'[]'::jsonb),'accounts',coalesce((select jsonb_agg(jsonb_build_object('studentId',a.student_id,'studentName',a.student_name,'status',a.account_status,'isAdmin',a.is_student_admin,'createdAt',a.created_at,'lastLoginAt',a.last_login_at) order by a.created_at) from public.student_accounts a),'[]'::jsonb),'returns',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from public.return_requests r),'[]'::jsonb),'inquiries',coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from public.inquiries q),'[]'::jsonb),'announcements',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at desc) from public.school_announcements n),'[]'::jsonb),'audit',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from public.admin_audit_log l),'[]'::jsonb)) into result;
insert into public.admin_audit_log(admin_id,action,detail) values(sid,'data-backup','민감한 비밀번호·세션·푸시 키를 제외한 운영 백업');return result;end $$;
