-- The public view exposes only these non-sensitive presentation fields.
-- Student IDs and unmasked reporter names remain unavailable to anon users.
grant select (post_type, reporter_masked, handoff_type, return_location)
on table public.lost_items to anon;

grant select on table public.lost_items_public to anon, authenticated;
