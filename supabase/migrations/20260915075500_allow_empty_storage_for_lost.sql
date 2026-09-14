alter table public.lost_items drop constraint if exists lost_items_storage_place_check;
alter table public.lost_items add constraint lost_items_storage_place_check
  check (
    (post_type = 'lost' and storage_place = '')
    or (post_type = 'found' and char_length(storage_place) between 1 and 80)
  );
