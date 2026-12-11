import { expect, it } from 'vitest';
import { europe } from '@accords/maps';
import { initialState } from '@accords/engine';
import { adminSql } from './support';

// The database copies each Map's starting position from the engine. If this fails, the Map or
// the engine changed: add a migration that replaces the row (the row is inserted in apps/server/migrations/20260101000000_baseline.sql).
it('the stored starting position of Europe equals the engine initialState', async () => {
  const data = await adminSql<{ nations: string[]; state: unknown }>(
    `select * from public.map_starts where map_id = 'europe'`,
  );
  expect(data).toHaveLength(1);
  expect(data[0]?.nations).toEqual(europe.nations.map((n) => n.id));
  expect(data[0]?.state).toEqual(initialState(europe));
});
