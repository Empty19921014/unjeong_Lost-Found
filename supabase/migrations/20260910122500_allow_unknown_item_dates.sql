alter table public.lost_items
  alter column found_date drop not null;

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(btrim(message)) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.inquiries enable row level security;
revoke all on public.inquiries from anon, authenticated;
grant insert (message) on public.inquiries to anon, authenticated;
grant select on public.inquiries to authenticated;

create policy "Anyone can submit inquiries"
on public.inquiries for insert to anon, authenticated
with check (char_length(btrim(message)) between 1 and 500);

create policy "Admins read inquiries"
on public.inquiries for select to authenticated
using (public.is_admin());
