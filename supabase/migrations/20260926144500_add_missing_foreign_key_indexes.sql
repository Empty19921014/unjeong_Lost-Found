create index if not exists content_reports_reporter_id_idx
  on public.content_reports (reporter_id);

create index if not exists inquiries_replied_by_idx
  on public.inquiries (replied_by);
