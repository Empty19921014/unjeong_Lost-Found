alter table public.inquiries
  add column if not exists admin_reply text,
  add column if not exists replied_at timestamptz,
  add column if not exists replied_by text references public.student_accounts(student_id) on delete set null;

create or replace function public.student_admin_reply_inquiry(
  p_session_token text,
  p_inquiry_id uuid,
  p_reply text
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  admin_id text;
  recipient_id text;
begin
  admin_id:=private.student_admin_for_session(p_session_token);
  if admin_id is null then raise exception '학생 관리자 권한이 필요합니다.'; end if;
  if char_length(btrim(p_reply)) not between 1 and 500 then raise exception '답변은 1자 이상 500자 이하로 입력해 주세요.'; end if;

  update public.inquiries
  set admin_reply=btrim(p_reply),replied_at=now(),replied_by=admin_id
  where id=p_inquiry_id
  returning student_id into recipient_id;
  if recipient_id is null then raise exception '답변할 문의를 찾을 수 없습니다.'; end if;

  insert into public.student_notifications(student_id,message)
  values(recipient_id,'문의 답변이 도착했습니다: '||btrim(p_reply));

  insert into public.admin_audit_log(admin_id,action,target,detail)
  values(admin_id,'inquiry-reply',p_inquiry_id::text,'문의 답변 등록');
end $$;

revoke execute on function public.student_admin_reply_inquiry(text,uuid,text) from public;
grant execute on function public.student_admin_reply_inquiry(text,uuid,text) to anon,authenticated;
