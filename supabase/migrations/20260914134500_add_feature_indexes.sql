create index if not exists inquiries_student_id_idx on public.inquiries(student_id);
create index if not exists lost_items_created_by_idx on public.lost_items(created_by);
create index if not exists student_favorites_item_id_idx on public.student_favorites(item_id);
create index if not exists student_notifications_item_id_idx on public.student_notifications(item_id);
