import { useState } from 'react';
import { applyTable, savedTable, tables } from './display';

export function Settings() {
  const [table, setTable] = useState(savedTable);
  return (
    <section className="settings paper" aria-labelledby="display">
      <h2 id="display">Display</h2>
      <fieldset>
        <legend>Table surface</legend>
        {tables.map((t) => (
          <label key={t.value} className="choice">
            <input
              type="radio"
              name="table"
              checked={table === t.value}
              onChange={() => {
                applyTable(t.value);
                setTable(t.value);
              }}
            />
            {t.label}
          </label>
        ))}
      </fieldset>
    </section>
  );
}
