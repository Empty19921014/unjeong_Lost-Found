alter table public.push_subscriptions
  add column if not exists notify_new_items boolean not null default true;

create or replace function public.student_update_push_preferences(
  p_session_token text,
  p_notify_new_items boolean
) returns void
language plpgsql security definer set search_path=''
as $$
declare sid text;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료되었습니다.'; end if;
  update public.push_subscriptions
     set notify_new_items=coalesce(p_notify_new_items,true), updated_at=now()
   where student_id=sid;
end $$;

revoke execute on function public.student_update_push_preferences(text,boolean) from public;
grant execute on function public.student_update_push_preferences(text,boolean) to anon,authenticated;
