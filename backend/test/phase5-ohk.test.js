const crypto = require('crypto');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createOhkAdapter,
  isAllowedOhkUrl,
  verifyWebhookSignature,
} = require('../src/services/ohk-adapter');

describe('OHK URL Allowlist', () => {
  it('allows https://ohk-shop.com/, subdomains, and new.ohk-shop.com', () => {
    assert.equal(isAllowedOhkUrl('https://ohk-shop.com/').valid, true);
    assert.equal(isAllowedOhkUrl('https://www.ohk-shop.com/product/123').valid, true);
    assert.equal(isAllowedOhkUrl('https://new.ohk-shop.com/item/1').valid, true);
  });

  it('rejects non-HTTPS or untrusted domains', () => {
    assert.equal(isAllowedOhkUrl('http://ohk-shop.com/').valid, false);
    assert.equal(isAllowedOhkUrl('https://evil-ohk-shop.com/').valid, false);
    assert.equal(isAllowedOhkUrl('not-a-url').valid, false);
  });
});

describe('OHK Adapter Modes, Retry & Circuit Breaker', () => {
  it('defaults to LINK_ONLY when credentials are missing', async () => {
    const adapter = createOhkAdapter({ baseUrl: '', clientId: '', clientSecret: '', contractApproved: 'false' });
    const status = adapter.status();
    assert.equal(status.mode, 'LINK_ONLY');
    assert.equal(status.ready, false);
    await assert.rejects(() => adapter.requestWithRetry('/products'), /OHK_CONTRACT_NOT_READY/);
  });

  it('requires contract approval even when credentials exist', () => {
    const adapter = createOhkAdapter({
      baseUrl: 'https://ohk-shop.com',
      clientId: 'cid',
      clientSecret: 'csec',
      contractApproved: 'false',
    });
    assert.equal(adapter.status().mode, 'CONTRACT_REQUIRED');
    assert.equal(adapter.status().ready, false);
  });

  it('retries 5xx responses and opens circuit after threshold', async () => {
    let calls = 0;
    const adapter = createOhkAdapter({
      baseUrl: 'https://ohk-shop.com',
      clientId: 'cid',
      clientSecret: 'csec',
      contractApproved: 'true',
      failureThreshold: 1,
      cooldownMs: 5000,
      fetchImpl: async () => {
        calls += 1;
        return { ok: false, status: 502 };
      },
    });

    assert.equal(adapter.status().mode, 'ACTIVE');
    await assert.rejects(
      () => adapter.requestWithRetry('/products', {}, { maxRetries: 2, backoffMs: 1 }),
      /OHK_UPSTREAM_502/
    );
    assert.equal(calls, 2);
    assert.equal(adapter.status().circuitOpen, true);
    await assert.rejects(() => adapter.requestWithRetry('/products'), /OHK_CIRCUIT_OPEN/);
  });
});

describe('OHK Webhook HMAC Signature Verification', () => {
  const secret = 'webhook-secret-123';
  const body = JSON.stringify({ eventId: 'evt-1', eventType: 'ORDER_PAID' });

  it('accepts valid sha256 signature with fresh timestamp', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
    const result = verifyWebhookSignature(body, `sha256=${sig}`, secret, ts);
    assert.equal(result.valid, true);
  });

  it('rejects tampered signature and stale timestamp', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    assert.equal(verifyWebhookSignature(body, 'sha256=deadbeef', secret, ts).valid, false);

    const oldTs = String(Math.floor(Date.now() / 1000) - 600);
    const sig = crypto.createHmac('sha256', secret).update(`${oldTs}.${body}`).digest('hex');
    const stale = verifyWebhookSignature(body, sig, secret, oldTs);
    assert.equal(stale.valid, false);
    assert.equal(stale.reason, 'STALE_TIMESTAMP');
  });
});
