import { describe, expect, it } from 'vitest';
import { createAnswerId } from './answerId';

describe('createAnswerId', () => {
  it('returns a different version 4 UUID each time', () => {
    const ids = Array.from({ length: 100 }, () => createAnswerId());

    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
