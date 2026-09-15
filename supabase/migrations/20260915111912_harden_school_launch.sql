alter table public.student_accounts add column if not exists account_status text;
update public.student_accounts set account_status='approved' where account_status is null;
alter table public.student_accounts alter column account_status set default 'pending';
alter table public.student_accounts alter column account_status set not null;
alter table public.student_accounts drop constraint if exists student_accounts_account_status_check;
alter table public.student_accounts add constraint student_accounts_account_status_check check(account_status in ('pending','approved','rejected'));
alter table public.student_accounts add column if not exists privacy_consented_at timestamptz;
update public.student_accounts set privacy_consented_at=coalesce(privacy_consented_at,created_at);

create or replace function private.prepare_lost_report()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.reporter_student_id is not null and new.reporter_name is not null then
    new.reporter_masked:=case when new.reporter_anonymous then '익명' else new.reporter_student_id||' · '||private.mask_reporter_name(new.reporter_name) end;
  end if;
  if not public.is_admin() then
    if new.reporter_student_id is null or new.reporter_name is null then raise exception '학번과 이름을 입력해주세요.';end if;
    if new.post_type='found' then
      if new.handoff_type is null or new.return_location is null then raise exception '보관 방법과 위치를 입력해주세요.';end if;
      new.storage_place:=new.return_location;
    else
      new.storage_place:='';new.private_question:=null;new.claimed:=false;
    end if;
  end if;
  return new;
end $$;

create or replace function public.student_sign_up(p_student_id text, p_student_name text, p_password text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare clean_id text:=btrim(p_student_id);clean_name text:=btrim(p_student_name);
begin
  if clean_id !~ '^[0-9]{4,12}$' then raise exception '학번은 숫자 4~12자리로 입력해 주세요.';end if;
  if char_length(clean_name) not between 2 and 20 then raise exception '이름을 정확히 입력해 주세요.';end if;
  if char_length(p_password) not between 8 and 72 then raise exception '비밀번호는 8자 이상으로 입력해 주세요.';end if;
  begin
    insert into public.student_accounts(student_id,student_name,password_hash,account_status,privacy_consented_at)
    values(clean_id,clean_name,extensions.crypt(p_password,extensions.gen_salt('bf')),'pending',now());
  exception when unique_violation then raise exception '이미 가입된 학번입니다. 기존 계정으로 로그인해 주세요.';end;
  return jsonb_build_object('pending',true,'studentId',clean_id,'studentName',clean_name);
end $$;

create or replace function public.student_sign_in(p_student_id text,p_student_name text,p_password text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.student_accounts%rowtype;raw_token text;
begin
  select * into account from public.student_accounts where student_id=btrim(p_student_id);
  if account.student_id is null or account.student_name<>btrim(p_student_name) or account.password_hash<>extensions.crypt(p_password,account.password_hash) then
    raise exception '학번, 이름 또는 비밀번호가 맞지 않아요.';
  end if;
  if account.account_status='pending' then raise exception '관리자 승인 대기 중인 계정입니다.';end if;
  if account.account_status<>'approved' then raise exception '이용이 제한된 계정입니다. 관리자에게 문의해 주세요.';end if;
  delete from public.student_sessions where expires_at<=now();
  raw_token:=gen_random_uuid()::text||gen_random_uuid()::text;
  insert into public.student_sessions(token_hash,student_id) values(encode(extensions.digest(raw_token,'sha256'),'hex'),account.student_id);
  update public.student_accounts set last_login_at=now() where student_id=account.student_id;
  return jsonb_build_object('token',raw_token,'studentId',account.student_id,'studentName',account.student_name);
end $$;

drop policy if exists "Anyone can submit reports" on public.lost_items;
revoke insert on public.lost_items from anon;

create or replace function public.student_create_item(
  p_session_token text,p_name text,p_category text,p_found_place text,p_found_date date,p_feature text,
  p_storage_place text,p_photo_url text,p_post_type text,p_reporter_anonymous boolean,p_handoff_type text,p_return_location text
) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;sname text;new_id uuid;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요. 다시 로그인해 주세요.';end if;
  select student_name into sname from public.student_accounts where student_id=sid and account_status='approved';
  if sname is null then raise exception '승인된 학생 계정만 게시물을 등록할 수 있어요.';end if;
  if p_post_type not in('lost','found') then raise exception '게시물 종류가 올바르지 않습니다.';end if;
  insert into public.lost_items(name,category,found_place,found_date,feature,storage_place,photo_url,post_type,reporter_student_id,reporter_name,reporter_anonymous,handoff_type,return_location)
  values(btrim(p_name),p_category,btrim(p_found_place),p_found_date,btrim(p_feature),case when p_post_type='lost' then '' else btrim(coalesce(p_storage_place,'')) end,nullif(p_photo_url,''),p_post_type,sid,sname,coalesce(p_reporter_anonymous,false),case when p_post_type='lost' then null else p_handoff_type end,case when p_post_type='lost' then null else nullif(btrim(p_return_location),'') end)
  returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.student_create_item(text,text,text,text,date,text,text,text,text,boolean,text,text) from public;
grant execute on function public.student_create_item(text,text,text,text,date,text,text,text,text,boolean,text,text) to anon,authenticated;

drop policy if exists "Public can upload lost report photos" on storage.objects;
create or replace function public.student_session_hash_is_active(p_token_hash text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.student_sessions where token_hash=p_token_hash and expires_at>now());
$$;
revoke execute on function public.student_session_hash_is_active(text) from public;
grant execute on function public.student_session_hash_is_active(text) to anon,authenticated;
create policy "Approved sessions upload item photos" on storage.objects for insert to anon
with check(bucket_id='lost-item-photos' and public.student_session_hash_is_active((storage.foldername(name))[1]));

drop policy if exists "Admins update student accounts" on public.student_accounts;
create policy "Admins update student accounts" on public.student_accounts for update to authenticated
using((select public.is_admin())) with check((select public.is_admin()));
grant update(account_status) on public.student_accounts to authenticated;

create index if not exists chat_messages_sender_id_idx on public.chat_messages(sender_id);
create index if not exists chat_reports_message_id_idx on public.chat_reports(message_id);
create index if not exists chat_reports_reporter_id_idx on public.chat_reports(reporter_id);
create index if not exists chat_rooms_item_id_idx on public.chat_rooms(item_id);
create index if not exists chat_rooms_owner_id_idx on public.chat_rooms(owner_id);
create index if not exists chat_rooms_requester_id_idx on public.chat_rooms(requester_id);
create index if not exists return_requests_owner_student_id_idx on public.return_requests(owner_student_id);
create index if not exists student_blocks_blocked_id_idx on public.student_blocks(blocked_id);
