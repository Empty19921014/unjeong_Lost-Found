alter table public.lost_items add column if not exists item_status text not null default 'active' check (item_status in ('active','completed'));
alter table public.lost_items add column if not exists completed_at timestamptz;

create table public.return_requests (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references public.lost_items(id) on delete cascade,
  student_id text not null references public.student_accounts(student_id) on delete cascade, student_name text not null,
  confirmation text not null check (char_length(btrim(confirmation)) between 1 and 300),
  status text not null default 'requested' check (status in ('requested','reviewing','approved','completed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(item_id, student_id)
);
create table public.student_favorites (
  student_id text not null references public.student_accounts(student_id) on delete cascade,
  item_id uuid not null references public.lost_items(id) on delete cascade, created_at timestamptz not null default now(), primary key(student_id,item_id)
);
create table public.interest_conditions (
  id uuid primary key default gen_random_uuid(), student_id text not null references public.student_accounts(student_id) on delete cascade,
  category text, keyword text, color text, place text, date_from date, date_to date, created_at timestamptz not null default now(),
  check (coalesce(nullif(btrim(category),''),nullif(btrim(keyword),''),nullif(btrim(color),''),nullif(btrim(place),''),date_from::text,date_to::text) is not null),
  check (date_from is null or date_to is null or date_from <= date_to)
);
create table public.student_notifications (
  id uuid primary key default gen_random_uuid(), student_id text not null references public.student_accounts(student_id) on delete cascade,
  message text not null, item_id uuid references public.lost_items(id) on delete set null, is_read boolean not null default false, created_at timestamptz not null default now()
);
create index return_requests_student_idx on public.return_requests(student_id);
create index return_requests_item_idx on public.return_requests(item_id);
create index interest_conditions_student_idx on public.interest_conditions(student_id);
create index student_notifications_student_idx on public.student_notifications(student_id,created_at desc);

alter table public.return_requests enable row level security;
alter table public.student_favorites enable row level security;
alter table public.interest_conditions enable row level security;
alter table public.student_notifications enable row level security;
revoke all on public.return_requests,public.student_favorites,public.interest_conditions,public.student_notifications from anon,authenticated;
grant select,update on public.return_requests to authenticated;
create policy "Admins read return requests" on public.return_requests for select to authenticated using ((select public.is_admin()));
create policy "Admins update return requests" on public.return_requests for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function private.student_for_session(p_token text) returns text language sql security definer set search_path='' as $$
  select student_id from public.student_sessions where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and expires_at>now();
$$;
revoke execute on function private.student_for_session(text) from public,anon,authenticated;

create or replace function public.student_create_return_request(p_session_token text,p_item_id uuid,p_confirmation text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text; sname text; rid uuid;
begin
  sid:=private.student_for_session(p_session_token); if sid is null then raise exception '로그인이 만료됐어요. 다시 로그인해 주세요.'; end if;
  if not exists(select 1 from public.lost_items where id=p_item_id and item_status='active') then raise exception '이미 반환 완료되었거나 존재하지 않는 물품입니다.'; end if;
  select student_name into sname from public.student_accounts where student_id=sid;
  begin insert into public.return_requests(item_id,student_id,student_name,confirmation) values(p_item_id,sid,sname,btrim(p_confirmation)) returning id into rid;
  exception when unique_violation then raise exception '이미 이 물품에 반환 요청을 보냈어요.'; end;
  insert into public.student_notifications(student_id,item_id,message) values(sid,p_item_id,'반환 요청이 접수되었습니다.'); return rid;
end $$;

create or replace function public.student_toggle_favorite(p_session_token text,p_item_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare sid text;
begin sid:=private.student_for_session(p_session_token); if sid is null then raise exception '로그인이 만료됐어요.'; end if;
  if exists(select 1 from public.student_favorites where student_id=sid and item_id=p_item_id) then delete from public.student_favorites where student_id=sid and item_id=p_item_id; return false;
  end if; insert into public.student_favorites values(sid,p_item_id,now()); return true;
end $$;

create or replace function public.student_dashboard(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text; result jsonb;
begin sid:=private.student_for_session(p_session_token); if sid is null then raise exception '로그인이 만료됐어요.'; end if;
  select jsonb_build_object(
    'favorites',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'category',i.category,'foundPlace',i.found_place,'foundDate',i.found_date,'status',i.item_status,'photoUrl',i.photo_url) order by f.created_at desc) from public.student_favorites f join public.lost_items i on i.id=f.item_id where f.student_id=sid),'[]'::jsonb),
    'favoriteIds',coalesce((select jsonb_agg(item_id) from public.student_favorites where student_id=sid),'[]'::jsonb),
    'conditions',coalesce((select jsonb_agg(to_jsonb(c) order by created_at desc) from public.interest_conditions c where student_id=sid),'[]'::jsonb),
    'notifications',coalesce((select jsonb_agg(to_jsonb(n) order by created_at desc) from public.student_notifications n where student_id=sid),'[]'::jsonb)
  ) into result; return result;
end $$;

create or replace function public.student_save_interest_condition(p_session_token text,p_category text,p_keyword text,p_color text,p_place text,p_date_from date,p_date_to date) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text; cid uuid;
begin sid:=private.student_for_session(p_session_token); if sid is null then raise exception '로그인이 만료됐어요.'; end if;
  insert into public.interest_conditions(student_id,category,keyword,color,place,date_from,date_to) values(sid,nullif(btrim(p_category),''),nullif(btrim(p_keyword),''),nullif(btrim(p_color),''),nullif(btrim(p_place),''),p_date_from,p_date_to) returning id into cid; return cid;
end $$;
create or replace function public.student_delete_interest_condition(p_session_token text,p_condition_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare sid text; begin sid:=private.student_for_session(p_session_token); if sid is null then raise exception '로그인이 만료됐어요.'; end if; delete from public.interest_conditions where id=p_condition_id and student_id=sid; end $$;

create or replace function private.notify_return_status() returns trigger language plpgsql security definer set search_path='' as $$
declare msg text;
begin
  if new.status=old.status then return new; end if;
  msg:=case new.status when 'reviewing' then '관리자가 반환 요청을 확인하고 있습니다.' when 'approved' then '반환 요청이 승인되었습니다.' when 'completed' then '분실물이 반환 완료 처리되었습니다.' end;
  insert into public.student_notifications(student_id,item_id,message) values(new.student_id,new.item_id,msg);
  if new.status='completed' then update public.lost_items set item_status='completed',completed_at=now() where id=new.item_id; end if;
  new.updated_at:=now(); return new;
end $$;
create trigger return_request_status_notification before update on public.return_requests for each row execute function private.notify_return_status();

create or replace function private.notify_interest_matches() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.student_notifications(student_id,item_id,message)
  select c.student_id,new.id,'관심 조건과 비슷한 새 분실물이 등록되었습니다: '||new.name from public.interest_conditions c
  where (c.category is null or c.category=new.category) and (c.keyword is null or new.name ilike '%'||c.keyword||'%' or new.feature ilike '%'||c.keyword||'%')
    and (c.color is null or new.name ilike '%'||c.color||'%' or new.feature ilike '%'||c.color||'%') and (c.place is null or new.found_place ilike '%'||c.place||'%')
    and (c.date_from is null or new.found_date>=c.date_from) and (c.date_to is null or new.found_date<=c.date_to);
  return new;
end $$;
create trigger lost_item_interest_notifications after insert on public.lost_items for each row execute function private.notify_interest_matches();

drop view public.lost_items_public;
create view public.lost_items_public with (security_invoker=true) as select id,name,category,found_place,found_date,feature,storage_place,photo_url,private_question,claimed,claim_student_masked,claim_expires_at,post_type,reporter_masked,handoff_type,return_location,item_status,completed_at,created_at,updated_at from public.lost_items;
grant select on public.lost_items_public to anon,authenticated;
grant select(item_status,completed_at) on public.lost_items to anon,authenticated;

revoke execute on function public.student_create_return_request(text,uuid,text),public.student_toggle_favorite(text,uuid),public.student_dashboard(text),public.student_save_interest_condition(text,text,text,text,text,date,date),public.student_delete_interest_condition(text,uuid) from public;
grant execute on function public.student_create_return_request(text,uuid,text),public.student_toggle_favorite(text,uuid),public.student_dashboard(text),public.student_save_interest_condition(text,text,text,text,text,date,date),public.student_delete_interest_condition(text,uuid) to anon,authenticated;
