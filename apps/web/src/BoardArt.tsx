import type { ReactNode } from 'react';
import type { ProvinceKind } from '@accords/engine';

// The printed-board dressing around the Map drawing: frame, compass rose, title plate, and the
// patterns for sea and paper. All of it is drawn here in code, original to The Accords (ADR 0004).

export const ink = '#2a2118';
export const paperLand = '#f3ecd8';
export const paperCoast = '#ece2c6';
export const seaColor = '#a9bfcc';
/** A Province's colour: bare paper or sea, or a Nation's colour thinned out like a watercolour wash. */
export function provinceFill(kind: ProvinceKind, nationColor?: string) {
  if (nationColor) return `color-mix(in srgb, ${nationColor} 45%, ${paperLand})`;
  return kind === 'sea' ? seaColor : kind === 'land' ? paperLand : paperCoast;
}
/** Margin around the Map drawing taken by the frame, in the drawing's own units. */
export const margin = 36;

function polygon(points: [number, number][]) {
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

/** A star with `n` points, centred on the origin, the first point straight up. */
function starPath(n: number, outer: number, inner: number) {
  return polygon(
    Array.from({ length: n * 2 }, (_, i) => {
      const r = i % 2 === 0 ? outer : inner;
      const a = (Math.PI * i) / n - Math.PI / 2;
      return [Math.cos(a) * r, Math.sin(a) * r] as [number, number];
    }),
  );
}

/** The printed Supply Center star. */
export const supplyStar = starPath(5, 8.5, 3.6);

export function BoardDefs() {
  return (
    <defs>
      <pattern id="waves" width="36" height="18" patternUnits="userSpaceOnUse">
        <path
          d="M0 6Q4.5 2 9 6T18 6T27 6T36 6M-9 15Q-4.5 11 0 15T9 15T18 15T27 15"
          fill="none"
          stroke="#5f7f93"
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.55"
        />
      </pattern>
      <pattern id="grain" width="14" height="14" patternUnits="userSpaceOnUse">
        <g fill={ink} opacity="0.05">
          <circle cx="2" cy="3" r="0.7" />
          <circle cx="9" cy="1.5" r="0.5" />
          <circle cx="12" cy="8" r="0.8" />
          <circle cx="5" cy="11" r="0.6" />
        </g>
      </pattern>
      <filter id="pencil" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="7" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="3.5" />
      </filter>
    </defs>
  );
}

/** Paper margin, a ruled border with tick marks, and corner diamonds. */
export function Frame({ width, height }: { width: number; height: number }) {
  const corners: [number, number][] = [
    [-16, -16],
    [width + 16, -16],
    [-16, height + 16],
    [width + 16, height + 16],
  ];
  return (
    <g pointerEvents="none" data-board-part="frame">
      <path
        fillRule="evenodd"
        fill="#e9dfc3"
        d={`M${-margin} ${-margin}H${width + margin}V${height + margin}H${-margin}Z M0 0V${height}H${width}V0Z`}
      />
      <rect
        x={-30}
        y={-30}
        width={width + 60}
        height={height + 60}
        fill="none"
        stroke={ink}
        strokeWidth={2.5}
      />
      <rect
        x={-16}
        y={-16}
        width={width + 32}
        height={height + 32}
        fill="none"
        stroke={ink}
        strokeWidth={8}
        strokeDasharray="12 12"
        opacity={0.75}
      />
      <rect x={0} y={0} width={width} height={height} fill="none" stroke={ink} strokeWidth={4} />
      {corners.map(([x, y]) => (
        <path
          key={`${x}-${y}`}
          d={polygon([
            [x, y - 11],
            [x + 11, y],
            [x, y + 11],
            [x - 11, y],
          ])}
          fill="#e9dfc3"
          stroke={ink}
          strokeWidth={2.5}
        />
      ))}
    </g>
  );
}

/** An eight-point compass rose with a letter N, centred on (x, y). */
export function CompassRose({ x, y, radius }: { x: number; y: number; radius: number }) {
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" data-board-part="compass-rose">
      <circle r={radius} fill={paperLand} fillOpacity={0.85} stroke={ink} strokeWidth={1.5} />
      <circle r={radius * 0.82} fill="none" stroke={ink} strokeWidth={0.8} />
      <path d={starPath(4, radius * 0.62, radius * 0.16)} fill="#8f6a3c" transform="rotate(45)" />
      <path d={starPath(4, radius * 0.95, radius * 0.2)} fill={ink} />
      <circle r={radius * 0.1} fill={paperLand} stroke={ink} strokeWidth={1} />
      <text
        y={-radius - 6}
        textAnchor="middle"
        fontSize={16}
        fontWeight={700}
        fill={ink}
        style={{ fontFamily: 'var(--font-title)' }}
      >
        N
      </text>
    </g>
  );
}

/** A plate with the game's name and the Map's name, in a double ruled border. */
export function TitlePlate({
  x,
  y,
  width,
  mapName,
}: {
  x: number;
  y: number;
  width: number;
  mapName: string;
}): ReactNode {
  const height = 50;
  return (
    <g pointerEvents="none" data-board-part="title-plate">
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={paperLand}
        stroke={ink}
        strokeWidth={2.5}
      />
      <rect
        x={x + 4}
        y={y + 4}
        width={width - 8}
        height={height - 8}
        rx={2}
        fill="none"
        stroke={ink}
        strokeWidth={0.8}
      />
      <text
        x={x + width / 2}
        y={y + 24}
        textAnchor="middle"
        fontSize={20}
        fontWeight={700}
        fill={ink}
        letterSpacing={2}
        style={{ fontFamily: 'var(--font-title)' }}
      >
        THE ACCORDS
      </text>
      <text
        x={x + width / 2}
        y={y + 40}
        textAnchor="middle"
        fontSize={11}
        fill={ink}
        letterSpacing={3}
        style={{ fontFamily: 'var(--font-title)' }}
      >
        {mapName.toUpperCase()}
      </text>
    </g>
  );
}

/** Mountains from the Map's drawing: not a Province, so nothing to tap. */
export function Scenery({ ground, peaks }: { ground: string; peaks: string }) {
  return (
    <g pointerEvents="none" data-board-part="scenery" stroke={ink} strokeLinejoin="round">
      <path d={ground} fill="#d6c8a2" strokeWidth={1.3} />
      <path d={peaks} fill={paperLand} strokeWidth={1.3} strokeLinecap="round" />
    </g>
  );
}

/** A small deterministic number from text, so each arrow wobbles the same way on every render. */
function hash(text: string) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

const dashes = { move: undefined, support: '9 7', convoy: '1 8' } as const;

/** An Order drawn as a pencil stroke: two slightly different passes, and an open arrowhead for a Move. */
export function PencilArrow({
  kind,
  from,
  to,
  color,
  failed,
}: {
  kind: 'move' | 'support' | 'convoy';
  from: { id: string; x: number; y: number };
  to: { id: string; x: number; y: number };
  color: string;
  failed?: boolean | undefined;
}) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / len, dy / len];
  const bow = ((hash(`${from.x},${from.y},${to.x},${to.y}`) % 9) - 4) * Math.min(len, 160) * 0.025;
  // Stop short of the Unit token at both ends so the line does not hide it.
  const a = { x: from.x + ux * 14, y: from.y + uy * 14 };
  const b = { x: to.x - ux * 16, y: to.y - uy * 16 };
  const mid = { x: (a.x + b.x) / 2 - uy * bow, y: (a.y + b.y) / 2 + ux * bow };
  const pass = (wobble: number) =>
    `M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${(mid.x + wobble).toFixed(1)} ${(mid.y - wobble).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  // The tangent at the end of the curve, for the arrowhead.
  const tx = b.x - mid.x;
  const ty = b.y - mid.y;
  const tl = Math.hypot(tx, ty) || 1;
  const [hx, hy] = [tx / tl, ty / tl];
  const wing = (side: number) =>
    `M${b.x.toFixed(1)} ${b.y.toFixed(1)}l${(-hx * 13 - hy * 7 * side).toFixed(1)} ${(-hy * 13 + hx * 7 * side).toFixed(1)}`;
  const stroke = {
    fill: 'none',
    stroke: color,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <g filter="url(#pencil)" opacity={failed ? 0.6 : 0.92}>
      <path
        d={pass(0)}
        {...stroke}
        strokeWidth={4}
        strokeDasharray={dashes[kind]}
        data-mark={kind}
        data-from={from.id}
        data-to={to.id}
        data-failed={failed === undefined ? undefined : String(failed)}
      />
      <path
        d={pass(2.5)}
        {...stroke}
        strokeWidth={1.6}
        opacity={0.55}
        strokeDasharray={dashes[kind]}
      />
      {kind === 'move' && <path d={`${wing(1)}${wing(-1)}`} {...stroke} strokeWidth={4} />}
      {failed && (
        // A crossed-out end shows the Order did not work.
        <path
          d={`M${b.x - 6} ${b.y - 6}l12 12M${b.x + 6} ${b.y - 6}l-12 12`}
          {...stroke}
          stroke="#8f2a22"
          strokeWidth={3}
        />
      )}
    </g>
  );
}

const cardboard = '#c79a63';
const cardboardEdge = '#7d5a32';

/** A round cardboard punch-out token with a flag (Army) or a ship (Fleet) in the Nation's colour. */
export function UnitToken({
  type,
  color,
  dislodged,
}: {
  type: 'army' | 'fleet';
  color: string;
  dislodged?: boolean;
}) {
  return (
    <>
      <circle cx={1.5} cy={2.5} r={15} fill="#000" opacity={0.28} />
      <circle
        r={15}
        fill={cardboard}
        stroke={dislodged ? '#c53030' : cardboardEdge}
        strokeWidth={dislodged ? 3 : 3.5}
        strokeDasharray={dislodged ? '5 3' : undefined}
      />
      <circle r={10.5} fill="none" stroke="#e6c698" strokeWidth={1} opacity={0.8} />
      <g stroke={ink} strokeWidth={1.3} strokeLinejoin="round" strokeLinecap="round">
        {type === 'army' ? (
          <>
            <path d="M-5 9V-9" fill="none" strokeWidth={2} />
            <path d="M-4 -9Q1 -12 8 -8V1Q1 -3 -4 1Z" fill={color} data-unit-icon />
          </>
        ) : (
          <>
            <path d="M0 -10V3" fill="none" strokeWidth={1.8} />
            <path d="M1.5 -9L9 0H1.5Z" fill={color} data-unit-icon />
            <path d="M-1.5 -6L-7 0H-1.5Z" fill={color} />
            <path d="M-10 3H10L6 9H-6Z" fill={color} />
          </>
        )}
      </g>
    </>
  );
}
