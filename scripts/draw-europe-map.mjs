// Draws packages/maps/data/europe.svg: our own stylised board for the Europe Map.
// Each Province gets a seed point laid out roughly like the real geography; the board is cut
// into one polygon per seed (nearest-seed cells, clipped to the canvas), so neighbours touch
// where the Map data says they are adjacent. Run: node scripts/draw-europe-map.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const map = JSON.parse(readFileSync(new URL('packages/maps/data/europe.json', root), 'utf8'));
const W = 1000;
const H = 860;

// Seeds as [longitude, latitude], projected below. Britain is stretched so its six Provinces
// are big enough to read; a few Provinces are nudged for the same reason.
const geo = {
  nao: [-18, 59],
  nwg: [3, 67.5],
  bar: [38, 73],
  mao: [-14, 44],
  iri: [-9.5, 53.5],
  eng: [-3, 49.2],
  nth: [3, 56.3],
  hel: [7.4, 54.6],
  ska: [10.5, 57.6],
  bal: [18.5, 55.6],
  bot: [20, 62.2],
  wes: [2, 38.2],
  gol: [4.5, 41.6],
  tys: [12, 39.2],
  ion: [18, 36.2],
  adr: [15.6, 42.4],
  aeg: [25, 36.6],
  eas: [31.5, 34],
  bla: [34, 43.2],
  cly: [-6.2, 57.6],
  edi: [-2.5, 56.3],
  lvp: [-6.6, 54.2],
  yor: [-2.2, 54],
  wal: [-6.2, 51.7],
  lon: [-2, 51.4],
  nwy: [8.5, 61.5],
  swe: [15.5, 61],
  fin: [26, 64],
  stp: [34.5, 62],
  den: [9, 55.9],
  kie: [9.5, 54],
  hol: [5.4, 52.5],
  bel: [3.9, 50.8],
  pic: [1.8, 49.9],
  bre: [-3.4, 48.4],
  par: [2.2, 48.3],
  gas: [-0.5, 44.8],
  bur: [5.2, 47],
  mar: [4.8, 44],
  spa: [-4.5, 40.4],
  por: [-9.3, 39.6],
  naf: [0, 32.5],
  tun: [9.5, 34],
  pie: [7.4, 45.3],
  tus: [11, 43.6],
  rom: [12.5, 42],
  nap: [15.2, 40.6],
  apu: [16.8, 41.3],
  ven: [12, 45.6],
  tri: [14.2, 46],
  alb: [20, 41],
  gre: [22, 38.9],
  ser: [21, 43.8],
  bul: [25.7, 42.6],
  con: [29.2, 41],
  ank: [33.4, 40],
  smy: [28.3, 38.4],
  arm: [41, 40],
  syr: [37, 36],
  sev: [39, 45.8],
  rum: [25, 45.8],
  bud: [19, 47.2],
  vie: [16, 48.3],
  boh: [14, 49.9],
  tyl: [11.8, 47],
  mun: [10.6, 48.6],
  ruh: [7, 51.3],
  ber: [13.2, 52.7],
  sil: [16.8, 51.3],
  pru: [19.8, 53.6],
  war: [21.5, 52.3],
  gal: [22, 49.6],
  ukr: [30, 50],
  mos: [39, 56],
  lvn: [24.2, 57.2],
};
const lon0 = -21;
const lon1 = 46;
const lat0 = 75;
const lat1 = 30.5;
const geoXY = {};
for (const p of map.provinces) {
  const g = geo[p.id];
  if (!g) throw new Error(`no seed for ${p.id}`);
  geoXY[p.id] = [((g[0] - lon0) / (lon1 - lon0)) * W, ((lat0 - g[1]) / (lat0 - lat1)) * H];
}

// `layout` is [x, y, weight] per Province: where its cell is centred and how far it reaches
// (a heavier seed claims more of the space between neighbours). `--fit` searches for a layout
// that keeps every adjacency in the Map data drawn as a shared border while staying close to
// the geography above, and prints it for pasting here.
const layout = {};
Object.assign(layout, {
  adr: [559, 636, -3450],
  aeg: [690, 717, -3044],
  bal: [596, 370, -3387],
  bar: [882, 40, 9557],
  bla: [821, 620, 1191],
  eas: [768, 800, 3411],
  eng: [270, 473, -3879],
  bot: [630, 296, -4085],
  gol: [382, 652, -3420],
  hel: [431, 387, -1129],
  ion: [587, 748, -7482],
  iri: [179, 419, -11778],
  mao: [98, 648, 2247],
  nao: [45, 309, -7099],
  nth: [357, 379, -1711],
  nwg: [357, 150, -3924],
  ska: [458, 330, -7129],
  tys: [486, 708, -8408],
  wes: [335, 737, -4797],
  boh: [537, 481, 1041],
  bud: [608, 532, -400],
  bur: [367, 553, 4228],
  gal: [642, 494, -304],
  mos: [882, 363, 8515],
  mun: [474, 503, 1684],
  par: [330, 526, 1040],
  ruh: [409, 454, 1693],
  ser: [658, 619, -1010],
  sil: [540, 462, 761],
  tyl: [489, 535, 1239],
  ukr: [759, 481, 66],
  vie: [562, 525, 368],
  war: [649, 418, 875],
  alb: [635, 641, -2320],
  ank: [799, 669, 52],
  apu: [529, 660, -4107],
  arm: [924, 679, -6534],
  bel: [372, 460, 229],
  ber: [518, 432, -459],
  bre: [274, 512, -4361],
  bul: [717, 613, 2165],
  con: [754, 647, 1613],
  cly: [230, 340, -12000],
  den: [452, 370, -2320],
  edi: [273, 358, -8639],
  fin: [711, 255, -4645],
  gas: [303, 583, -3196],
  gre: [662, 693, -3510],
  hol: [399, 431, 757],
  kie: [461, 400, -624],
  lvp: [215, 385, -9237],
  lvn: [669, 345, -3727],
  lon: [254, 442, -5472],
  mar: [371, 571, 4305],
  naf: [331, 822, -12000],
  nap: [527, 690, -6097],
  nwy: [458, 230, -10700],
  pic: [324, 505, 357],
  pie: [419, 589, 1277],
  por: [175, 653, -7357],
  pru: [631, 411, -182],
  rom: [485, 639, -3047],
  rum: [710, 567, 2997],
  sev: [891, 563, 5073],
  smy: [765, 727, 2241],
  spa: [263, 675, -8032],
  stp: [798, 229, 11907],
  swe: [556, 277, -10523],
  syr: [862, 759, -11471],
  tri: [530, 565, 510],
  tun: [450, 793, -10824],
  tus: [437, 619, -1269],
  ven: [500, 584, -258],
  yor: [248, 403, -6786],
  wal: [222, 422, -7936],
});
for (const p of map.provinces) layout[p.id] ??= [...geoXY[p.id], 0];

// Cut the canvas into the (weighted) nearest-seed cell of each Province.
function cell(id, lay = layout) {
  const [sx, sy, sw] = lay[id];
  let poly = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  for (const [other, [ox, oy, ow]] of Object.entries(lay)) {
    if (other === id) continue;
    // keep points closer to (sx,sy) than (ox,oy): a·p <= b
    const a = [ox - sx, oy - sy];
    const b = (ox * ox + oy * oy - sx * sx - sy * sy + sw - ow) / 2;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const dp = a[0] * p[0] + a[1] * p[1] - b;
      const dq = a[0] * q[0] + a[1] * q[1] - b;
      if (dp <= 0) out.push(p);
      if (dp <= 0 !== dq <= 0) {
        const t = dp / (dp - dq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    poly = out;
  }
  return poly;
}

// Which Province pairs share a border (an edge of one lies on the bisector, longer than 4px).
function touchingPairs(lay = layout) {
  const cells = Object.fromEntries(map.provinces.map((p) => [p.id, cell(p.id, lay)]));
  const found = new Set();
  const ids = Object.keys(cells);
  for (const a of ids) {
    for (const b of ids) {
      if (a >= b) continue;
      const [sx, sy, sw] = lay[a];
      const [ox, oy, ow] = lay[b];
      const n = Math.hypot(ox - sx, oy - sy);
      const dist = (p) =>
        ((ox - sx) * p[0] +
          (oy - sy) * p[1] -
          (ox * ox + oy * oy - sx * sx - sy * sy + sw - ow) / 2) /
        n;
      const poly = cells[a];
      const hit = poly.some((p, i) => {
        const q = poly[(i + 1) % poly.length];
        return (
          Math.abs(dist(p)) < 0.01 &&
          Math.abs(dist(q)) < 0.01 &&
          Math.hypot(p[0] - q[0], p[1] - q[1]) > 4
        );
      });
      if (hit) found.add(`${a}-${b}`);
    }
  }
  return found;
}

const pairKey = (a, b) => [a, b].sort().join('-');
const wanted = new Set();
for (const [a, list] of Object.entries(map.armyAdjacency))
  for (const b of list) wanted.add(pairKey(a, b));
for (const [a, list] of Object.entries(map.fleetAdjacency)) {
  for (const b of list)
    if (a.split('/')[0] !== b.split('/')[0]) wanted.add(pairKey(a.split('/')[0], b.split('/')[0]));
}
// Least area, in square units, a Province should have.
const MIN_AREA = 3200;
function cost(lay) {
  const touching = touchingPairs(lay);
  let missing = 0;
  let extra = 0;
  for (const k of wanted) if (!touching.has(k)) missing++;
  for (const k of touching) if (!wanted.has(k)) extra++;
  let pull = 0;
  for (const id of Object.keys(lay)) {
    pull +=
      ((lay[id][0] - geoXY[id][0]) ** 2 + (lay[id][1] - geoXY[id][1]) ** 2) /
      Number(process.env.FIT_PULL ?? 400);
  }
  // Every Province needs room for its label and a Unit.
  let cramped = 0;
  for (const p of map.provinces) {
    const poly = cell(p.id, lay);
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      area += x0 * y1 - x1 * y0;
    }
    cramped += Math.max(0, MIN_AREA - Math.abs(area) / 2) / 40;
  }
  return { total: missing * 80 + extra * 40 + pull + cramped, missing, extra };
}

if (process.argv.includes('--fit')) {
  let seed = 7;
  const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  let cur = structuredClone(layout);
  for (const v of Object.values(cur)) for (let k = 0; k < 3; k++) v[k] = Math.round(v[k] ?? 0);
  let curCost = cost(cur);
  let best = cur;
  let bestCost = curCost;
  const ids = process.env.FIT_IDS ? process.env.FIT_IDS.split(',') : Object.keys(cur);
  const steps = Number(process.env.FIT_STEPS ?? 6000);
  for (let i = 0; i < steps; i++) {
    const trial = structuredClone(cur);
    const id = ids[Math.floor(rand() * ids.length)];
    const step = 30 * rand() ** 2 + 2;
    trial[id][0] = Math.round(
      Math.min(W - 5, Math.max(5, trial[id][0] + (rand() - 0.5) * 2 * step)),
    );
    trial[id][1] = Math.round(
      Math.min(H - 5, Math.max(5, trial[id][1] + (rand() - 0.5) * 2 * step)),
    );
    if (rand() < 0.4) {
      trial[id][2] = Math.round(
        Math.max(-12000, Math.min(12000, trial[id][2] + (rand() - 0.5) * 2 * step * 150)),
      );
    }
    const c = cost(trial);
    const temp = Number(process.env.FIT_TEMP ?? 0) * (1 - i / steps);
    if (
      c.total < curCost.total ||
      (temp > 0 && rand() < Math.exp((curCost.total - c.total) / temp))
    ) {
      cur = trial;
      curCost = c;
      if (c.total < bestCost.total) {
        best = trial;
        bestCost = c;
      }
    }
  }
  console.error(`missing ${bestCost.missing}, extra ${bestCost.extra}, pull ${bestCost.total}`);
  const rows = Object.entries(best).map(
    ([id, [x, y, w]]) => `  ${id}: [${Math.round(x)}, ${Math.round(y)}, ${Math.round(w)}],`,
  );
  console.log(`Object.assign(layout, {\n${rows.join('\n')}\n});`);
  process.exit(0);
}

function centroid(poly) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  return [cx / (3 * a), cy / (3 * a)];
}

function withinCell(poly, cx, cy, dx, dy) {
  for (let t = 1; t > 0; t -= 0.1) {
    const [x, y] = [cx + dx * t, cy + dy * t];
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    if (hit) return [x, y];
  }
  return [cx, cy];
}

const r = (n) => Math.round(n * 10) / 10;
// Unit anchors for each coast of a two-coast Province, as an offset from the Unit anchor.
const coastOffset = {
  'spa/nc': [-2, -26],
  'spa/sc': [8, 26],
  'stp/nc': [-4, -28],
  'stp/sc': [-18, 26],
  'bul/ec': [24, -4],
  'bul/sc': [-8, 24],
};

const shapes = [];
const labels = [];
const units = [];
for (const p of map.provinces) {
  const poly = cell(p.id);
  shapes.push(
    `<path id="${p.id}" class="${p.kind}" d="M${poly.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z"/>`,
  );
  const [cx, cy] = centroid(poly);
  // The label sits below the middle and the Unit above it, pulled back in for a small cell.
  const [lx, ly] = withinCell(poly, cx, cy, 0, 20);
  const [ux, uy] = withinCell(poly, cx, cy, 0, -10);
  labels.push(`<circle id="label-${p.id}" cx="${r(lx)}" cy="${r(ly)}" r="1"/>`);
  units.push(`<circle id="unit-${p.id}" cx="${r(ux)}" cy="${r(uy)}" r="1"/>`);
  for (const coast of p.coasts ?? []) {
    const [dx, dy] = coastOffset[`${p.id}/${coast}`];
    units.push(`<circle id="unit-${p.id}-${coast}" cx="${r(ux + dx)}" cy="${r(uy + dy)}" r="1"/>`);
  }
}

if (process.argv.includes('--check')) {
  const c = cost(layout);
  const touching = touchingPairs();
  console.log(`missing ${c.missing}: ${[...wanted].filter((k) => !touching.has(k)).join(' ')}`);
  console.log(`extra ${c.extra}: ${[...touching].filter((k) => !wanted.has(k)).join(' ')}`);
  process.exit(0);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<title>Europe, drawn for The Accords</title>
<style>#provinces path{stroke:#5b6b78;stroke-width:1.5;stroke-linejoin:round}.sea{fill:#b9d3e4}.land{fill:#e6dbbd}.coastal{fill:#ddd0a8}#label-anchors,#unit-anchors{display:none}</style>
<g id="provinces">
${shapes.join('\n')}
</g>
<g id="label-anchors">
${labels.join('\n')}
</g>
<g id="unit-anchors">
${units.join('\n')}
</g>
</svg>
`;
writeFileSync(new URL('packages/maps/data/europe.svg', root), svg);
console.log(`wrote europe.svg: ${map.provinces.length} Provinces`);
