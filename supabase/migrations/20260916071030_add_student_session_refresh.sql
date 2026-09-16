create or replace function public.student_refresh_session(p_session_token text)
returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare
  refreshed boolean;
begin
  update public.student_sessions s
  set expires_at=now()+interval '30 days'
  from public.student_accounts a
  where s.token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex')
    and s.student_id=a.student_id
    and s.expires_at>now()
    and a.account_status='approved';
  refreshed:=found;
  return refreshed;
end
$$;

revoke execute on function public.student_refresh_session(text) from public;
grant execute on function public.student_refresh_session(text) to anon,authenticated;
