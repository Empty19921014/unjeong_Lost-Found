create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.student_accounts(student_id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.push_deliveries (
  notification_id uuid not null references public.student_notifications(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  delivered_at timestamptz,
  last_error text,
  attempt_count integer not null default 0,
  primary key (notification_id, subscription_id)
);

create table if not exists public.push_config (
  singleton boolean primary key default true check (singleton),
  vapid_public_key text not null,
  vapid_private_key text not null,
  subject text not null default 'mailto:been07250725@gmail.com',
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.push_deliveries enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subscriptions, public.push_deliveries, public.push_config from anon, authenticated;

create index if not exists push_subscriptions_student_idx on public.push_subscriptions(student_id);
create index if not exists push_deliveries_pending_idx on public.push_deliveries(notification_id) where delivered_at is null;

create or replace function public.student_set_push_subscription(
  p_session_token text,
  p_endpoint text,
  p_p256dh text default null,
  p_auth text default null,
  p_user_agent text default null,
  p_enabled boolean default true
) returns void
language plpgsql security definer set search_path=''
as $$
declare sid text;
begin
  sid := private.student_for_session(p_session_token);
  if sid is null then raise exception '로그인이 만료되었습니다.'; end if;
  if char_length(p_endpoint) not between 20 and 2048 then raise exception '올바르지 않은 푸시 구독 정보입니다.'; end if;
  if not p_enabled then
    delete from public.push_subscriptions where endpoint=p_endpoint and student_id=sid;
    return;
  end if;
  if char_length(coalesce(p_p256dh,'')) < 20 or char_length(coalesce(p_auth,'')) < 8 then
    raise exception '푸시 암호화 키가 올바르지 않습니다.';
  end if;
  insert into public.push_subscriptions(student_id,endpoint,p256dh,auth,user_agent)
  values(sid,p_endpoint,p_p256dh,p_auth,left(p_user_agent,300))
  on conflict(endpoint) do update
    set student_id=excluded.student_id,p256dh=excluded.p256dh,auth=excluded.auth,
        user_agent=excluded.user_agent,updated_at=now();
end $$;

revoke execute on function public.student_set_push_subscription(text,text,text,text,text,boolean) from public;
grant execute on function public.student_set_push_subscription(text,text,text,text,text,boolean) to anon,authenticated;

create extension if not exists pg_net with schema extensions;

create or replace function private.dispatch_student_push()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  perform net.http_post(
    url := 'https://wuirrnyimlcssnciqeod.supabase.co/functions/v1/send-student-push',
    headers := jsonb_build_object('Content-Type','application/json'),
    body := jsonb_build_object('notification_id',new.id),
    timeout_milliseconds := 5000
  );
  return new;
end $$;

drop trigger if exists dispatch_student_push on public.student_notifications;
create trigger dispatch_student_push
after insert on public.student_notifications
for each row execute function private.dispatch_student_push();

insert into public.push_config(singleton,vapid_public_key,vapid_private_key)
values(true,'BIih8zuUbwiM_XMc6t1XTeLlKuVlBFT2lPGMIybVCTn0EqfeL2gi7posKDO2yOf1DfT-p1mR9VFLESRaasGCryA','PENDING_RUNTIME_SECRET')
on conflict(singleton) do update set vapid_public_key=excluded.vapid_public_key,updated_at=now();
