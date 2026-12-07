// The table surface is a device setting: kept in browser storage, never sent to the server.
export const tables = [
  { value: 'wood', label: 'Dark wood' },
  { value: 'felt', label: 'Green felt' },
  { value: 'cardboard', label: 'Brown cardboard' },
] as const;
export type Table = (typeof tables)[number]['value'];

const key = 'table-surface';

export function savedTable(): Table {
  const saved = localStorage.getItem(key);
  return tables.find((t) => t.value === saved)?.value ?? 'wood';
}

// The stylesheet keys off this attribute on the page root.
export function applyTable(table: Table) {
  localStorage.setItem(key, table);
  document.documentElement.dataset.table = table;
}
