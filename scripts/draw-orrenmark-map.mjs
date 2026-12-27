// Draws Orrenmark, an original world (ADR 0004), and writes both packages/maps/data/orrenmark.svg
// and orrenmark.json. The coastlines, the mountain range and one seed point per Province are
// placed by hand below; a grid is cut into the nearest-seed cell of each, bent by fixed noise,
// and every border is traced once. Adjacencies come from those same borders, so the drawing and
// the data cannot disagree. Run: node scripts/draw-orrenmark-map.mjs
import { writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const W = 800;
const H = 1000;
const CELL = 2;
const NX = W / CELL;
const NY = H / CELL;

const pts = (text) => text.split(' ').map((p) => p.split(',').map(Number));
// The mainland, then the eastern islands.
const lands = [
  pts(
    '105,195 190,140 262,162 335,92 420,122 492,78 575,122 612,195 572,250 612,302 540,312 ' +
      '470,345 425,392 385,455 420,510 482,522 512,572 590,588 642,630 622,692 690,735 632,778 ' +
      '668,852 590,872 545,820 512,918 455,885 425,948 345,945 338,868 312,930 268,938 250,862 232,930 172,928 ' +
      '148,848 88,805 62,722 135,668 50,625 48,540 170,522 165,498 52,470 42,388 75,358 180,385 180,363 68,335 78,232',
  ),
  pts('642,338 690,305 752,318 775,365 748,412 778,462 738,505 668,492 655,455 700,418 648,392'),
  pts('652,532 705,520 758,548 748,600 705,622 668,598 638,565'),
  pts('652,192 702,170 752,200 742,252 698,278 665,250 640,222'),
];
const range = pts(
  '272,292 302,300 318,350 308,405 330,462 318,522 292,532 280,470 262,420 278,362',
);

// Province seeds: [id, name, x, y, "nation:unit" for a home Supply Center or "sc" for a neutral].
const seas = [
  ['hoa', 'Hoar Sea', 75, 165],
  ['auk', 'Auk Sea', 300, 55],
  ['ful', 'Fulmar Sea', 565, 45],
  ['ter', 'Tern Sea', 740, 90],
  ['kit', 'Kittiwake Sound', 645, 290],
  ['cor', 'Cormorant Sea', 50, 344],
  ['gan', 'Gannet Sea', 30, 540],
  ['ves', 'Vesper Ocean', 38, 880],
  ['amb', 'Amber Gulf', 230, 975],
  ['lan', 'Lantern Sea', 542, 941],
  ['saf', 'Saffron Sea', 720, 820],
  ['mor', 'Morning Ocean', 755, 670],
  ['daw', 'Dawn Sea', 790, 420],
  ['gul', 'Gull Strait', 640, 438],
  ['sti', 'Stillwater', 450, 455],
  ['wen', 'Broad Wend', 538, 418],
  ['she', 'Shearwater Bay', 590, 530],
  ['pet', 'Petrel Sea', 390, 988],
];
const provinces = [
  // The north.
  ['ise', 'Isenvik', 165, 215, 'norrholt:fleet'],
  ['kal', 'Kaldvik', 350, 140, 'norrholt:fleet'],
  ['bru', 'Brunhald', 300, 235, 'sc'],
  ['ulv', 'Ulvstead', 232, 183, 'norrholt:army'],
  ['dra', 'Drangfell', 465, 140],
  ['myr', 'Myrkdal', 405, 235],
  ['esk', 'Eskmere', 558, 165, 'sc'],
  ['sna', 'Snaithe', 180, 295],
  ['roo', 'Rooksby', 496, 265],
  ['cai', 'Cairnwick', 555, 271],
  ['var', 'Varnwick', 136, 267],
  // The western mountains and coast.
  ['skl', 'Skelby', 140, 314, 'sc'],
  ['fel', 'Fellgate', 261, 354, 'sc'],
  ['tre', 'Tregarrow', 90, 390, 'caldwen:fleet'],
  ['cad', 'Cadmoor', 182, 407, 'caldwen:fleet'],
  ['pva', 'Penvarra', 95, 555, 'caldwen:army'],
  ['mis', 'Mistcombe', 165, 485, 'sc'],
  ['cra', 'Cragmere', 264, 485],
  ['dun', 'Dunmorra', 195, 579],
  ['haw', 'Hawkholt', 275, 580, 'sc'],
  // The head of the bay.
  ['eld', 'Elderstow', 345, 328, 'harrowmoor:army'],
  ['kin', 'Kingsfold', 378, 425, 'harrowmoor:army'],
  ['mar', 'Marrowby', 385, 522, 'harrowmoor:fleet'],
  ['lon', 'Longbarrow', 425, 324, 'sc'],
  ['ash', 'Ashlade', 350, 615],
  ['cre', 'Cressmoor', 455, 293],
  ['cro', 'Crowmarket', 442, 559, 'sc'],
  ['wcr', 'Wendcross', 414, 572],
  // South-western farmland.
  ['whe', 'Wheatcombe', 124, 724, 'aldermoor:fleet'],
  ['oxe', 'Oxenholt', 195, 655, 'aldermoor:army'],
  ['byr', 'Byrewell', 210, 745, 'aldermoor:army'],
  ['que', 'Quernby', 119, 641, 'sc'],
  ['wit', 'Withyfen', 146, 786],
  ['haz', 'Hazelmere', 290, 670],
  ['app', 'Applegarth', 296, 766],
  ['fai', 'Fairstead', 377, 708],
  ['shf', 'Sheafield', 243, 741],
  // The far south.
  ['val', 'Valcaro', 195, 903, 'solvane:fleet'],
  ['ori', 'Orisse', 322, 817, 'solvane:army'],
  ['csp', 'Caspellan', 385, 915, 'solvane:fleet'],
  ['pom', 'Pomaret', 193, 813, 'sc'],
  ['mrm', 'Marram', 295, 898],
  ['tes', 'Tessaro', 390, 825, 'sc'],
  ['mir', 'Miravel', 386, 765, 'sc'],
  ['sor', 'Sorvento', 470, 868],
  // South-eastern ports.
  ['qui', 'Quillport', 535, 800, 'merrovar:fleet'],
  ['sal', 'Saltry', 617, 736, 'merrovar:fleet'],
  ['lsk', 'Lisk', 545, 710, 'merrovar:army'],
  ['bri', 'Brindle', 457, 671],
  ['tol', 'Tollmarch', 585, 635, 'sc'],
  ['cvn', 'Corvina', 610, 830],
  ['fer', 'Ferrow', 437, 750],
  ['ost', 'Ostrey', 484, 723],
  // Skerrow's islands.
  ['ste', 'Stennick', 715, 350, 'skerrow:fleet'],
  ['kel', 'Kelsay', 718, 462, 'skerrow:army'],
  ['quo', 'Quoyne', 700, 570, 'skerrow:fleet'],
  ['far', 'Farrin', 697, 222, 'sc'],
];
const nations = [
  ['norrholt', 'Norrholt', '#7fb3dc'],
  ['caldwen', 'Caldwen', '#3f9a6d'],
  ['skerrow', 'Skerrow', '#2a4d8f'],
  ['harrowmoor', 'Harrowmoor', '#4b4b4b'],
  ['aldermoor', 'Aldermoor', '#e0a526'],
  ['solvane', 'Solvane', '#b8432f'],
  ['merrovar', 'Merrovar', '#a8567a'],
];

const seeds = [...seas, ...provinces];
const SEA_COUNT = seas.length;
const OUT = -1;
const PEAKS = -2;
const isSea = (k) => k >= 0 && k < SEA_COUNT;

function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// Fixed value noise: the same wobble on every run.
function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, scale, s) {
  const [gx, gy] = [x / scale, y / scale];
  const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
  const [fx, fy] = [gx - ix, gy - iy];
  const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  const mix = (a, b, t) => a + (b - a) * t;
  return (
    mix(
      mix(hash(ix, iy, s), hash(ix + 1, iy, s), u),
      mix(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), u),
      v,
    ) *
      2 -
    1
  );
}
const warp = (x, y) =>
  [1, 2].map(
    (s) =>
      (s === 1 ? x : y) +
      18 * noise(x, y, 60, s) +
      9 * noise(x, y, 24, s + 2) +
      3 * noise(x, y, 9, s + 4),
  );

const massOf = seeds.map(([, , x, y]) => lands.findIndex((l) => inside(l, x, y)));
seeds.forEach(([id], k) => {
  if (isSea(k) !== massOf[k] < 0) throw new Error(`seed ${id} is on the wrong side of the coast`);
});

const grid = new Int16Array(NX * NY);
for (let j = 0; j < NY; j++) {
  for (let i = 0; i < NX; i++) {
    const [x, y] = warp((i + 0.5) * CELL, (j + 0.5) * CELL);
    const mass = lands.findIndex((l) => inside(l, x, y));
    if (mass === 0 && inside(range, x, y)) {
      grid[j * NX + i] = PEAKS;
      continue;
    }
    let best = 0;
    let bestD = Infinity;
    seeds.forEach(([, , sx, sy], k) => {
      if (massOf[k] !== mass) return;
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bestD) [best, bestD] = [k, d];
    });
    grid[j * NX + i] = best;
  }
}

const at = (i, j) => (i < 0 || j < 0 || i >= NX || j >= NY ? OUT : grid[j * NX + i]);
const around = (c) => {
  const i = c % NX;
  const j = (c - i) / NX;
  return [i > 0 && c - 1, i < NX - 1 && c + 1, j > 0 && c - NX, j < NY - 1 && c + NX].filter(
    (n) => n !== false,
  );
};

// Every Province is one piece: stray scraps go to a neighbour, land to land where it can.
function dropScraps() {
  const seen = new Uint8Array(grid.length);
  const pieces = new Map();
  for (let c = 0; c < grid.length; c++) {
    if (seen[c] || grid[c] === PEAKS) continue;
    const piece = [c];
    seen[c] = 1;
    for (let n = 0; n < piece.length; n++) {
      for (const m of around(piece[n])) {
        if (!seen[m] && grid[m] === grid[c]) {
          seen[m] = 1;
          piece.push(m);
        }
      }
    }
    if (!pieces.has(grid[c])) pieces.set(grid[c], []);
    pieces.get(grid[c]).push(piece);
  }
  let changed = false;
  for (const [k, list] of pieces) {
    list.sort((a, b) => b.length - a.length);
    for (const piece of list.slice(1)) {
      const next = piece
        .flatMap(around)
        .map((m) => grid[m])
        .filter((v) => v !== k && v !== PEAKS);
      const to = next.find((v) => isSea(v) === isSea(k)) ?? next[0] ?? PEAKS;
      for (const c of piece) grid[c] = to;
      changed = true;
    }
  }
  return changed;
}

// No four-way corners and no Province pinched to a point.
function dropCorners() {
  let changed = false;
  for (let j = 0; j < NY - 1; j++) {
    for (let i = 0; i < NX - 1; i++) {
      const c = j * NX + i;
      const [a, b, d, e] = [grid[c], grid[c + 1], grid[c + NX], grid[c + NX + 1]];
      if (a === e && a !== b && a !== d) grid[c + 1] = a;
      else if (b === d && b !== a && b !== e) grid[c] = b;
      else if (new Set([a, b, d, e]).size === 4) grid[c + NX + 1] = b;
      else continue;
      changed = true;
    }
  }
  return changed;
}

for (let round = 0; dropScraps() | dropCorners(); round++) {
  if (round > 50) throw new Error('the grid does not settle');
}

// Unit-length border edges between grid vertices, each remembering the two cells it parts.
const vid = (i, j) => j * (NX + 1) + i;
const edges = [];
const links = new Map();
function addEdge(a, b, p, q) {
  if (p === q) return;
  const e = { a, b, p, q, used: false };
  edges.push(e);
  for (const v of [a, b]) {
    if (!links.has(v)) links.set(v, []);
    links.get(v).push(e);
  }
}
for (let j = 0; j <= NY; j++) {
  for (let i = 0; i <= NX; i++) {
    if (i < NX) addEdge(vid(i, j), vid(i + 1, j), at(i, j - 1), at(i, j));
    if (j < NY) addEdge(vid(i, j), vid(i, j + 1), at(i - 1, j), at(i, j));
  }
}
const xy = (v) => [(v % (NX + 1)) * CELL, Math.floor(v / (NX + 1)) * CELL];
const isNode = (v) => links.get(v).length !== 2;

function simplify(line, eps) {
  if (line.length < 3) return line;
  const [ax, ay] = line[0];
  const [bx, by] = line.at(-1);
  const len = Math.hypot(bx - ax, by - ay);
  let far = 0;
  let farD = -1;
  for (let i = 1; i < line.length - 1; i++) {
    const [x, y] = line[i];
    const d = len
      ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len
      : Math.hypot(x - ax, y - ay);
    if (d > farD) [far, farD] = [i, d];
  }
  if (farD <= eps && len) return [line[0], line.at(-1)];
  return [...simplify(line.slice(0, far + 1), eps).slice(0, -1), ...simplify(line.slice(far), eps)];
}
function smooth(line) {
  const out = [line[0]];
  for (let i = 0; i < line.length - 1; i++) {
    const [[ax, ay], [bx, by]] = [line[i], line[i + 1]];
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
    out.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(line.at(-1));
  return out;
}

// Join the edges into chains from junction to junction.
const chains = [];
function walk(start, first) {
  const line = [start];
  let v = start;
  let e = first;
  for (;;) {
    e.used = true;
    v = e.a === v ? e.b : e.a;
    line.push(v);
    if (isNode(v) || v === start) break;
    e = links.get(v).find((o) => !o.used);
  }
  const edge = [first.p, first.q];
  let path = line.map(xy);
  const length = (path.length - 1) * CELL;
  path = simplify(path, 2);
  // The canvas edge stays straight.
  if (!edge.includes(OUT)) path = smooth(path);
  chains.push({ sides: edge, path, ends: [start, v], length });
}
for (const [v, list] of links) if (isNode(v)) for (const e of list) if (!e.used) walk(v, e);
for (const e of edges) if (!e.used) walk(e.a, e);

// The closed outlines of one region.
function loops(k) {
  const left = chains.filter((c) => c.sides.includes(k));
  const out = [];
  while (left.length) {
    const first = left.shift();
    const loop = { path: [...first.path], chains: [first] };
    let end = first.ends[1];
    while (end !== first.ends[0]) {
      const n = left.findIndex((c) => c.ends.includes(end));
      if (n < 0) throw new Error(`open outline for ${k}`);
      const [c] = left.splice(n, 1);
      const forward = c.ends[0] === end;
      loop.path.push(...(forward ? c.path : [...c.path].reverse()).slice(1));
      loop.chains.push(c);
      end = c.ends[forward ? 1 : 0];
    }
    loop.path.pop();
    out.push(loop);
  }
  return out;
}
const r = (n) => Math.round(n * 10) / 10;
const d = (path) => `M${path.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z`;
const outlines = seeds.map(([id], k) => {
  const found = loops(k);
  if (found.length !== 1) throw new Error(`${id} has ${found.length} outlines`);
  return found[0];
});

// Adjacency, from the borders.
const problems = [];
const seaAt = (v) => links.get(v).some((e) => isSea(e.p) || isSea(e.q));
const borders = new Map();
for (const c of chains) {
  const [a, b] = [...c.sides].sort((x, y) => x - y);
  if (a < 0) continue;
  const key = `${a}-${b}`;
  const border = borders.get(key) ?? { a, b, length: 0, reachesSea: false };
  border.length += c.length;
  border.reachesSea ||= c.ends.some(seaAt);
  borders.set(key, border);
}
const coastal = seeds.map((_, k) =>
  [...borders.values()].some(
    (b) => !isSea(k) && ((b.a === k && isSea(b.b)) || (b.b === k && isSea(b.a))),
  ),
);
const army = {};
const fleet = {};
const link = (table, a, b) => {
  (table[seeds[a][0]] ??= []).push(seeds[b][0]);
  (table[seeds[b][0]] ??= []).push(seeds[a][0]);
};
for (const { a, b, length, reachesSea } of borders.values()) {
  if (length < 26) problems.push(`border ${seeds[a][0]}-${seeds[b][0]} is only ${length} long`);
  if (!isSea(a) && !isSea(b)) link(army, a, b);
  if (isSea(a) || isSea(b)) {
    if ((isSea(a) || coastal[a]) && (isSea(b) || coastal[b])) link(fleet, a, b);
  } else if (coastal[a] && coastal[b] && reachesSea) link(fleet, a, b);
}
for (const table of [army, fleet]) for (const list of Object.values(table)) list.sort();
outlines.forEach((loop, k) => {
  if (!coastal[k]) return;
  const wet = loop.chains.map((c) => c.sides.some(isSea));
  const runs = wet.filter((w, i) => w && !wet[(i + wet.length - 1) % wet.length]).length;
  if (runs > 1) problems.push(`${seeds[k][0]} has ${runs} separate coasts`);
});

// Big enough to tap on a phone.
seeds.forEach(([id], k) => {
  const area = grid.reduce((n, v) => n + (v === k), 0) * CELL * CELL;
  if (area < 3800) problems.push(`${id} has only ${area} area`);
});

// Label and Unit anchors: the roomiest spot, the Unit above the label.
const clearance = (k) => {
  const dist = new Float32Array(grid.length);
  for (let c = 0; c < grid.length; c++) {
    const i = c % NX;
    const j = (c - i) / NX;
    const open = i > 0 && j > 0 && i < NX - 1 && j < NY - 1 && grid[c] === k;
    dist[c] = open && around(c).every((n) => grid[n] === k) ? 1e9 : 0;
  }
  const relax = (c, n, w) => {
    if (dist[n] + w < dist[c]) dist[c] = dist[n] + w;
  };
  for (const dir of [1, -1]) {
    for (let t = 0; t < grid.length; t++) {
      const c = dir === 1 ? t : grid.length - 1 - t;
      if (!dist[c]) continue;
      relax(c, c - dir, CELL);
      relax(c, c - dir * NX, CELL);
      relax(c, c - dir * (NX + 1), CELL * 1.41);
      relax(c, c - dir * (NX - 1), CELL * 1.41);
    }
  }
  return (x, y) => {
    const [i, j] = [Math.floor(x / CELL), Math.floor(y / CELL)];
    return i < 0 || j < 0 || i >= NX || j >= NY ? 0 : dist[j * NX + i];
  };
};
// The board lays its compass rose and title plate over the north-west sea.
const covered = (x, y) => (x < 150 && y < 180) || (x > 140 && x < 410 && y < 90);
const anchors = seeds.map(([id, , , , owner], k) => {
  const room = clearance(k);
  let [cx, cy, n] = [0, 0, 0];
  for (let c = 0; c < grid.length; c++) {
    if (grid[c] !== k) continue;
    cx += ((c % NX) + 0.5) * CELL;
    cy += (Math.floor(c / NX) + 0.5) * CELL;
    n++;
  }
  [cx, cy] = [cx / n, cy / n];
  const star = owner ? 9 : 0;
  let best;
  let bestScore = -Infinity;
  for (let y = 16; y < H - 16; y += 2) {
    for (let x = 30; x < W - 24; x += 2) {
      if (covered(x, y) || covered(x, y - 20)) continue;
      const unit = room(x, y - 13);
      const label = [-17 - star * 2, 0, 17].map((dx) => room(x + star + dx, y + 13));
      if (!unit || label.includes(0)) continue;
      const score =
        Math.min(unit, 22) +
        Math.min(...label.map((v) => Math.min(v, 12))) * 1.5 -
        Math.hypot(x - cx, y - cy) * 0.12;
      if (score > bestScore) [best, bestScore] = [[x, y], score];
    }
  }
  if (!best) throw new Error(`no room for the anchors of ${id}`);
  return { label: [best[0] + star, best[1] + 13], unit: [best[0], best[1] - 13] };
});

// The mountain range: its ground, and rows of little peaks on it.
const ground = loops(PEAKS)
  .map((l) => d(l.path))
  .join('');
const high = clearance(PEAKS);
let peaks = '';
for (let row = 0, y = 12; y < H; row++, y += 14) {
  for (let x = (row % 2) * 10; x < W; x += 20) {
    const px = Math.round(x + 4 * noise(x, y, 7, 9));
    const py = Math.round(y + 3 * noise(x, y, 7, 10));
    if (high(px, py) < 5) continue;
    const s = 10 + Math.round(3 * noise(x, y, 7, 11));
    peaks += `M${px - s} ${py + 6}L${px} ${py - s}L${px + s} ${py + 6}M${px} ${py - s}L${px + 2} ${py - 2}L${px - 1} ${py + 3}`;
  }
}

const data = {
  id: 'orrenmark',
  art: 'orrenmark.svg',
  name: 'Orrenmark',
  firstYear: 1,
  nations: nations.map(([id, name, color]) => ({ id, name, color })),
  provinces: seeds.map(([id, name, , , owner], k) => ({
    id,
    name,
    kind: isSea(k) ? 'sea' : coastal[k] ? 'coastal' : 'land',
    ...(owner && { supplyCenter: true }),
    ...(owner?.includes(':') && { home: owner.split(':')[0] }),
  })),
  armyAdjacency: army,
  fleetAdjacency: fleet,
  startingUnits: seeds.flatMap(([province, , , , owner]) => {
    if (!owner?.includes(':')) return [];
    const [nation, type] = owner.split(':');
    return [{ nation, type, province }];
  }),
};

const circles = (prefix, key) =>
  seeds
    .map(
      ([id], k) =>
        `<circle id="${prefix}-${id}" cx="${anchors[k][key][0]}" cy="${anchors[k][key][1]}" r="1"/>`,
    )
    .join('\n');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<title>Orrenmark, drawn for The Accords</title>
<style>#provinces path{stroke:#5b6b78;stroke-width:1.5;stroke-linejoin:round}.sea{fill:#b9d3e4}.land{fill:#e6dbbd}.coastal{fill:#ddd0a8}.ground{fill:#cdbd95}.peaks{fill:#f3ecd8;stroke:#2a2118;stroke-width:1.3}#label-anchors,#unit-anchors{display:none}</style>
<g id="provinces">
${data.provinces.map((p, k) => `<path id="${p.id}" class="${p.kind}" d="${d(outlines[k].path)}"/>`).join('\n')}
</g>
<g id="scenery">
<path class="ground" d="${ground}"/>
<path class="peaks" d="${peaks}"/>
</g>
<g id="label-anchors">
${circles('label', 'label')}
</g>
<g id="unit-anchors">
${circles('unit', 'unit')}
</g>
</svg>
`;
writeFileSync(new URL('packages/maps/data/orrenmark.svg', root), svg);
writeFileSync(
  new URL('packages/maps/data/orrenmark.json', root),
  `${JSON.stringify(data, null, 2)}\n`,
);

const count = (test) => data.provinces.filter(test).length;
console.log(
  `${data.provinces.length} Provinces (${count((p) => p.kind === 'sea')} sea, ${count((p) => p.kind === 'coastal')} coastal, ${count((p) => p.kind === 'land')} inland), ${count((p) => p.supplyCenter)} Supply Centers`,
);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
