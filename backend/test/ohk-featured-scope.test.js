const test = require('node:test');
const assert = require('node:assert/strict');
const { featuredOrganizationScope, isSafeImageUrl } = require('../src/routes/ohk');

test('featured products are scoped to the logged-in officer district', () => {
  assert.deepEqual(featuredOrganizationScope({ role: 'AMPHOE_OFFICER', amphoeCode: '4616' }), {
    active: true,
    amphoeCode: '4616',
  });
});

test('SYSTEM_ADMIN can manage active organizations across districts', () => {
  assert.deepEqual(featuredOrganizationScope({ role: 'SYSTEM_ADMIN' }), { active: true });
});

test('district officer without an assigned district receives an empty scope', () => {
  assert.deepEqual(featuredOrganizationScope({ role: 'AMPHOE_OFFICER', amphoeCode: null }), {
    id: { in: [] },
  });
});

test('all other roles receive an empty scope', () => {
  assert.deepEqual(featuredOrganizationScope({ role: 'PROVINCE_OFFICER', amphoeCode: '4601' }), {
    id: { in: [] },
  });
});

test('featured product images must use HTTPS on an approved OHK host', () => {
  assert.equal(isSafeImageUrl('https://ohk-shop.com/images/product.jpg'), true);
  assert.equal(isSafeImageUrl('https://cdn.new.ohk-shop.com/product.jpg'), true);
  assert.equal(isSafeImageUrl('http://ohk-shop.com/product.jpg'), false);
  assert.equal(isSafeImageUrl('https://ohk-shop.com.attacker.example/product.jpg'), false);
  assert.equal(isSafeImageUrl('https://untrusted.example/product.jpg'), false);
});
