alter table public.push_config
  add column if not exists dispatch_secret text not null default 'PENDING_RUNTIME_SECRET';

create or replace function private.dispatch_student_push()
returns trigger language plpgsql security definer set search_path=''
as $$
declare edge_key text; dispatch_key text;
begin
  select invoke_key,dispatch_secret into edge_key,dispatch_key
  from public.push_config where singleton=true;
  perform net.http_post(
    url := 'https://wuirrnyimlcssnciqeod.supabase.co/functions/v1/send-student-push',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer ' || edge_key,
      'X-Push-Dispatch-Secret',dispatch_key
    ),
    body := jsonb_build_object('notification_id',new.id),
    timeout_milliseconds := 5000
  );
  return new;
end $$;
