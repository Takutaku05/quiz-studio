import { studyWriteQueue } from './studyWriteQueue';
import type { Write } from './writeQueue';

/**
 * Saving progress always replaces the whole session (and finishing deletes it), so only the
 * newest write per quiz matters: older ones are dropped instead of being retried.
 */
export function enqueueSessionWrite(userId: string, quizId: string, write: Write) {
  return studyWriteQueue.enqueue(`session:${userId}:${quizId}`, write, { overwrites: true });
}
