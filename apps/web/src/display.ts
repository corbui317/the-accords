// The table surface is a device setting: kept in browser storage, never sent to the server.
export const tables = [
  { value: 'wood', label: 'Dark wood' },
  { value: 'felt', label: 'Green felt' },
  { value: 'cardboard', label: 'Brown cardboard' },
] as const;
export type Table = (typeof tables)[number]['value'];

const key = 'table-surface';

// Storage can be blocked (private modes, cookie settings): then the choice lasts until reload.
export function savedTable(): Table {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(key);
  } catch {
    // Blocked storage: the default table.
  }
  return tables.find((t) => t.value === saved)?.value ?? 'wood';
}

// The stylesheet keys off this attribute on the page root.
export function applyTable(table: Table) {
  document.documentElement.dataset.table = table;
  try {
    localStorage.setItem(key, table);
  } catch {
    // Blocked storage: shown for this visit only.
  }
}
