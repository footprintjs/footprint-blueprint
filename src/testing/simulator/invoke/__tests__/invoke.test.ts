import { expect, it } from 'vitest';
import { invoke } from '../index.js';
import type { Run } from '../../types.js';
it('treats a returned failed outcome as a completed sample and never copies it to scope', async () => {
  const scope = { registered: true, returned: false };
  const run: Run<string> = { port: async () => 'rejected' };
  await invoke(run)(scope);
  expect(run.result?.value).toBe('rejected');
  expect(scope).toEqual({ registered: true, returned: true });
});
