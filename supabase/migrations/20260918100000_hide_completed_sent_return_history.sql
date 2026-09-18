alter table public.return_requests add column if not exists requester_hidden_at timestamptz;

create or replace function public.student_delete_sent_return_history(p_session_token text,p_request_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료되었어요.';end if;
  update public.return_requests set requester_hidden_at=now(),updated_at=now()
  where id=p_request_id and student_id=sid and status='completed';
  if not found then raise exception '완료된 본인의 반환 요청만 삭제할 수 있어요.';end if;
end $$;

revoke execute on function public.student_delete_sent_return_history(text,uuid) from public;
grant execute on function public.student_delete_sent_return_history(text,uuid) to anon,authenticated;
