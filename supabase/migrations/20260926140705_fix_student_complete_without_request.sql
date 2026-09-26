create or replace function public.student_manage_own_item(
  p_session_token text,
  p_item_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid text;
  affected integer := 0;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then
    raise exception '로그인이 만료됐어요.';
  end if;

  if p_action = 'delete' then
    delete from public.lost_items
    where id = p_item_id and reporter_student_id = sid;
    get diagnostics affected = row_count;
  elsif p_action = 'complete' then
    update public.lost_items
    set item_status = 'completed', completed_at = now(), updated_at = now()
    where id = p_item_id and reporter_student_id = sid and item_status = 'active';
    get diagnostics affected = row_count;

    if affected > 0 then
      update public.chat_rooms set status = 'closed' where item_id = p_item_id;
      update public.return_requests
      set status = 'completed', updated_at = now()
      where item_id = p_item_id and status in ('accepted', 'chatting', 'meeting');
    end if;
  else
    raise exception '잘못된 요청입니다.';
  end if;

  if affected = 0 then
    raise exception '처리할 수 없는 게시물입니다.';
  end if;
end;
$$;
