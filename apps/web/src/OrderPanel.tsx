import { useMemo, useState } from 'react';
import type { GameState, MapData, Order, ProvinceId, Unit } from '@accords/engine';
import { legalBuilds } from '@accords/engine';
import { legalForUnit, orderableUnits, slotOf } from './orders';
import { describe, kindLabels, kindsOf, narrow } from './order-entry';
import type { Kind } from './order-entry';
import type { Highlight, Mark } from './Board';

type Selection = { unit: Unit; kind?: Kind; picks: ProvinceId[] };

const sameUnit = (a: Unit, b: { province: string; type: string }) =>
  a.province === b.province && a.type === b.type;

/**
 * Order entry for one Seat: tap a Unit, pick the kind of Order, tap targets on the Map. Every
 * choice comes from the engine's legal Orders, so an illegal Order cannot be built.
 */
export function useOrderEntry(opts: {
  map: MapData;
  state: GameState | undefined;
  nation: string;
  orders: Order[];
  disabled: boolean;
  /** Gets a function from the latest Orders to the new ones, so quick taps never overwrite each other. */
  onChange: (change: (latest: Order[]) => Order[]) => void;
}) {
  const { map, state, nation, orders, disabled, onChange } = opts;
  const [sel, setSel] = useState<Selection | null>(null);
  const units = useMemo(() => (state ? orderableUnits(state, nation) : []), [state, nation]);
  const builds = useMemo(
    () => (state ? legalBuilds(map, state, nation) : []),
    [map, state, nation],
  );
  const options = useMemo(
    () => (sel && state ? legalForUnit(map, state, sel.unit) : []),
    [map, state, sel],
  );

  function put(order: Order) {
    const slot = slotOf(order);
    onChange((latest) => [...latest.filter((o) => slotOf(o) !== slot), order]);
    setSel(null);
  }
  function clear(order: Order) {
    onChange((latest) => latest.filter((o) => slotOf(o) !== slotOf(order)));
  }

  const narrowed = sel?.kind ? narrow(options, sel.kind, sel.picks) : null;

  function tap(province: ProvinceId) {
    if (disabled) return;
    if (sel?.kind && narrowed?.next.includes(province)) {
      const picks = [...sel.picks, province];
      const after = narrow(options, sel.kind, picks);
      const only = after.complete.length === 1 && after.next.length === 0;
      if (only && after.complete[0]) return put(after.complete[0]);
      return setSel({ ...sel, picks });
    }
    const unit = units.find((u) => u.province === province);
    if (unit) setSel(sel && sameUnit(sel.unit, unit) ? null : { unit, picks: [] });
    else setSel(null);
  }

  function chooseKind(kind: Kind) {
    if (!sel) return;
    const after = narrow(options, kind, []);
    const only = after.complete.length === 1 && after.next.length === 0;
    if (only && after.complete[0]) return put(after.complete[0]);
    setSel({ ...sel, kind, picks: [] });
  }

  const highlights: Record<string, Highlight> = {};
  const marks: Mark[] = [];
  for (const o of orders) {
    if (o.kind === 'move' || o.kind === 'retreat') {
      marks.push({ kind: 'move', from: o.unit.province, to: o.to });
    } else if (o.kind === 'support') {
      marks.push({ kind: 'support', from: o.unit.province, to: o.to ?? o.target.province });
    } else if (o.kind === 'convoy') {
      marks.push({ kind: 'convoy', from: o.unit.province, to: o.to });
    }
  }
  if (sel) {
    highlights[sel.unit.province] = 'selected';
    for (const p of narrowed?.next ?? []) highlights[p] = 'target';
    for (const p of sel.picks) highlights[p] = 'picked';
  } else if (!disabled) {
    for (const u of units) highlights[u.province] = 'mine';
  }

  const panel = (
    <section aria-label="Your Orders" className="order-panel">
      <h2>Your Orders</h2>
      {disabled && <p>Orders are closed for this Phase.</p>}
      {!disabled && !sel && (
        <p>
          {units.length === 0 && builds.length === 0
            ? 'You have nothing to order this Phase.'
            : 'Tap one of your Units on the Map to give it an Order. Units without an Order hold.'}
        </p>
      )}
      {sel && (
        <div role="group" aria-label="Choose an Order">
          <p>
            <strong>
              {sel.unit.type === 'army' ? 'Army' : 'Fleet'} in{' '}
              {map.provinces.find((p) => p.id === sel.unit.province)?.name}
            </strong>
          </p>
          {!sel.kind && (
            <div className="order-choices">
              {kindsOf(options).map((k) => (
                <button key={k} type="button" onClick={() => chooseKind(k)}>
                  {kindLabels[k]}
                </button>
              ))}
            </div>
          )}
          {sel.kind && (
            <>
              <p>
                {narrowed && narrowed.next.length > 0
                  ? `${kindLabels[sel.kind]}: tap a highlighted Province on the Map.`
                  : `${kindLabels[sel.kind]}: choose one.`}
              </p>
              <div className="order-choices">
                {narrowed?.complete.map((o) => (
                  <button key={JSON.stringify(o)} type="button" onClick={() => put(o)}>
                    {describe(map, o)}
                  </button>
                ))}
              </div>
            </>
          )}
          <button type="button" className="quiet" onClick={() => setSel(null)}>
            Cancel
          </button>
        </div>
      )}
      {!disabled && !sel && builds.length > 0 && (
        <div role="group" aria-label="Builds">
          <p>You may build:</p>
          <div className="order-choices">
            {builds.map((b) => (
              <button key={JSON.stringify(b)} type="button" onClick={() => put(b)}>
                {describe(map, b)}
              </button>
            ))}
          </div>
        </div>
      )}
      <ul aria-label="Orders given">
        {orders.map((o) => (
          <li key={slotOf(o)}>
            {describe(map, o)}{' '}
            {!disabled && (
              <button type="button" className="quiet" onClick={() => clear(o)}>
                Clear
              </button>
            )}
          </li>
        ))}
        {orders.length === 0 && <li>No Orders yet: every Unit will hold.</li>}
      </ul>
    </section>
  );

  return { tap, highlights, marks, panel };
}
