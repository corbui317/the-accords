import { timedResolver } from '../support';

// The minute timer on, whatever an earlier run left behind.
export default async function setup() {
  await timedResolver();
}
