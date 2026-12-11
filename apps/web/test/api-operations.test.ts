import { describe, expect, it } from 'vitest';
import { functions, reads } from '@accords/api';
import { adminSql } from './support';

// Every entry in packages/api must match the database: the function exists with exactly the
// listed argument names, and every read's query is valid SQL over existing tables and columns.

describe('the list of Game operations', () => {
  it.each(Object.entries(functions))('%s exists with the listed arguments', async (name, op) => {
    const found = await adminSql<{ args: string[] | null; returns_set: boolean }>(
      `select (select coalesce(json_agg(n order by o), '[]') from unnest(proargnames, proargmodes)
                with ordinality as a(n, m, o) where coalesce(m, 'i') = 'i') as args, proretset as returns_set from pg_proc
       where pronamespace = 'public'::regnamespace and proname = '${name}'`,
    );
    expect(found).toHaveLength(1);
    expect(found[0]!.args ?? []).toEqual(op.args);
    // A function that returns rows is a set-returning one, and the other kind is not.
    expect(found[0]!.returns_set).toBe(op.shape === 'rows');
  });

  it.each(Object.entries(reads))('read %s is a valid query', async (name, { query }) => {
    // (One call, because each call is its own database session.) Preparing a statement checks its tables, columns and parameter without running it.
    await adminSql(`prepare read_${name} as ${query}; deallocate read_${name}`);
  });
});
