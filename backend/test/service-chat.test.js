const test = require('node:test');
const assert = require('node:assert/strict');
const { hashToken, normalizeRegisteredName } = require('../src/routes/service-chat');

test('service chat session tokens are stored as deterministic SHA-256 hashes', () => {
  const first = hashToken('opaque-session-token');
  assert.equal(first, hashToken('opaque-session-token'));
  assert.notEqual(first, 'opaque-session-token');
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.notEqual(first, hashToken('different-session-token'));
});

test('registered entrepreneur name matching ignores repeated whitespace and letter case', () => {
  assert.equal(normalizeRegisteredName('  กลุ่ม  ผ้าแพรวา '), normalizeRegisteredName('กลุ่ม ผ้าแพรวา'));
  assert.equal(normalizeRegisteredName('OTOP Group'), normalizeRegisteredName('otop group'));
  assert.notEqual(normalizeRegisteredName('ชื่อหนึ่ง'), normalizeRegisteredName('ชื่อสอง'));
});
