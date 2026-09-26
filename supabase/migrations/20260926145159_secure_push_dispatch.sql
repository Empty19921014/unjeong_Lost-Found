alter table public.push_config
  add column if not exists invoke_key text not null default 'PENDING_RUNTIME_KEY';

create or replace function private.dispatch_student_push()
returns trigger language plpgsql security definer set search_path=''
as $$
declare edge_key text;
begin
  select invoke_key into edge_key from public.push_config where singleton=true;
  perform net.http_post(
    url := 'https://wuirrnyimlcssnciqeod.supabase.co/functions/v1/send-student-push',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer ' || edge_key
    ),
    body := jsonb_build_object('notification_id',new.id),
    timeout_milliseconds := 5000
  );
  return new;
end $$;
