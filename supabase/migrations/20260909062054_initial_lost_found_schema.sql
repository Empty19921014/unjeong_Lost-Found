create extension if not exists pgcrypto;

create table public.lost_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  category text not null check (category in ('전자기기', '학용품', '의류', '기타')),
  found_place text not null check (char_length(found_place) between 1 and 80),
  found_date date not null,
  feature text not null check (char_length(feature) between 1 and 300),
  storage_place text not null check (char_length(storage_place) between 1 and 80),
  photo_url text,
  private_question text check (private_question is null or char_length(private_question) <= 120),
  claimed boolean not null default false,
  claim_student_masked text,
  claim_expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.item_secrets (
  item_id uuid primary key references public.lost_items(id) on delete cascade,
  answer_hash text not null,
  created_at timestamptz not null default now()
);

create table public.claim_requests (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null unique references public.lost_items(id) on delete cascade,
  student_id text not null check (char_length(student_id) between 2 and 12),
  student_name text not null check (char_length(student_name) between 1 and 20),
  submitted_answer text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create table public.claim_cancellations (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null,
  student_id text not null,
  student_name text not null
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger lost_items_updated_at
before update on public.lost_items
for each row execute function public.set_updated_at();

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.mask_student(p_student_id text, p_student_name text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select left(p_student_id, 2) || repeat('*', greatest(char_length(p_student_id) - 2, 0)) || ' · ' || left(p_student_name, 1) || repeat('*', greatest(char_length(p_student_name) - 1, 0));
$$;

create or replace function private.handle_claim_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_hash text;
  target_claimed boolean;
  target_expiry timestamptz;
begin
  select claimed, claim_expires_at into target_claimed, target_expiry
  from public.lost_items where id = new.item_id for update;

  if not found then raise exception '분실물 게시물을 찾을 수 없습니다.'; end if;

  if target_claimed and target_expiry > now() then
    raise exception '이미 다른 학생이 찾으러 가는 중입니다.';
  end if;

  delete from public.claim_requests where item_id = new.item_id and expires_at <= now();
  select answer_hash into expected_hash from public.item_secrets where item_id = new.item_id;
  if expected_hash is not null and expected_hash <> encode(digest(lower(regexp_replace(coalesce(new.submitted_answer, ''), '\s+', '', 'g')), 'sha256'), 'hex') then
    raise exception '본인 확인 답변이 맞지 않습니다.';
  end if;

  new.submitted_answer := null;
  new.expires_at := now() + interval '24 hours';
  update public.lost_items set
    claimed = true,
    claim_student_masked = private.mask_student(new.student_id, new.student_name),
    claim_expires_at = new.expires_at
  where id = new.item_id;
  return new;
end;
$$;

create trigger claim_request_before_insert
before insert on public.claim_requests
for each row execute function private.handle_claim_request();

create or replace function private.clear_claim_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.lost_items set claimed = false, claim_student_masked = null, claim_expires_at = null where id = old.item_id;
  return old;
end;
$$;

create trigger claim_request_after_delete
after delete on public.claim_requests
for each row execute function private.clear_claim_status();

create or replace function private.handle_claim_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed_count integer;
begin
  delete from public.claim_requests
  where item_id = new.item_id and student_id = new.student_id and student_name = new.student_name;
  get diagnostics removed_count = row_count;
  if removed_count = 0 then raise exception '예약 정보가 일치하지 않습니다.'; end if;
  return null;
end;
$$;

create trigger claim_cancellation_before_insert
before insert on public.claim_cancellations
for each row execute function private.handle_claim_cancellation();

create or replace view public.lost_items_public
with (security_invoker = true)
as
select
  id, name, category, found_place, found_date, feature, storage_place, photo_url, private_question,
  (claimed and claim_expires_at > now()) as claimed,
  case when claim_expires_at > now() then claim_student_masked end as claim_student_masked,
  case when claim_expires_at > now() then claim_expires_at end as claim_expires_at,
  created_at, updated_at
from public.lost_items;

alter table public.lost_items enable row level security;
alter table public.item_secrets enable row level security;
alter table public.claim_requests enable row level security;
alter table public.claim_cancellations enable row level security;

revoke all on public.lost_items, public.item_secrets, public.claim_requests, public.claim_cancellations from anon, authenticated;
grant select (id, name, category, found_place, found_date, feature, storage_place, photo_url, private_question, claimed, claim_student_masked, claim_expires_at, created_at, updated_at) on public.lost_items to anon, authenticated;
grant insert on public.claim_requests, public.claim_cancellations to anon, authenticated;
grant select, insert, update, delete on public.lost_items, public.item_secrets, public.claim_requests to authenticated;
grant select on public.lost_items_public to anon, authenticated;

create policy "public reads lost items" on public.lost_items for select to anon, authenticated using (true);
create policy "admins insert lost items" on public.lost_items for insert to authenticated with check (public.is_admin());
create policy "admins update lost items" on public.lost_items for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins delete lost items" on public.lost_items for delete to authenticated using (public.is_admin());
create policy "admins manage item secrets" on public.item_secrets for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "students create claim requests" on public.claim_requests for insert to anon, authenticated with check (char_length(student_id) between 2 and 12 and char_length(student_name) between 1 and 20);
create policy "admins read claims" on public.claim_requests for select to authenticated using (public.is_admin());
create policy "admins delete claims" on public.claim_requests for delete to authenticated using (public.is_admin());
create policy "students cancel own reservation" on public.claim_cancellations for insert to anon, authenticated with check (char_length(student_id) between 2 and 12 and char_length(student_name) between 1 and 20);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lost-item-photos', 'lost-item-photos', true, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "public reads lost item photos" on storage.objects for select to anon, authenticated using (bucket_id = 'lost-item-photos');
create policy "admins upload lost item photos" on storage.objects for insert to authenticated with check (bucket_id = 'lost-item-photos' and public.is_admin());
create policy "admins update lost item photos" on storage.objects for update to authenticated using (bucket_id = 'lost-item-photos' and public.is_admin()) with check (bucket_id = 'lost-item-photos' and public.is_admin());
create policy "admins delete lost item photos" on storage.objects for delete to authenticated using (bucket_id = 'lost-item-photos' and public.is_admin());

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lost_items') then
    alter publication supabase_realtime add table public.lost_items;
  end if;
end $$;
