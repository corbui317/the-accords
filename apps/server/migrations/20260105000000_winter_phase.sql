-- The Winter adjustment Phase is stored with season 'winter' (the engine's own season for it);
-- the first version of this table only allowed spring and autumn, so resolving an Autumn
-- orders Phase that led to adjustments could not create the next Phase.
alter table public.phases drop constraint phases_season_check;
alter table public.phases
  add constraint phases_season_check check (season in ('spring', 'autumn', 'winter'));
