create or replace function public.student_admin_data(p_session_token text, p_resource text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  admin_id text;
  result jsonb;
begin
  admin_id := private.student_admin_for_session(p_session_token);
  if admin_id is null then
    raise exception '관리자 권한이 필요합니다.';
  end if;

  if p_resource = 'accounts' then
    select coalesce(jsonb_agg(to_jsonb(a) - 'password_hash' order by a.created_at desc), '[]')
      into result
      from public.student_accounts a;
  elsif p_resource = 'inquiries' then
    select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]')
      into result
      from public.inquiries q;
  elsif p_resource = 'returns' then
    select coalesce(
      jsonb_agg(
        to_jsonb(r) || jsonb_build_object('lost_items', jsonb_build_object('id', i.id, 'name', i.name))
        order by r.created_at desc
      ),
      '[]'
    )
      into result
      from public.return_requests r
      join public.lost_items i on i.id = r.item_id;
  elsif p_resource = 'chats' then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'item_id', c.item_id,
          'status', c.status,
          'created_at', c.created_at,
          'requester_id', c.requester_id,
          'owner_id', c.owner_id,
          'lost_items', jsonb_build_object('id', i.id, 'name', i.name),
          'chat_messages', coalesce(
            (select jsonb_agg(to_jsonb(m) order by m.created_at)
               from public.chat_messages m
              where m.chat_room_id = c.id),
            '[]'::jsonb
          )
        )
        order by c.created_at desc
      ),
      '[]'
    )
      into result
      from public.chat_rooms c
      join public.lost_items i on i.id = c.item_id;
  else
    raise exception '지원하지 않는 관리자 자료입니다.';
  end if;

  return result;
end;
$function$;
