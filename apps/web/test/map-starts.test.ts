import { expect, it } from 'vitest';
import { europe } from '@accords/maps';
import { initialState } from '@accords/engine';
import { admin } from './support';

// The database copies each Map's starting position from the engine. If this fails, the Map or
// the engine changed: add a migration that replaces the row (see supabase/migrations/*_games.sql).
it('the stored starting position of Europe equals the engine initialState', async () => {
  const { data, error } = await admin().from('map_starts').select('*').eq('map_id', 'europe');
  expect(error).toBeNull();
  expect(data).toHaveLength(1);
  expect(data?.[0].nations).toEqual(europe.nations.map((n) => n.id));
  expect(data?.[0].state).toEqual(initialState(europe));
});
