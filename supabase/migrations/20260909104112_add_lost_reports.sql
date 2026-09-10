alter table public.lost_items
  add column post_type text not null default 'found' check (post_type in ('found', 'lost')),
  add column reporter_student_id text check (reporter_student_id is null or char_length(reporter_student_id) between 2 and 12),
  add column reporter_name text check (reporter_name is null or char_length(reporter_name) between 1 and 20),
  add column reporter_masked text;

create or replace function private.mask_reporter_name(p_name text)
returns text language sql immutable security invoker set search_path = '' as $$
  select case
    when char_length(p_name) <= 1 then '*'
    when char_length(p_name) = 2 then left(p_name, 1) || '*'
    else left(p_name, 1) || repeat('*', char_length(p_name) - 2) || right(p_name, 1)
  end;
$$;

create or replace function private.prepare_lost_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.post_type = 'lost' then
    if new.reporter_student_id is null or new.reporter_name is null then
      raise exception '학번과 이름을 입력해주세요.';
    end if;
    new.reporter_masked := new.reporter_student_id || ' · ' || private.mask_reporter_name(new.reporter_name);
    new.storage_place := '제보를 기다리는 중';
    new.private_question := null;
    new.claimed := false;
  elsif not public.is_admin() then
    raise exception '습득물은 관리자만 등록할 수 있습니다.';
  end if;
  return new;
end;
$$;

create trigger prepare_lost_report_before_insert
before insert on public.lost_items
for each row execute function private.prepare_lost_report();

drop view public.lost_items_public;
create view public.lost_items_public with (security_invoker = true) as
select id, name, category, found_place, found_date, feature, storage_place,
       photo_url, private_question, claimed, claim_student_masked,
       claim_expires_at, post_type, reporter_masked, created_at, updated_at
from public.lost_items;

grant select on public.lost_items_public to anon, authenticated;
grant insert (id, name, category, found_place, found_date, feature, storage_place,
              photo_url, post_type, reporter_student_id, reporter_name)
on public.lost_items to anon;

create policy "Anyone can submit lost reports" on public.lost_items
for insert to anon
with check (post_type = 'lost' and reporter_student_id is not null and reporter_name is not null);

create policy "Public can upload lost report photos" on storage.objects
for insert to anon
with check (bucket_id = 'lost-item-photos' and (storage.foldername(name))[1] = 'missing');
