create or replace function public.admin_reset_student_password(p_student_id text, p_new_password text)
returns void
language plpgsql
security definer
set search_path=''
as $$
begin
  if not public.is_admin() then raise exception '관리자 권한이 필요합니다.'; end if;
  if char_length(p_new_password) not between 8 and 72 then raise exception '새 비밀번호는 8자 이상으로 입력해 주세요.'; end if;

  update public.student_accounts
  set password_hash=extensions.crypt(p_new_password,extensions.gen_salt('bf'))
  where student_id=btrim(p_student_id);
  if not found then raise exception '학생 계정을 찾을 수 없습니다.'; end if;

  delete from public.student_sessions where student_id=btrim(p_student_id);
end
$$;

revoke execute on function public.admin_reset_student_password(text,text) from public,anon;
grant execute on function public.admin_reset_student_password(text,text) to authenticated;
