alter table public.lost_items
  drop constraint if exists lost_items_category_check;

alter table public.lost_items
  add constraint lost_items_category_check
  check (category in ('전자기기', '학용품', '의류', '카드', '기타'));
