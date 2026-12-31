import { expect, it } from 'vitest';
import { lookup } from '../index.js';
it('supplies only a presence bit, never executes a callback at lookup', () => {
  const scope = { registered: false, returned: false };
  lookup({ port() { throw Error('not yet'); } })(scope);
  expect(scope).toEqual({ registered: true, returned: false });
  lookup({})(scope);
  expect(scope.registered).toBe(false);
});
