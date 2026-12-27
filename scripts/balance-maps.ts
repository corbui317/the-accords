// Checks that a new Map is as even between Nations as Europe: plays Computer-only Games on each
// with the same seeds and year limit, and prints each Nation's average share of Supply Centers,
// Solo Victories and eliminations. Run on demand (Node 24):
//   node scripts/balance-maps.ts [--games 200] [--years 15] [--seed 1] [--maps europe,orrenmark]
// The first Map is the yardstick. Another passes when its spread between Nations is no wider,
// both as highest minus lowest and as standard deviation.
import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  adjudicate,
  computerOrders,
  initialState,
  pendingNations,
} from '../packages/engine/src/index.ts';
import type { MapData, Order } from '../packages/engine/src/index.ts';
import { europe, orrenmark } from '../packages/maps/src/data.ts';

const maps: Record<string, MapData> = { europe, orrenmark };
// Computers cannot Convoy, so each Map's island Nation is shown but left out of the spread.
const islands = ['england', 'skerrow'];

interface Result {
  owners: string[];
  winner: string | undefined;
  eliminated: string[];
}

function play(map: MapData, seed: number, years: number): Result {
  let state = initialState(map);
  while (!state.finished && state.year < map.firstYear + years) {
    const all: Order[] = [];
    for (const nation of pendingNations(map, state)) {
      const orders = computerOrders(map, state, nation, seed);
      // computerOrders answers [] when the engine refuses its Orders: never let that pass as a Hold.
      if (!orders.length) {
        throw new Error(
          `${map.id} seed ${seed}: no Orders for ${nation}, ${state.season} ${state.year}`,
        );
      }
      all.push(...orders);
    }
    state = adjudicate(map, state, all).nextState;
  }
  return {
    owners: Object.values(state.supplyCenters),
    winner: state.winner,
    eliminated: state.eliminated,
  };
}

/** Highest minus lowest, and the (population) standard deviation. */
function spread(values: number[]): { range: number; sd: number } {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    range: Math.max(...values) - Math.min(...values),
    sd: Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length),
  };
}

function playAll(id: string, first: number, games: number, years: number): Promise<Result[]> {
  const threads = Math.min(availableParallelism(), games);
  const parts = Array.from({ length: threads }, (_, t) => {
    const seeds = Array.from({ length: games }, (_, i) => first + i).filter(
      (_, i) => i % threads === t,
    );
    return new Promise<Result[]>((resolve, reject) => {
      new Worker(new URL(import.meta.url), { workerData: { id, seeds, years } })
        .on('message', resolve)
        .on('error', reject)
        .on('exit', (code) => code && reject(new Error(`worker stopped with code ${code}`)));
    });
  });
  // Only totals are reported, so the order of the Games does not matter.
  return Promise.all(parts).then((all) => all.flat());
}

async function main(): Promise<void> {
  assert.deepEqual(spread([2, 4, 4, 4, 5, 5, 7, 9]), { range: 7, sd: 2 });
  const { values } = parseArgs({
    options: {
      games: { type: 'string', default: '200' },
      years: { type: 'string', default: '15' },
      seed: { type: 'string', default: '1' },
      maps: { type: 'string', default: 'europe,orrenmark' },
    },
  });
  const [games, years, seed] = [values.games, values.years, values.seed].map(Number) as [
    number,
    number,
    number,
  ];
  for (const n of [games, years, seed]) assert(Number.isInteger(n) && n > 0, 'bad number');
  console.log(`${games} Games per Map, seeds ${seed} to ${seed + games - 1}, ${years} years`);
  const pct = (n: number): string => `${(n * 100).toFixed(2)}%`;
  let yardstick: { range: number; sd: number } | undefined;
  for (const id of values.maps.split(',')) {
    const map = maps[id];
    assert(map, `unknown Map ${id}`);
    const results = await playAll(id, seed, games, years);
    assert.equal(results.length, games);
    const centres = map.provinces.filter((p) => p.supplyCenter).length;
    console.log(`\n${map.name}\n${'Nation'.padEnd(16)}avg share  Solo Victories  eliminated`);
    const counted: number[] = [];
    for (const nation of map.nations) {
      const held = results.reduce(
        (sum, r) => sum + r.owners.filter((o) => o === nation.id).length,
        0,
      );
      const share = held / (games * centres);
      const left = islands.includes(nation.id);
      if (!left) counted.push(share);
      console.log(
        `${(nation.name + (left ? ' *' : '')).padEnd(16)}${pct(share).padStart(9)}` +
          `${String(results.filter((r) => r.winner === nation.id).length).padStart(16)}` +
          `${String(results.filter((r) => r.eliminated.includes(nation.id)).length).padStart(12)}`,
      );
    }
    const s = spread(counted);
    console.log(
      `Spread without *: highest minus lowest ${pct(s.range)}, standard deviation ${pct(s.sd)}`,
    );
    if (!yardstick) {
      yardstick = s;
      continue;
    }
    const pass = s.range <= yardstick.range && s.sd <= yardstick.sd;
    console.log(pass ? 'PASS' : 'FAIL');
    if (!pass) process.exitCode = 1;
  }
}

if (isMainThread) {
  await main();
} else {
  const { id, seeds, years } = workerData as { id: string; seeds: number[]; years: number };
  parentPort?.postMessage(seeds.map((seed) => play(maps[id] as MapData, seed, years)));
}
