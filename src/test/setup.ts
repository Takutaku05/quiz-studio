import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  // Worker のテストは Node 環境で動き、localStorage が無い
  globalThis.localStorage?.clear();
});
