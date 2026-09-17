create or replace function public.student_account_action(p_session_token text,p_action text,p_current_password text default null,p_value text default null) returns void language plpgsql security definer set search_path='' as $$
declare sid text;account public.student_accounts%rowtype;
begin sid:=private.student_for_session(p_session_token);select * into account from public.student_accounts where student_id=sid for update;if sid is null then raise exception '로그인이 만료됐어요.';end if;
if p_action='change-password' then
  if account.password_hash<>extensions.crypt(p_current_password,account.password_hash) then raise exception '현재 비밀번호가 맞지 않아요.';end if;
  if char_length(p_value) not between 8 and 72 then raise exception '새 비밀번호는 8자 이상이어야 합니다.';end if;
  update public.student_accounts set password_hash=extensions.crypt(p_value,extensions.gen_salt('bf')) where student_id=sid;
  delete from public.student_sessions where student_id=sid and token_hash<>encode(extensions.digest(p_session_token,'sha256'),'hex');
elsif p_action='logout-all' then delete from public.student_sessions where student_id=sid;
elsif p_action='deactivate' then update public.student_accounts set account_status='rejected' where student_id=sid and not is_student_admin;delete from public.student_sessions where student_id=sid;
else raise exception '지원하지 않는 계정 작업입니다.';end if;end $$;

create or replace function public.student_report_chat(p_session_token text,p_chat_id uuid,p_message_id uuid,p_reason text,p_block boolean) returns void language plpgsql security definer set search_path='' as $$
declare sid text;otherid text;begin sid:=private.student_for_session(p_session_token);select case when owner_id=sid then requester_id when requester_id=sid then owner_id end into otherid from public.chat_rooms where id=p_chat_id;if otherid is null then raise exception '권한이 없습니다.';end if;
insert into public.chat_reports(chat_room_id,message_id,reporter_id,reason) values(p_chat_id,p_message_id,sid,btrim(p_reason));
insert into public.content_reports(reporter_id,target_type,target_id,reason) values(sid,'chat',p_chat_id::text,btrim(p_reason));
if p_block then insert into public.student_blocks values(sid,otherid,now()) on conflict do nothing;end if;end $$;

revoke execute on function public.student_account_action(text,text,text,text) from public;
grant execute on function public.student_account_action(text,text,text,text) to anon,authenticated;
