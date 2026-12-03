const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword } = require('../src/lib/password');
const {
  signHs256Jwt,
  verifyHs256Jwt,
  buildOrganizationScope,
  buildRequestScope,
  requireRoles,
} = require('../src/middleware/auth');
const { createIdempotencyMiddleware } = require('../src/middleware/idempotency');

describe('Password Hashing (scrypt)', () => {
  it('verifies matching password and rejects wrong or malformed hashes', async () => {
    const hash = await hashPassword('Kalasin@2569!');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(await verifyPassword('Kalasin@2569!', hash), true);
    assert.equal(await verifyPassword('WrongPass123', hash), false);
    assert.equal(await verifyPassword('Kalasin@2569!', 'invalid-hash'), false);
  });
});

describe('JWT Signing & Verification', () => {
  const secret = 'test-secret-key-at-least-32-chars-long';

  it('signs and verifies valid HS256 token', () => {
    const token = signHs256Jwt({ sub: 'user-1', type: 'access' }, secret, 300);
    const claims = verifyHs256Jwt(token, secret);
    assert.equal(claims.sub, 'user-1');
    assert.equal(claims.type, 'access');
  });

  it('rejects tampered or expired tokens', () => {
    const token = signHs256Jwt({ sub: 'user-1' }, secret, 300);
    const tampered = `${token.slice(0, -2)}xx`;
    assert.equal(verifyHs256Jwt(tampered, secret), null);

    const expired = signHs256Jwt({ sub: 'user-1' }, secret, -10);
    assert.equal(verifyHs256Jwt(expired, secret), null);
  });
});

describe('RBAC & Data Scope Enforcement', () => {
  it('enforces organization scope per role', () => {
    assert.deepEqual(
      buildOrganizationScope({ role: 'ENTREPRENEUR', organizationIds: ['org-1'] }),
      { active: true, id: { in: ['org-1'] } }
    );
    assert.deepEqual(
      buildOrganizationScope({ role: 'AMPHOE_OFFICER', amphoeCode: '4601', organizationIds: [] }),
      { active: true, amphoeCode: '4601' }
    );
    assert.deepEqual(
      buildOrganizationScope({ role: 'PROVINCE_OFFICER', organizationIds: [] }),
      { active: true }
    );
    assert.deepEqual(
      buildOrganizationScope({ role: 'SYSTEM_ADMIN', organizationIds: [] }),
      { id: { in: [] } }
    );
    assert.deepEqual(
      buildRequestScope({ role: 'AMPHOE_OFFICER', amphoeCode: '4616', organizationIds: [] }),
      { organization: { active: true, amphoeCode: '4616' } }
    );
  });

  it('blocks unauthorized roles with 403', () => {
    const middleware = requireRoles('PROVINCE_OFFICER', 'CENTRAL_OFFICER');
    let statusCode = null;
    let body = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };
    let nextCalled = false;
    middleware({ user: { role: 'ENTREPRENEUR' } }, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.equal(body.error.code, 'FORBIDDEN');
  });
});

describe('Idempotency Middleware', () => {
  it('replays 201 response for duplicate Idempotency-Key from same user', () => {
    const middleware = createIdempotencyMiddleware(60000);
    const headers = {};
    let statusCode = 200;
    let payload = null;

    const req1 = {
      user: { id: 'u1' },
      method: 'POST',
      baseUrl: '/api/v1/service-requests',
      path: '/',
      headers: { 'idempotency-key': 'req-123' },
    };
    const res1 = {
      statusCode: 201,
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        statusCode = code;
        return this;
      },
      json(data) {
        payload = data;
        return data;
      },
    };

    middleware(req1, res1, () => {
      res1.status(201).json({ data: { id: 'sr-1' } });
    });
    assert.equal(statusCode, 201);
    assert.deepEqual(payload, { data: { id: 'sr-1' } });

    const headers2 = {};
    let status2 = null;
    let payload2 = null;
    const res2 = {
      setHeader(k, v) {
        headers2[k] = v;
      },
      status(code) {
        status2 = code;
        return this;
      },
      json(data) {
        payload2 = data;
        return data;
      },
    };
    let nextCalled2 = false;
    middleware({ ...req1 }, res2, () => {
      nextCalled2 = true;
    });
    assert.equal(nextCalled2, false);
    assert.equal(headers2['Idempotency-Replayed'], 'true');
    assert.equal(status2, 201);
    assert.deepEqual(payload2, { data: { id: 'sr-1' } });
  });
});
