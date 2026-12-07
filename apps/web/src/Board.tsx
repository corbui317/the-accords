import { useState } from 'react';
import type { GameState, MapData, Unit } from '@accords/engine';
import { europeArt } from '@accords/maps';
import type { MapArt } from '@accords/maps';
import {
  BoardDefs,
  CompassRose,
  Frame,
  TitlePlate,
  ink,
  margin,
  paperCoast,
  paperLand,
  seaColor,
  supplyStar,
} from './BoardArt';

// The Map: one shape per Province from the Map's own drawing, then Supply Center markers,
// Province names and Units on top. Nation colours come from the Map data.

const zoomSteps = [1, 1.5, 2, 3, 4];
const phoneQuery = '(max-width: 899px)';

function readable(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1b1b1b' : '#ffffff';
}

export function unitAnchor(art: MapArt, unit: Unit) {
  return (unit.coast && art.units[`${unit.province}/${unit.coast}`]) || art.units[unit.province];
}

export type Highlight = 'mine' | 'selected' | 'target' | 'picked' | 'dislodged' | 'standoff';
export type Mark = {
  kind: 'move' | 'support' | 'convoy';
  from: string;
  to: string;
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
  art = europeArt,
  highlights = {},
  marks = [],
  onTap,
}: {
  map: MapData;
  state: GameState;
  art?: MapArt;
  /** Province id to emphasis, for order entry. */
  highlights?: Record<string, Highlight>;
  /** Orders drawn as lines between Provinces. */
  marks?: Mark[];
  /** Called with the Province id when a Province is tapped. */
  onTap?: ((province: string) => void) | undefined;
}) {
  const [zoom, setZoom] = useState(() => (window.matchMedia(phoneQuery).matches ? 2 : 1));
  const color = new Map(map.nations.map((n) => [n.id, n.color]));
  const nationName = new Map(map.nations.map((n) => [n.id, n.name]));
  const provinces = new Map(map.provinces.map((p) => [p.id, p]));
  const step = (by: number) =>
    setZoom((z) => {
      const i = zoomSteps.indexOf(z);
      return zoomSteps[Math.min(zoomSteps.length - 1, Math.max(0, i + by))] ?? z;
    });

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
      <div className="board-scroll" tabIndex={0} role="region" aria-label="Map">
        <svg
          viewBox={`${-margin} ${-margin} ${art.width + 2 * margin} ${art.height + 2 * margin}`}
          style={{ width: `${zoom * 100}%` }}
          role="img"
          aria-label={`${map.name} Map`}
          data-testid="board"
        >
          <BoardDefs />
          <g>
            {map.provinces.map((p) => {
              const owner = state.supplyCenters[p.id];
              const base = p.kind === 'sea' ? seaColor : p.kind === 'land' ? paperLand : paperCoast;
              // Watercolour wash: the owner's colour thinned out over the paper.
              const fill = owner
                ? `color-mix(in srgb, ${color.get(owner) ?? '#888'} 45%, ${paperLand})`
                : base;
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
                <line
                  key={`${m.kind}-${m.from}-${m.to}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={
                    m.failed
                      ? '#c53030'
                      : m.kind === 'move'
                        ? '#111'
                        : m.kind === 'support'
                          ? '#2f855a'
                          : '#2b6cb0'
                  }
                  strokeWidth={4}
                  strokeDasharray={m.kind === 'move' ? undefined : '8 6'}
                  strokeLinecap="round"
                  markerEnd={m.kind === 'move' ? 'url(#arrow)' : undefined}
                  opacity={m.failed ? 0.8 : 1}
                  data-mark={m.kind}
                  data-from={m.from}
                  data-to={m.to}
                  data-failed={m.failed === undefined ? undefined : String(m.failed)}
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
                  transform={`translate(${at.x + 18} ${at.y + 16})`}
                  data-dislodged={u.province}
                  data-nation={u.nation}
                  data-type={u.type}
                  role="img"
                  aria-label={`Dislodged ${nationName.get(u.nation)} ${u.type === 'army' ? 'Army' : 'Fleet'} in ${where}`}
                >
                  {u.type === 'army' ? (
                    <circle
                      r={11}
                      fill={fill}
                      stroke="#c53030"
                      strokeWidth={3}
                      strokeDasharray="4 3"
                    />
                  ) : (
                    <path
                      d="M-13 -4H13L8 7H-8Z"
                      fill={fill}
                      stroke="#c53030"
                      strokeWidth={3}
                      strokeDasharray="4 3"
                      strokeLinejoin="round"
                    />
                  )}
                  <text
                    y={1}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={11}
                    fontWeight={800}
                    fill={readable(fill)}
                  >
                    {u.type === 'army' ? 'A' : 'F'}
                  </text>
                </g>
              );
            })}
            {state.units.map((u) => {
              const at = unitAnchor(art, u);
              if (!at) return null;
              const fill = color.get(u.nation) ?? '#888';
              const ink = readable(fill);
              const where = provinces.get(u.province)?.name ?? u.province;
              return (
                <g
                  key={`${u.province}-${u.type}`}
                  transform={`translate(${at.x} ${at.y})`}
                  data-unit={u.province}
                  data-nation={u.nation}
                  data-type={u.type}
                  role="img"
                  aria-label={`${nationName.get(u.nation)} ${u.type === 'army' ? 'Army' : 'Fleet'} in ${where}`}
                >
                  {u.type === 'army' ? (
                    <circle r={12} fill={fill} stroke="#111" strokeWidth={2.5} />
                  ) : (
                    <path
                      d="M-14 -4H14L9 8H-9Z M-1 -4V-12H1V-4"
                      fill={fill}
                      stroke="#111"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                    />
                  )}
                  <text
                    y={u.type === 'army' ? 0.5 : 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={12}
                    fontWeight={800}
                    fill={ink}
                  >
                    {u.type === 'army' ? 'A' : 'F'}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
}
