alter table public.return_requests drop constraint if exists return_requests_status_check;
update public.return_requests set status=case status when 'reviewing' then 'accepted' when 'approved' then 'meeting' else status end;
alter table public.return_requests add constraint return_requests_status_check check(status in('requested','accepted','chatting','meeting','completed','rejected','cancelled'));
alter table public.return_requests add column if not exists owner_student_id text references public.student_accounts(student_id) on delete cascade;

create table public.student_profiles(student_id text primary key references public.student_accounts(student_id) on delete cascade,nickname text not null,profile_image text,bio text,grade text,class_number text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.chat_rooms(id uuid primary key default gen_random_uuid(),return_request_id uuid not null unique references public.return_requests(id) on delete cascade,item_id uuid not null references public.lost_items(id) on delete cascade,requester_id text not null references public.student_accounts(student_id),owner_id text not null references public.student_accounts(student_id),status text not null default 'active' check(status in('active','closed')),created_at timestamptz not null default now());
create table public.chat_messages(id uuid primary key default gen_random_uuid(),chat_room_id uuid not null references public.chat_rooms(id) on delete cascade,sender_id text not null references public.student_accounts(student_id),message text not null check(char_length(btrim(message)) between 1 and 500),created_at timestamptz not null default now(),read_at timestamptz);
create table public.chat_reports(id uuid primary key default gen_random_uuid(),chat_room_id uuid not null references public.chat_rooms(id) on delete cascade,message_id uuid references public.chat_messages(id) on delete set null,reporter_id text not null references public.student_accounts(student_id),reason text not null,created_at timestamptz not null default now());
create table public.student_blocks(blocker_id text not null references public.student_accounts(student_id) on delete cascade,blocked_id text not null references public.student_accounts(student_id) on delete cascade,created_at timestamptz not null default now(),primary key(blocker_id,blocked_id));
create index chat_messages_room_created_idx on public.chat_messages(chat_room_id,created_at);
create index chat_reports_room_idx on public.chat_reports(chat_room_id);
alter table public.student_profiles enable row level security; alter table public.chat_rooms enable row level security; alter table public.chat_messages enable row level security; alter table public.chat_reports enable row level security; alter table public.student_blocks enable row level security;
revoke all on public.student_profiles,public.chat_rooms,public.chat_messages,public.chat_reports,public.student_blocks from anon,authenticated;
grant select on public.chat_reports to authenticated;
create policy "Admins inspect reported chats" on public.chat_reports for select to authenticated using((select public.is_admin()));

insert into public.student_profiles(student_id,nickname) select student_id,student_name from public.student_accounts on conflict do nothing;
update public.return_requests r set owner_student_id=i.reporter_student_id from public.lost_items i where i.id=r.item_id and r.owner_student_id is null;

create or replace function private.notify_return_status() returns trigger language plpgsql security definer set search_path='' as $$
declare msg text;
begin if new.status=old.status then return new;end if;msg:=case new.status when 'accepted' then '반환 요청이 수락되었습니다.' when 'chatting' then '채팅방이 열렸습니다.' when 'meeting' then '반환 약속 상태로 변경되었습니다.' when 'completed' then '분실물이 반환 완료 처리되었습니다.' when 'rejected' then '반환 요청이 거절되었습니다.' when 'cancelled' then '반환 요청이 취소되었습니다.' end;if msg is not null then insert into public.student_notifications(student_id,item_id,message) values(new.student_id,new.item_id,msg);end if;new.updated_at:=now();return new;end $$;

create or replace function public.student_create_return_request(p_session_token text,p_item_id uuid,p_confirmation text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;sname text;ownerid text;rid uuid;
begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;
select reporter_student_id into ownerid from public.lost_items where id=p_item_id and item_status='active';if ownerid is null then raise exception '게시물 작성자 계정을 확인할 수 없어요.';end if;if ownerid=sid then raise exception '내 게시물에는 반환 요청을 보낼 수 없어요.';end if;
select student_name into sname from public.student_accounts where student_id=sid;
begin insert into public.return_requests(item_id,student_id,student_name,owner_student_id,confirmation) values(p_item_id,sid,sname,ownerid,btrim(p_confirmation)) returning id into rid;exception when unique_violation then raise exception '이미 이 물품에 반환 요청을 보냈어요.';end;
insert into public.student_notifications(student_id,item_id,message) values(sid,p_item_id,'반환 요청이 접수되었습니다.'),(ownerid,p_item_id,'내 게시물에 새로운 반환 요청이 들어왔습니다.');return rid;end $$;

create or replace function public.student_portal(p_session_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;
begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;
insert into public.student_profiles(student_id,nickname) select student_id,student_name from public.student_accounts where student_id=sid on conflict do nothing;
select jsonb_build_object('profile',(select to_jsonb(p) from public.student_profiles p where student_id=sid),'stats',jsonb_build_object('allPosts',(select count(*) from public.lost_items where reporter_student_id=sid),'foundPosts',(select count(*) from public.lost_items where reporter_student_id=sid and post_type='found'),'lostPosts',(select count(*) from public.lost_items where reporter_student_id=sid and post_type='lost'),'sentRequests',(select count(*) from public.return_requests where student_id=sid),'receivedRequests',(select count(*) from public.return_requests where owner_student_id=sid),'returns',(select count(*) from public.return_requests where owner_student_id=sid and status='completed'),'favorites',(select count(*) from public.student_favorites where student_id=sid),'conditions',(select count(*) from public.interest_conditions where student_id=sid)),'myPosts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'postType',post_type,'status',item_status,'createdAt',created_at) order by created_at desc) from public.lost_items where reporter_student_id=sid),'[]'),'sent',coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc) from public.return_requests r where student_id=sid),'[]'),'received',coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc) from public.return_requests r where owner_student_id=sid),'[]'),'chats',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'itemId',c.item_id,'itemName',i.name,'status',c.status,'otherId',case when c.owner_id=sid then c.requester_id else c.owner_id end,'lastMessage',(select message from public.chat_messages where chat_room_id=c.id order by created_at desc limit 1),'unread',(select count(*) from public.chat_messages where chat_room_id=c.id and sender_id<>sid and read_at is null)) order by c.created_at desc) from public.chat_rooms c join public.lost_items i on i.id=c.item_id where c.owner_id=sid or c.requester_id=sid),'[]')) into result;return result;end $$;

create or replace function public.student_return_action(p_session_token text,p_request_id uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare sid text;r public.return_requests%rowtype;newstatus text;cid uuid;
begin sid:=private.student_for_session(p_session_token);select * into r from public.return_requests where id=p_request_id for update;if sid is null or (sid<>r.student_id and sid<>r.owner_student_id) then raise exception '권한이 없습니다.';end if;
newstatus:=case p_action when 'accept' then 'accepted' when 'meeting' then 'meeting' when 'complete' then 'completed' when 'reject' then 'rejected' when 'cancel' then 'cancelled' else null end;if newstatus is null then raise exception '잘못된 요청입니다.';end if;
if p_action in('accept','reject','meeting','complete') and sid<>r.owner_student_id then raise exception '게시물 작성자만 처리할 수 있어요.';end if;if p_action='cancel' and sid<>r.student_id then raise exception '요청자만 취소할 수 있어요.';end if;
update public.return_requests set status=newstatus,updated_at=now() where id=r.id;
if p_action='accept' then insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(r.id,r.item_id,r.student_id,r.owner_student_id) on conflict do nothing;update public.return_requests set status='chatting' where id=r.id;end if;
if p_action='complete' then update public.lost_items set item_status='completed',completed_at=now() where id=r.item_id;update public.chat_rooms set status='closed' where return_request_id=r.id;end if;
end $$;

create or replace function public.student_chat_messages(p_session_token text,p_chat_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare sid text;result jsonb;begin sid:=private.student_for_session(p_session_token);if not exists(select 1 from public.chat_rooms where id=p_chat_id and (owner_id=sid or requester_id=sid)) then raise exception '채팅방 접근 권한이 없습니다.';end if;update public.chat_messages set read_at=now() where chat_room_id=p_chat_id and sender_id<>sid and read_at is null;select coalesce(jsonb_agg(jsonb_build_object('id',id,'senderId',sender_id,'message',message,'createdAt',created_at,'mine',sender_id=sid) order by created_at),'[]') into result from public.chat_messages where chat_room_id=p_chat_id;return result;end $$;
create or replace function public.student_send_message(p_session_token text,p_chat_id uuid,p_message text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;otherid text;mid uuid;begin sid:=private.student_for_session(p_session_token);select case when owner_id=sid then requester_id when requester_id=sid then owner_id end into otherid from public.chat_rooms where id=p_chat_id and status='active';if otherid is null then raise exception '종료되었거나 접근할 수 없는 채팅방입니다.';end if;if exists(select 1 from public.student_blocks where (blocker_id=sid and blocked_id=otherid) or(blocker_id=otherid and blocked_id=sid)) then raise exception '차단된 사용자와는 대화할 수 없어요.';end if;insert into public.chat_messages(chat_room_id,sender_id,message) values(p_chat_id,sid,btrim(p_message)) returning id into mid;insert into public.student_notifications(student_id,message) values(otherid,'새로운 채팅 메시지가 도착했습니다.');return mid;end $$;
create or replace function public.student_profile_update(p_session_token text,p_nickname text,p_profile_image text,p_bio text,p_grade text,p_class_number text) returns void language plpgsql security definer set search_path='' as $$ declare sid text;begin sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료됐어요.';end if;insert into public.student_profiles(student_id,nickname,profile_image,bio,grade,class_number) values(sid,btrim(p_nickname),nullif(p_profile_image,''),nullif(btrim(p_bio),''),nullif(btrim(p_grade),''),nullif(btrim(p_class_number),'')) on conflict(student_id) do update set nickname=excluded.nickname,profile_image=excluded.profile_image,bio=excluded.bio,grade=excluded.grade,class_number=excluded.class_number,updated_at=now();end $$;
create or replace function public.student_report_chat(p_session_token text,p_chat_id uuid,p_message_id uuid,p_reason text,p_block boolean) returns void language plpgsql security definer set search_path='' as $$ declare sid text;otherid text;begin sid:=private.student_for_session(p_session_token);select case when owner_id=sid then requester_id when requester_id=sid then owner_id end into otherid from public.chat_rooms where id=p_chat_id;if otherid is null then raise exception '권한이 없습니다.';end if;insert into public.chat_reports(chat_room_id,message_id,reporter_id,reason) values(p_chat_id,p_message_id,sid,btrim(p_reason));if p_block then insert into public.student_blocks values(sid,otherid,now()) on conflict do nothing;end if;end $$;

create or replace function public.student_update_own_item(p_session_token text,p_item_id uuid,p_name text,p_category text,p_found_place text,p_found_date date,p_feature text,p_storage_place text,p_photo_url text,p_reporter_anonymous boolean,p_handoff_type text,p_return_location text) returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.';end if;
  update public.lost_items set name=btrim(p_name),category=p_category,found_place=btrim(p_found_place),found_date=p_found_date,feature=btrim(p_feature),storage_place=case when post_type='lost' then '' else coalesce(p_storage_place,'') end,photo_url=nullif(p_photo_url,''),reporter_anonymous=coalesce(p_reporter_anonymous,false),handoff_type=case when post_type='lost' then null else nullif(p_handoff_type,'') end,return_location=case when post_type='lost' then null else nullif(btrim(p_return_location),'') end,updated_at=now() where id=p_item_id and reporter_student_id=sid and item_status='active';
  if not found then raise exception '수정할 수 없는 게시물입니다.';end if;
end $$;

create or replace function public.student_manage_own_item(p_session_token text,p_item_id uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare sid text;
begin
  sid:=private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료됐어요.';end if;
  if p_action='delete' then
    delete from public.lost_items where id=p_item_id and reporter_student_id=sid;
  elsif p_action='complete' then
    update public.lost_items set item_status='completed',completed_at=now(),updated_at=now() where id=p_item_id and reporter_student_id=sid and item_status='active';
    update public.chat_rooms set status='closed' where item_id=p_item_id;
    update public.return_requests set status='completed',updated_at=now() where item_id=p_item_id and status in('accepted','chatting','meeting');
  else raise exception '잘못된 요청입니다.';
  end if;
  if not found then raise exception '처리할 수 없는 게시물입니다.';end if;
end $$;

revoke execute on function public.student_portal(text),public.student_return_action(text,uuid,text),public.student_chat_messages(text,uuid),public.student_send_message(text,uuid,text),public.student_profile_update(text,text,text,text,text,text),public.student_report_chat(text,uuid,uuid,text,boolean),public.student_update_own_item(text,uuid,text,text,text,date,text,text,text,boolean,text,text),public.student_manage_own_item(text,uuid,text) from public;
grant execute on function public.student_portal(text),public.student_return_action(text,uuid,text),public.student_chat_messages(text,uuid),public.student_send_message(text,uuid,text),public.student_profile_update(text,text,text,text,text,text),public.student_report_chat(text,uuid,uuid,text,boolean),public.student_update_own_item(text,uuid,text,text,text,date,text,text,text,boolean,text,text),public.student_manage_own_item(text,uuid,text) to anon,authenticated;
