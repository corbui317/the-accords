// Entry point for the engine bundle the Edge Functions import (see scripts/build-functions.mjs).
import europeData from '../../packages/maps/data/europe.json';
import type { MapData } from '@accords/engine';

export const maps: Record<string, MapData> = { europe: europeData as MapData };
export { checkOrders } from '../../apps/web/src/orders';
export { adjudicate, pendingNations } from '@accords/engine';
