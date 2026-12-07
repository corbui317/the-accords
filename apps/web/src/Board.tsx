import { useState } from 'react';
import type { GameState, MapData, Unit } from '@accords/engine';
import { europeArt } from '@accords/maps';
import type { MapArt } from '@accords/maps';
import {
  BoardDefs,
  CompassRose,
  Frame,
  PencilArrow,
  TitlePlate,
  UnitToken,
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

export function unitAnchor(art: MapArt, unit: Unit) {
  return (unit.coast && art.units[`${unit.province}/${unit.coast}`]) || art.units[unit.province];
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
            {state.units.map((u) => {
              const at = unitAnchor(art, u);
              if (!at) return null;
              const fill = color.get(u.nation) ?? '#888';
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
