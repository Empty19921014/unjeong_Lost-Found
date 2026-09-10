create table if not exists public.student_accounts (
  student_id text primary key check (student_id ~ '^[0-9]{4,12}$'),
  student_name text not null check (char_length(btrim(student_name)) between 2 and 20),
  password_hash text not null,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists public.student_sessions (
  token_hash text primary key,
  student_id text not null references public.student_accounts(student_id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists student_sessions_student_id_idx on public.student_sessions(student_id);
create index if not exists student_sessions_expires_at_idx on public.student_sessions(expires_at);

alter table public.student_accounts enable row level security;
alter table public.student_sessions enable row level security;

revoke all on public.student_accounts from anon, authenticated;
revoke all on public.student_sessions from anon, authenticated;
grant select (student_id, student_name, created_at, last_login_at) on public.student_accounts to authenticated;

drop policy if exists "Admins read student accounts" on public.student_accounts;
create policy "Admins read student accounts"
on public.student_accounts for select to authenticated
using ((select public.is_admin()));

alter table public.inquiries add column if not exists student_id text references public.student_accounts(student_id) on delete set null;
alter table public.inquiries add column if not exists student_name text;

revoke insert on public.inquiries from anon, authenticated;
drop policy if exists "Anyone can submit inquiries" on public.inquiries;

create or replace function public.student_sign_up(p_student_id text, p_student_name text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean_id text := btrim(p_student_id);
  clean_name text := btrim(p_student_name);
  raw_token text;
begin
  if clean_id !~ '^[0-9]{4,12}$' then raise exception '학번은 숫자 4~12자리로 입력해 주세요.'; end if;
  if char_length(clean_name) not between 2 and 20 then raise exception '이름을 정확히 입력해 주세요.'; end if;
  if char_length(p_password) not between 6 and 72 then raise exception '비밀번호는 6자 이상으로 입력해 주세요.'; end if;

  begin
    insert into public.student_accounts (student_id, student_name, password_hash)
    values (clean_id, clean_name, extensions.crypt(p_password, extensions.gen_salt('bf')));
  exception when unique_violation then
    raise exception '이미 가입된 학번입니다. 기존 계정으로 로그인해 주세요.';
  end;

  raw_token := gen_random_uuid()::text || gen_random_uuid()::text;
  insert into public.student_sessions (token_hash, student_id)
  values (encode(extensions.digest(raw_token, 'sha256'), 'hex'), clean_id);

  return jsonb_build_object('token', raw_token, 'studentId', clean_id, 'studentName', clean_name);
end;
$$;

create or replace function public.student_sign_in(p_student_id text, p_student_name text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  account public.student_accounts%rowtype;
  raw_token text;
begin
  select * into account from public.student_accounts where student_id = btrim(p_student_id);
  if account.student_id is null or account.student_name <> btrim(p_student_name)
     or account.password_hash <> extensions.crypt(p_password, account.password_hash) then
    raise exception '학번, 이름 또는 비밀번호가 맞지 않아요.';
  end if;

  delete from public.student_sessions where expires_at <= now();
  raw_token := gen_random_uuid()::text || gen_random_uuid()::text;
  insert into public.student_sessions (token_hash, student_id)
  values (encode(extensions.digest(raw_token, 'sha256'), 'hex'), account.student_id);
  update public.student_accounts set last_login_at = now() where student_id = account.student_id;

  return jsonb_build_object('token', raw_token, 'studentId', account.student_id, 'studentName', account.student_name);
end;
$$;

create or replace function public.student_sign_out(p_session_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.student_sessions
  where token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex');
$$;

create or replace function public.submit_student_inquiry(p_session_token text, p_message text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  account public.student_accounts%rowtype;
  new_id uuid;
begin
  if char_length(btrim(p_message)) not between 1 and 500 then raise exception '문의 내용은 1~500자로 입력해 주세요.'; end if;

  select a.* into account
  from public.student_sessions s
  join public.student_accounts a on a.student_id = s.student_id
  where s.token_hash = encode(extensions.digest(p_session_token, 'sha256'), 'hex')
    and s.expires_at > now();
  if account.student_id is null then raise exception '로그인이 만료됐어요. 다시 로그인해 주세요.'; end if;

  insert into public.inquiries (message, student_id, student_name)
  values (btrim(p_message), account.student_id, account.student_name)
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function public.student_sign_up(text, text, text) from public;
revoke execute on function public.student_sign_in(text, text, text) from public;
revoke execute on function public.student_sign_out(text) from public;
revoke execute on function public.submit_student_inquiry(text, text) from public;
grant execute on function public.student_sign_up(text, text, text) to anon, authenticated;
grant execute on function public.student_sign_in(text, text, text) to anon, authenticated;
grant execute on function public.student_sign_out(text) to anon, authenticated;
grant execute on function public.submit_student_inquiry(text, text) to anon, authenticated;
