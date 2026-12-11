// Sends the notifications that are due now and prints how many went, as JSON. Used by the tests
// (`docker compose exec app node apps/server/src/notify-now.ts`).
import { pool } from './db.ts';
import { sendNotifications } from './notify.ts';

console.log(JSON.stringify(await sendNotifications()));
await pool.end();
