// Resolves what is ready now and prints the outcomes as JSON: one Phase when given its id,
// otherwise every open Phase. Used by the tests (`docker compose exec app node
// apps/server/src/resolve-now.ts [phase id]`).
import { pool } from './db.ts';
import { resolvePhase, resolvePhases } from './resolve.ts';

const phaseId = process.argv[2];
const outcomes = phaseId ? [await resolvePhase(phaseId)] : await resolvePhases();
console.log(JSON.stringify(outcomes));
await pool.end();
