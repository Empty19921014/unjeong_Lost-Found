create or replace function public.student_create_return_request(p_session_token text,p_item_id uuid,p_confirmation text) returns uuid language plpgsql security definer set search_path='' as $$
declare sid text;sname text;ownerid text;rid uuid;
begin
  sid:=private.student_for_session(p_session_token);if sid is null then raise exception '로그인이 만료되었어요.';end if;
  select reporter_student_id into ownerid from public.lost_items where id=p_item_id and item_status='active';if ownerid is null then raise exception '게시물 작성자 계정을 확인할 수 없어요.';end if;if ownerid=sid then raise exception '내 게시물에는 반환 요청을 보낼 수 없어요.';end if;
  select student_name into sname from public.student_accounts where student_id=sid;
  begin insert into public.return_requests(item_id,student_id,student_name,owner_student_id,confirmation) values(p_item_id,sid,sname,ownerid,btrim(p_confirmation)) returning id into rid;exception when unique_violation then raise exception '이미 이 물품에 반환 요청을 보냈어요.';end;
  insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id) values(rid,p_item_id,sid,ownerid) on conflict(return_request_id) do nothing;
  insert into public.student_notifications(student_id,item_id,message) values(sid,p_item_id,'반환 요청이 접수되었습니다. 바로 채팅할 수 있습니다.'),(ownerid,p_item_id,'내 게시물에 새로운 반환 요청이 들어왔습니다. 채팅을 확인해 주세요.');
  return rid;
end $$;

insert into public.chat_rooms(return_request_id,item_id,requester_id,owner_id,status)
select r.id,r.item_id,r.student_id,r.owner_student_id,'active' from public.return_requests r
where r.status in('requested','accepted','chatting','meeting') and r.owner_student_id is not null
on conflict(return_request_id) do nothing;

create or replace function private.sync_return_chat_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status in('rejected','cancelled','completed') then update public.chat_rooms set status='closed' where return_request_id=new.id;
  elsif new.status in('requested','accepted','chatting','meeting') then update public.chat_rooms set status='active' where return_request_id=new.id;
  end if;
  return new;
end $$;
drop trigger if exists sync_return_chat_status_after_update on public.return_requests;
create trigger sync_return_chat_status_after_update after update of status on public.return_requests for each row execute function private.sync_return_chat_status();
