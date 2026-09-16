alter table public.student_accounts add column if not exists is_student_admin boolean not null default false;
alter table public.chat_messages add column if not exists sent_as_admin boolean not null default false;
update public.student_accounts set is_student_admin=true,account_status='approved'
where student_id='21017' and student_name='권현빈';

create or replace function private.student_admin_for_session(p_token text)
returns text language sql security definer set search_path='' as $$
  select a.student_id
  from public.student_sessions s
  join public.student_accounts a on a.student_id=s.student_id
  where s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
    and s.expires_at>now() and a.account_status='approved' and a.is_student_admin
$$;
revoke execute on function private.student_admin_for_session(text) from public,anon,authenticated;

create or replace function public.student_sign_up(p_student_id text,p_student_name text,p_password text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean_id text:=btrim(p_student_id);clean_name text:=btrim(p_student_name);raw_token text;
begin
  if clean_id!~'^[0-9]{4,12}$' then raise exception '학번은 숫자 4~12자리로 입력해 주세요.';end if;
  if char_length(clean_name) not between 2 and 20 then raise exception '이름을 정확히 입력해 주세요.';end if;
  if char_length(p_password) not between 8 and 72 then raise exception '비밀번호는 8자 이상으로 입력해 주세요.';end if;
  begin
    insert into public.student_accounts(student_id,student_name,password_hash,account_status,privacy_consented_at)
    values(clean_id,clean_name,extensions.crypt(p_password,extensions.gen_salt('bf')),'approved',now());
  exception when unique_violation then raise exception '이미 가입된 학번입니다. 기존 계정으로 로그인해 주세요.';end;
  raw_token:=gen_random_uuid()::text||gen_random_uuid()::text;
  insert into public.student_sessions(token_hash,student_id) values(encode(extensions.digest(raw_token,'sha256'),'hex'),clean_id);
  insert into public.student_notifications(student_id,message)
  select student_id,clean_id||' '||clean_name||' 학생이 새로 가입했습니다.' from public.student_accounts where is_student_admin and student_id<>clean_id;
  return jsonb_build_object('token',raw_token,'studentId',clean_id,'studentName',clean_name,'isAdmin',false);
end $$;

create or replace function public.student_sign_in(p_student_id text,p_student_name text,p_password text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.student_accounts%rowtype;raw_token text;
begin
  select * into account from public.student_accounts where student_id=btrim(p_student_id);
  if account.student_id is null or account.student_name<>btrim(p_student_name) or account.password_hash<>extensions.crypt(p_password,account.password_hash) then raise exception '학번, 이름 또는 비밀번호가 맞지 않아요.';end if;
  if account.account_status='rejected' then raise exception '이용이 제한된 계정입니다. 관리자에게 문의해 주세요.';end if;
  raw_token:=gen_random_uuid()::text||gen_random_uuid()::text;
  insert into public.student_sessions(token_hash,student_id) values(encode(extensions.digest(raw_token,'sha256'),'hex'),account.student_id);
  update public.student_accounts set last_login_at=now() where student_id=account.student_id;
  return jsonb_build_object('token',raw_token,'studentId',account.student_id,'studentName',account.student_name,'isAdmin',account.is_student_admin);
end $$;

drop function if exists public.student_refresh_session(text);
create function public.student_refresh_session(p_session_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.student_accounts%rowtype;
begin
  update public.student_sessions s set expires_at=now()+interval '30 days'
  from public.student_accounts a
  where s.token_hash=encode(extensions.digest(p_session_token,'sha256'),'hex') and s.student_id=a.student_id and s.expires_at>now() and a.account_status='approved'
  returning a.* into account;
  if account.student_id is null then return null;end if;
  return jsonb_build_object('studentId',account.student_id,'studentName',account.student_name,'isAdmin',account.is_student_admin);
end $$;

create or replace function public.student_admin_data(p_session_token text,p_resource text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  if p_resource='claims' then select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]') into result from public.claim_requests c where c.expires_at>now();
  elsif p_resource='inquiries' then select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at desc),'[]') into result from public.inquiries i;
  elsif p_resource='accounts' then select coalesce(jsonb_agg(jsonb_build_object('student_id',a.student_id,'student_name',a.student_name,'account_status',a.account_status,'is_student_admin',a.is_student_admin,'created_at',a.created_at) order by a.created_at desc),'[]') into result from public.student_accounts a;
  elsif p_resource='returns' then select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('lost_items',jsonb_build_object('name',i.name)) order by r.created_at desc),'[]') into result from public.return_requests r join public.lost_items i on i.id=r.item_id;
  elsif p_resource='chats' then select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'status',c.status,'created_at',c.created_at,'requester_id',c.requester_id,'owner_id',c.owner_id,'lost_items',jsonb_build_object('name',i.name),'chat_messages',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from public.chat_messages m where m.chat_room_id=c.id),'[]'::jsonb)) order by c.created_at desc),'[]') into result from public.chat_rooms c join public.lost_items i on i.id=c.item_id;
  else raise exception '지원하지 않는 관리자 조회입니다.';end if;
  return result;
end $$;

create or replace function public.student_admin_action(p_session_token text,p_action text,p_target text,p_value text default null)
returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_admin_for_session(p_session_token);if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  if p_action='account-status' then
    if p_value not in('approved','rejected') then raise exception '올바르지 않은 계정 상태입니다.';end if;
    update public.student_accounts set account_status=p_value where student_id=p_target and not is_student_admin;
    if p_value='rejected' then delete from public.student_sessions where student_id=p_target;end if;
  elsif p_action='reset-password' then
    if char_length(p_value) not between 8 and 72 then raise exception '새 비밀번호는 8자 이상으로 입력해 주세요.';end if;
    update public.student_accounts set password_hash=extensions.crypt(p_value,extensions.gen_salt('bf')) where student_id=p_target and not is_student_admin;
    if not found then raise exception '초기화할 수 없는 계정입니다.';end if;
    delete from public.student_sessions where student_id=p_target;
  elsif p_action='return-status' then update public.return_requests set status=p_value where id=p_target::uuid;
  elsif p_action='complete-item' then update public.lost_items set item_status='completed',completed_at=now() where id=p_target::uuid;
  elsif p_action='delete-item' then delete from public.lost_items where id=p_target::uuid;
  else raise exception '지원하지 않는 관리자 작업입니다.';end if;
end $$;

create or replace function public.student_admin_send_message(p_session_token text,p_chat_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;mid uuid;participant text;
begin
  sid:=private.student_admin_for_session(p_session_token);
  if sid is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  if char_length(btrim(p_message)) not between 1 and 500 then raise exception '메시지를 입력해 주세요.';end if;
  if not exists(select 1 from public.chat_rooms where id=p_chat_id) then raise exception '채팅방을 찾을 수 없습니다.';end if;
  insert into public.chat_messages(chat_room_id,sender_id,message,sent_as_admin)
  values(p_chat_id,sid,btrim(p_message),true) returning id into mid;
  for participant in select requester_id from public.chat_rooms where id=p_chat_id union select owner_id from public.chat_rooms where id=p_chat_id loop
    if participant<>sid then insert into public.student_notifications(student_id,message) values(participant,'관리자가 채팅 메시지를 보냈습니다.');end if;
  end loop;
  return mid;
end $$;

create or replace function public.student_chat_messages(p_session_token text,p_chat_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin
  sid:=private.student_for_session(p_session_token);
  if not exists(select 1 from public.chat_rooms where id=p_chat_id and (owner_id=sid or requester_id=sid)) then raise exception '채팅방 접근 권한이 없습니다.';end if;
  update public.chat_messages set read_at=now() where chat_room_id=p_chat_id and sender_id<>sid and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'senderId',sender_id,'senderLabel',case when sent_as_admin then '관리자' else sender_id end,'sentAsAdmin',sent_as_admin,'message',message,'createdAt',created_at,'mine',sender_id=sid) order by created_at),'[]') into result from public.chat_messages where chat_room_id=p_chat_id;
  return result;
end $$;

create or replace function public.student_admin_update_item(p_session_token text,p_item_id uuid,p_name text,p_category text,p_found_place text,p_found_date date,p_feature text,p_storage_place text,p_photo_url text,p_post_type text,p_handoff_type text,p_return_location text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if private.student_admin_for_session(p_session_token) is null then raise exception '학생 관리자 권한이 필요합니다.';end if;
  update public.lost_items set name=btrim(p_name),category=p_category,found_place=btrim(p_found_place),found_date=p_found_date,feature=btrim(p_feature),storage_place=coalesce(btrim(p_storage_place),''),photo_url=nullif(p_photo_url,''),post_type=p_post_type,handoff_type=nullif(p_handoff_type,''),return_location=nullif(btrim(p_return_location),''),updated_at=now() where id=p_item_id;
end $$;

revoke execute on function public.student_sign_up(text,text,text),public.student_sign_in(text,text,text),public.student_refresh_session(text),public.student_admin_data(text,text),public.student_admin_action(text,text,text,text),public.student_admin_update_item(text,uuid,text,text,text,date,text,text,text,text,text,text),public.student_admin_send_message(text,uuid,text),public.student_chat_messages(text,uuid) from public;
grant execute on function public.student_sign_up(text,text,text),public.student_sign_in(text,text,text),public.student_refresh_session(text),public.student_admin_data(text,text),public.student_admin_action(text,text,text,text),public.student_admin_update_item(text,uuid,text,text,text,date,text,text,text,text,text,text),public.student_admin_send_message(text,uuid,text),public.student_chat_messages(text,uuid) to anon,authenticated;
