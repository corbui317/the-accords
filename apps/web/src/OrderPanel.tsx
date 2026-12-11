import { useMemo, useState } from 'react';
import type { GameState, MapData, Order, ProvinceId, Unit } from '@accords/engine';
import { adjustment, legalBuilds, legalOrders, orderableUnits, unitKeyOf } from '@accords/engine';
import { describe, kindLabels, kindsOf, narrow } from './order-entry';
import type { Kind } from './order-entry';
import type { Highlight, Mark } from './Board';

type Selection = { unit: Unit; kind?: Kind; picks: ProvinceId[] };

const sameUnit = (a: Unit, b: { province: string; type: string }) =>
  a.province === b.province && a.type === b.type;

function instructions(phase: GameState['phase'] | undefined, delta: number): string {
  if (phase === 'retreats') {
    return 'Tap one of your dislodged Units on the Map to retreat it or disband it. A Unit left without an Order is disbanded.';
  }
  if (phase === 'adjustments') {
    return delta > 0
      ? 'Tap a highlighted home Supply Center on the Map to build there.'
      : 'Tap one of your Units on the Map to disband it.';
  }
  return 'Tap one of your Units on the Map to give it an Order. Units without an Order hold.';
}

/**
 * Order entry for one Seat: tap a Unit, pick the kind of Order, tap targets on the Map. Every
 * choice comes from the engine's legal Orders, so an illegal Order cannot be built.
 */
export function useOrderEntry(opts: {
  /** Not known until the Game has loaded. */
  map: MapData | undefined;
  state: GameState | undefined;
  nation: string;
  orders: Order[];
  disabled: boolean;
  /** Why the server refused a listed Order, by unit key (see unitKeyOf). */
  reasons?: Record<string, string>;
  /** Gets a function from the latest Orders to the new ones, so quick taps never overwrite each other. */
  onChange: (change: (latest: Order[]) => Order[]) => void;
}) {
  const { map, state, nation, orders, disabled, reasons = {}, onChange } = opts;
  const [sel, setSel] = useState<Selection | null>(null);
  // Winter: the home Supply Center the Player tapped to build on.
  const [site, setSite] = useState<ProvinceId | null>(null);
  const winter = state?.phase === 'adjustments';
  const delta = state && winter ? adjustment(state, nation) : 0;
  const builds = useMemo(
    () => (map && state ? legalBuilds(map, state, nation) : []),
    [map, state, nation],
  );
  const placedBuilds = orders.filter((o) => o.kind === 'build');
  const placedDisbands = orders.filter((o) => o.kind === 'disband');
  const buildsLeft = Math.max(0, delta) - placedBuilds.length;
  const disbandsLeft = Math.max(0, -delta) - placedDisbands.length;
  const units = useMemo(() => {
    if (!map || !state) return [];
    const all = orderableUnits(state, nation);
    if (!winter) return all;
    // In Winter only a Nation with too many Units may pick Units, and only up to its surplus.
    return all.filter(
      (u) =>
        legalOrders(map, state, u).length > 0 &&
        (disbandsLeft > 0 || placedDisbands.some((o) => o.unit.province === u.province)),
    );
  }, [map, state, nation, winter, disbandsLeft, placedDisbands]);
  const sites = useMemo(
    () =>
      [...new Set(builds.map((b) => b.unit.province))].filter(
        (p) => buildsLeft > 0 || placedBuilds.some((o) => o.unit.province === p),
      ),
    [builds, buildsLeft, placedBuilds],
  );
  const options = useMemo(
    () => (map && sel && state ? legalOrders(map, state, sel.unit) : []),
    [map, state, sel],
  );

  function put(order: Order) {
    const unitKey = unitKeyOf(order);
    onChange((latest) => [...latest.filter((o) => unitKeyOf(o) !== unitKey), order]);
    setSel(null);
    setSite(null);
  }
  function clear(order: Order) {
    onChange((latest) => latest.filter((o) => unitKeyOf(o) !== unitKeyOf(order)));
  }

  const narrowed = sel?.kind ? narrow(options, sel.kind, sel.picks) : null;

  function tap(province: ProvinceId) {
    if (disabled) return;
    if (!sel && sites.includes(province)) return setSite(site === province ? null : province);
    if (sel?.kind && narrowed?.next.includes(province)) {
      const picks = [...sel.picks, province];
      const after = narrow(options, sel.kind, picks);
      const only = after.complete.length === 1 && after.next.length === 0;
      if (only && after.complete[0]) return put(after.complete[0]);
      return setSel({ ...sel, picks });
    }
    const unit = units.find((u) => u.province === province);
    setSite(null);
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
      marks.push({ kind: 'move', nation: o.nation, from: o.unit.province, to: o.to });
    } else if (o.kind === 'support') {
      marks.push({
        kind: 'support',
        nation: o.nation,
        from: o.unit.province,
        to: o.to ?? o.target.province,
      });
    } else if (o.kind === 'convoy') {
      marks.push({ kind: 'convoy', nation: o.nation, from: o.unit.province, to: o.to });
    }
  }
  if (sel) {
    highlights[sel.unit.province] = 'selected';
    for (const p of narrowed?.next ?? []) highlights[p] = 'target';
    for (const p of sel.picks) highlights[p] = 'picked';
  } else if (!disabled) {
    for (const u of units) highlights[u.province] = 'mine';
    for (const p of sites) highlights[p] = p === site ? 'selected' : 'target';
  }

  const panel = map && (
    <section aria-label="Your Orders" className="order-panel">
      <h2>Your Orders</h2>
      {disabled && <p>Orders are closed for this Phase.</p>}
      {!disabled && !sel && (
        <p>
          {units.length === 0 && builds.length === 0
            ? 'You have nothing to order this Phase.'
            : instructions(state?.phase, delta)}
        </p>
      )}
      {!disabled && !sel && winter && delta !== 0 && (
        <p aria-label="Adjustment balance">
          {delta > 0
            ? `You may build ${delta} Unit${delta === 1 ? '' : 's'}: ${placedBuilds.length} chosen.`
            : `You must disband ${-delta} Unit${delta === -1 ? '' : 's'}: ${placedDisbands.length} chosen. Any you leave are disbanded for you.`}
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
      {!disabled && !sel && site && (
        <div role="group" aria-label="Build here">
          <p>
            <strong>{map.provinces.find((p) => p.id === site)?.name}</strong>
          </p>
          <div className="order-choices">
            {builds
              .filter((b) => b.unit.province === site)
              .map((b) => (
                <button key={JSON.stringify(b)} type="button" onClick={() => put(b)}>
                  {describe(map, b)}
                </button>
              ))}
          </div>
          <button type="button" className="quiet" onClick={() => setSite(null)}>
            Cancel
          </button>
        </div>
      )}
      <ul aria-label="Orders given">
        {orders.map((o) => (
          <li key={unitKeyOf(o)}>
            {describe(map, o)}{' '}
            {reasons[unitKeyOf(o)] && <span role="alert">Refused: {reasons[unitKeyOf(o)]}</span>}{' '}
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
