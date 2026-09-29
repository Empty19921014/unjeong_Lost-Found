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
