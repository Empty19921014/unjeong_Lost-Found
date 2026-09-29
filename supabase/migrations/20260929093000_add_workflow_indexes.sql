create index if not exists content_reports_target_status_idx on public.content_reports(target_type,target_id,status,reporter_id);
create index if not exists school_announcements_created_by_idx on public.school_announcements(created_by);
