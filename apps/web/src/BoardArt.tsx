import type { ReactNode } from 'react';

// The printed-board dressing around the Map drawing: frame, compass rose, title plate, and the
// patterns for sea and paper. All of it is drawn here in code, original to The Accords (ADR 0004).

export const ink = '#2a2118';
export const paperLand = '#f3ecd8';
export const paperCoast = '#ece2c6';
export const seaColor = '#a9bfcc';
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
      <marker
        id="arrow"
        viewBox="0 0 10 10"
        refX="9"
        refY="5"
        markerWidth="4"
        markerHeight="4"
        orient="auto-start-reverse"
        markerUnits="strokeWidth"
      >
        <path d="M0 0L10 5L0 10Z" fill="context-stroke" />
      </marker>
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
