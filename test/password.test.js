// On its own because it is slow on purpose. Node runs the test files side by side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwordKey } from '../public/password.js';

test('password keys ignore username capitals but not password changes', async () => {
  const key = await passwordKey('Ada', 'password1');
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(await passwordKey(' ada', 'password1'), key);
  assert.notEqual(await passwordKey('ada', 'password2'), key);
});
