import { useRef, useState } from 'react';
import type { GameState, MapData, Unit } from '@accords/engine';
import type { MapArt } from '@accords/maps';
import {
  BoardDefs,
  CompassRose,
  Frame,
  PencilArrow,
  Scenery,
  TitlePlate,
  UnitToken,
  ink,
  margin,
  paperLand,
  provinceFill,
  seaColor,
  supplyStar,
} from './BoardArt';

// The Map: one shape per Province from the Map's own drawing, then Supply Center markers,
// Province names and Units on top. Nation colours come from the Map data.

// 0 fits the whole board in the window: a tall Map is taller than a desktop window at full width.
const zoomSteps = [0, 1, 1.5, 2, 3, 4];
const phoneQuery = '(max-width: 899px)';

export function unitAnchor(art: MapArt, unit: Unit) {
  return (unit.coast && art.units[`${unit.province}/${unit.coast}`]) || art.units[unit.province];
}

/**
 * Gives each Unit an id that survives a move, so the same drawing slides instead of being redrawn.
 * A Unit keeps its id where the Phase's successful Moves (`arrivals`) or staying put take it,
 * so a Unit moving into a Province another just left slides from the right place. Any other
 * mover takes the id of the nearest unclaimed Unit of its Nation and type from the last state.
 * shortcut: without arrivals the nearest is a guess; two lookalike Units may swap ids and slide
 * crossed, but both still end in the right Provinces.
 */
function useUnitIds(art: MapArt, units: Unit[], arrivals: Mark[]) {
  const last = useRef<{ id: number; unit: Unit }[]>([]);
  const next = useRef(0);
  const seen = useRef('');
  const free = [...last.current];
  const moves = arrivals.filter((m) => m.kind === 'move' && !m.failed);
  // Only on the render that first shows this position: a re-render must not move ids again.
  const key = JSON.stringify(moves);
  const dest = new Map(key === seen.current ? [] : moves.map((m) => [m.from, m.to]));
  seen.current = key;
  const ids: (number | undefined)[] = units.map(() => undefined);
  const claim = (i: number, j: number) => {
    ids[i] = (free[j] as { id: number }).id;
    free.splice(j, 1);
  };
  units.forEach((u, i) => {
    const j = free.findIndex(
      (f) =>
        (dest.get(f.unit.province) ?? f.unit.province) === u.province &&
        f.unit.nation === u.nation &&
        f.unit.type === u.type,
    );
    if (j >= 0) claim(i, j);
  });
  units.forEach((u, i) => {
    if (ids[i] !== undefined) return;
    const at = unitAnchor(art, u);
    let best = -1;
    let bestDistance = Infinity;
    free.forEach((f, j) => {
      const from = unitAnchor(art, f.unit);
      if (!at || !from || f.unit.nation !== u.nation || f.unit.type !== u.type) return;
      const d = (at.x - from.x) ** 2 + (at.y - from.y) ** 2;
      if (d < bestDistance) [best, bestDistance] = [j, d];
    });
    if (best >= 0) claim(i, best);
    else ids[i] = next.current++;
  });
  const result = ids as number[];
  last.current = units.map((unit, i) => ({ id: result[i] as number, unit }));
  return result;
}

export type Highlight = 'mine' | 'selected' | 'target' | 'picked' | 'dislodged' | 'standoff';
export type Mark = {
  kind: 'move' | 'support' | 'convoy';
  from: string;
  to: string;
  /** The ordering Nation: its colour is the pencil colour. */
  nation?: string;
  /** Set when showing results: the Order did not work. */
  failed?: boolean;
};

const highlightStroke: Record<Highlight, string> = {
  mine: '#2b6cb0',
  selected: '#c05621',
  target: '#2f855a',
  picked: '#805ad5',
  dislodged: '#c53030',
  standoff: '#dd6b20',
};

export function Board({
  map,
  state,
  art,
  highlights = {},
  marks = [],
  arrivals = [],
  onTap,
}: {
  map: MapData;
  state: GameState;
  art: MapArt;
  /** Province id to emphasis, for order entry. */
  highlights?: Record<string, Highlight>;
  /** Orders drawn as lines between Provinces. */
  marks?: Mark[];
  /** The Orders of the Phase that led to this position, so moved Units slide from where they were. */
  arrivals?: Mark[];
  /** Called with the Province id when a Province is tapped. */
  onTap?: ((province: string) => void) | undefined;
}) {
  const unitIds = useUnitIds(art, state.units, arrivals);
  const [zoom, setZoom] = useState(() => (window.matchMedia(phoneQuery).matches ? 2 : 1));
  const color = new Map(map.nations.map((n) => [n.id, n.color]));
  const nationName = new Map(map.nations.map((n) => [n.id, n.name]));
  const provinces = new Map(map.provinces.map((p) => [p.id, p]));
  const scroller = useRef<HTMLDivElement>(null);
  const step = (by: number) => {
    // Where the board already fits at full width, step 0 would look the same as 1: skip it.
    const fullHeight =
      ((scroller.current?.clientWidth ?? 0) * (art.height + 2 * margin)) / (art.width + 2 * margin);
    const first = fullHeight <= window.innerHeight * 0.75 ? 1 : 0;
    setZoom((z) => {
      const i = zoomSteps.indexOf(Math.max(first, z));
      return zoomSteps[Math.min(zoomSteps.length - 1, Math.max(first, i + by))] ?? z;
    });
  };

  return (
    <div className="board">
      <div className="board-zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" onClick={() => step(-1)}>
          −
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => step(1)}>
          +
        </button>
      </div>
      <div ref={scroller} className="board-scroll" tabIndex={0} role="region" aria-label="Map">
        <svg
          viewBox={`${-margin} ${-margin} ${art.width + 2 * margin} ${art.height + 2 * margin}`}
          style={zoom ? { width: `${zoom * 100}%` } : { width: '100%', maxHeight: '75vh' }}
          role="img"
          aria-label={`${map.name} Map`}
          data-testid="board"
        >
          <BoardDefs />
          <g>
            {map.provinces.map((p) => {
              const owner = state.supplyCenters[p.id];
              const fill = provinceFill(p.kind, owner ? (color.get(owner) ?? '#888') : undefined);
              return (
                <path
                  key={p.id}
                  d={art.shapes[p.id]}
                  fill={fill}
                  stroke={highlights[p.id] ? highlightStroke[highlights[p.id] as Highlight] : ink}
                  strokeWidth={highlights[p.id] ? 4 : 1.3}
                  strokeLinejoin="round"
                  data-province={p.id}
                  data-kind={p.kind}
                  data-highlight={highlights[p.id]}
                  data-tap-x={art.units[p.id]?.x}
                  data-tap-y={art.units[p.id]?.y}
                  style={onTap ? { cursor: 'pointer' } : undefined}
                  onClick={onTap ? () => onTap(p.id) : undefined}
                >
                  <title>{p.name}</title>
                </path>
              );
            })}
          </g>
          <g pointerEvents="none" data-board-part="sea-waves">
            {map.provinces
              .filter((p) => p.kind === 'sea')
              .map((p) => (
                <path key={p.id} d={art.shapes[p.id]} fill="url(#waves)" />
              ))}
          </g>
          {art.scenery && <Scenery {...art.scenery} />}
          <rect
            x={0}
            y={0}
            width={art.width}
            height={art.height}
            fill="url(#grain)"
            pointerEvents="none"
          />
          <g pointerEvents="none">
            {map.provinces.map((p) => {
              const at = art.labels[p.id];
              if (!at) return null;
              const owner = state.supplyCenters[p.id];
              return (
                <g key={p.id}>
                  <text
                    x={at.x}
                    y={at.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={15}
                    fontWeight={p.supplyCenter ? 700 : 400}
                    fontStyle={p.kind === 'sea' ? 'italic' : 'normal'}
                    fill={p.kind === 'sea' ? '#2c4a5e' : ink}
                    stroke={p.kind === 'sea' ? seaColor : paperLand}
                    strokeWidth={3}
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    style={{ fontFamily: 'var(--font-title)' }}
                  >
                    {p.id.toUpperCase()}
                  </text>
                  {p.supplyCenter && (
                    <g transform={`translate(${at.x - 23} ${at.y})`}>
                      {owner && (
                        // The stamp: an inked ring, a little off true, round the owner's star.
                        <circle
                          r={11.5}
                          cx={0.8}
                          cy={-0.6}
                          fill="none"
                          stroke={color.get(owner) ?? '#888'}
                          strokeWidth={1.4}
                          strokeDasharray="30 3"
                          opacity={0.8}
                        />
                      )}
                      <path
                        d={supplyStar}
                        fill={owner ? (color.get(owner) ?? '#888') : paperLand}
                        stroke={ink}
                        strokeWidth={owner ? 1.6 : 1.2}
                        strokeLinejoin="round"
                        data-supply-center={p.id}
                        data-owner={owner ?? ''}
                      >
                        <title>
                          {p.name} Supply Center, {owner ? nationName.get(owner) : 'neutral'}
                        </title>
                      </path>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
          <Frame width={art.width} height={art.height} />
          <CompassRose x={80} y={110} radius={46} />
          <TitlePlate x={170} y={14} width={210} mapName={map.name} />
          <g pointerEvents="none">
            {marks.map((m) => {
              const a = art.units[m.from];
              const b = art.units[m.to];
              if (!a || !b) return null;
              return (
                <PencilArrow
                  key={`${m.kind}-${m.from}-${m.to}`}
                  kind={m.kind}
                  from={{ ...a, id: m.from }}
                  to={{ ...b, id: m.to }}
                  color={(m.nation && color.get(m.nation)) || ink}
                  failed={m.failed}
                />
              );
            })}
          </g>
          <g pointerEvents="none">
            {state.dislodged.map(({ unit: u }) => {
              const at = unitAnchor(art, u);
              if (!at) return null;
              const fill = color.get(u.nation) ?? '#888';
              const where = provinces.get(u.province)?.name ?? u.province;
              return (
                <g
                  key={`dislodged-${u.province}-${u.type}`}
                  transform={`translate(${at.x + 20} ${at.y + 18}) scale(0.8)`}
                  data-dislodged={u.province}
                  data-nation={u.nation}
                  data-type={u.type}
                  role="img"
                  aria-label={`Dislodged ${nationName.get(u.nation)} ${u.type === 'army' ? 'Army' : 'Fleet'} in ${where}`}
                >
                  <UnitToken type={u.type} color={fill} dislodged />
                </g>
              );
            })}
            {/* Drawn in id order: React moves a node that changes place, and a moved node cannot slide. */}
            {state.units
              .map((u, i) => ({ u, id: unitIds[i] as number }))
              .sort((a, b) => a.id - b.id)
              .map(({ u, id }) => {
                const at = unitAnchor(art, u);
                if (!at) return null;
                const fill = color.get(u.nation) ?? '#888';
                const where = provinces.get(u.province)?.name ?? u.province;
                return (
                  <g
                    key={id}
                    style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
                    data-unit={u.province}
                    data-nation={u.nation}
                    data-type={u.type}
                    role="img"
                    aria-label={`${nationName.get(u.nation)} ${u.type === 'army' ? 'Army' : 'Fleet'} in ${where}`}
                  >
                    <UnitToken type={u.type} color={fill} />
                  </g>
                );
              })}
          </g>
        </svg>
      </div>
    </div>
  );
}
