import { expect, it } from 'vitest';
import { catalogue } from '@accords/maps';
import { initialState } from '@accords/engine';
import { adminSql } from './support';

// The database copies each Map's starting position from the engine. If this fails, a Map or the
// engine changed: add a migration that inserts or replaces the row (never edit an earlier one).
const maps = Object.values(catalogue);

it('stores a starting position for every Map in the catalogue and no other', async () => {
  const rows = await adminSql<{ map_id: string }>('select map_id from public.map_starts');
  expect(rows.map((r) => r.map_id).sort()).toEqual(maps.map((m) => m.id).sort());
});

it.each(maps)(
  'the stored starting position of $name equals the engine initialState',
  async (map) => {
    const data = await adminSql<{ nations: string[]; state: unknown }>(
      `select * from public.map_starts where map_id = '${map.id}'`,
    );
    expect(data).toHaveLength(1);
    expect(data[0]?.nations).toEqual(map.nations.map((n) => n.id));
    expect(data[0]?.state).toEqual(initialState(map));
  },
);
