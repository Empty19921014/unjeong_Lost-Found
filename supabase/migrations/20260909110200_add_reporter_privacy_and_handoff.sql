alter table public.lost_items
  add column reporter_anonymous boolean not null default false,
  add column handoff_type text check (handoff_type is null or handoff_type in ('holder', 'box')),
  add column return_location text check (return_location is null or char_length(return_location) between 1 and 100);

create or replace function private.prepare_lost_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.reporter_student_id is not null and new.reporter_name is not null then
    new.reporter_masked := case when new.reporter_anonymous then '익명' else new.reporter_student_id || ' · ' || private.mask_reporter_name(new.reporter_name) end;
  end if;
  if not public.is_admin() then
    if new.reporter_student_id is null or new.reporter_name is null then raise exception '학번과 이름을 입력해주세요.'; end if;
    if new.post_type = 'found' then
      if new.handoff_type is null or new.return_location is null then raise exception '보관 방법과 위치를 입력해주세요.'; end if;
      new.storage_place := new.return_location;
    else
      new.storage_place := '제보를 기다리는 중'; new.private_question := null; new.claimed := false;
    end if;
  end if;
  return new;
end; $$;

drop view public.lost_items_public;
create view public.lost_items_public with (security_invoker = true) as
select id,name,category,found_place,found_date,feature,storage_place,photo_url,private_question,claimed,claim_student_masked,claim_expires_at,post_type,reporter_masked,handoff_type,return_location,created_at,updated_at from public.lost_items;
grant select on public.lost_items_public to anon, authenticated;
grant insert (id,name,category,found_place,found_date,feature,storage_place,photo_url,post_type,reporter_student_id,reporter_name,reporter_anonymous,handoff_type,return_location) on public.lost_items to anon;
drop policy "Anyone can submit lost reports" on public.lost_items;
create policy "Anyone can submit reports" on public.lost_items for insert to anon with check (reporter_student_id is not null and reporter_name is not null);
