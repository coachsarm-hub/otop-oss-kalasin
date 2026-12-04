const test = require('node:test');
const assert = require('node:assert/strict');
const { hashToken } = require('../src/routes/service-chat');

test('service chat session tokens are stored as deterministic SHA-256 hashes', () => {
  const first = hashToken('opaque-session-token');
  assert.equal(first, hashToken('opaque-session-token'));
  assert.notEqual(first, 'opaque-session-token');
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.notEqual(first, hashToken('different-session-token'));
});
