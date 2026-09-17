create or replace function public.student_delete_notification(
  p_session_token text,
  p_notification_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid text;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then
    raise exception '로그인이 만료됐어요.';
  end if;

  delete from public.student_notifications
  where id = p_notification_id
    and student_id = sid;

  if not found then
    raise exception '삭제할 알림을 찾을 수 없어요.';
  end if;
end;
$$;

revoke execute on function public.student_delete_notification(text, uuid) from public;
grant execute on function public.student_delete_notification(text, uuid) to anon, authenticated;
