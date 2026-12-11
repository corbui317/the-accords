// Entry point for the engine bundle the app server imports (see scripts/build-rules.mjs).
import europeData from '../../packages/maps/data/europe.json';
import type { MapData } from '@accords/engine';

export const maps: Record<string, MapData> = { europe: europeData as MapData };
export { adjudicate, checkOrders, pendingNations } from '@accords/engine';
