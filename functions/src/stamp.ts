import { Timestamp } from 'firebase-admin/firestore';

/**
 * Now, but later than the version it replaces. A phone whose clock is ahead
 * stamped that one in the future, and then took every change made here for
 * an older one, and overwrote it.
 */
export function stampAfter(was: unknown): Timestamp {
  return Timestamp.fromMillis(Math.max(Date.now(), was instanceof Timestamp ? was.toMillis() + 1 : 0));
}
