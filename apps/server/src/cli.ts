// The `accords` command in the app container, for the Operator:
//   docker compose exec app accords reset-password <username>
//   docker compose exec app accords make-operator <username>
import { AccountError, makeOperator, resetPassword } from './accounts.ts';
import { pool } from './db.ts';

const [command, username] = process.argv.slice(2);
try {
  if (command === 'reset-password' && username) {
    const password = await resetPassword(username);
    console.log(`Temporary password for ${username}: ${password}`);
    console.log('They must choose a new password when they sign in. Two-factor is off.');
  } else if (command === 'make-operator' && username) {
    await makeOperator(username);
    console.log(`${username} is now the Operator.`);
  } else {
    console.error(
      'Usage: accords reset-password <username>\n       accords make-operator <username>',
    );
    process.exitCode = 2;
  }
} catch (e) {
  if (!(e instanceof AccountError)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
