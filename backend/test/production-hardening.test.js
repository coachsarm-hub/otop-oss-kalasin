const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { createOhkAdapter } = require('../src/services/ohk-adapter');
const { createNotificationHandler } = require('../src/lib/queue');
const {
  getStorageConfig,
  resolveStoredPath,
  signS3Request,
  putObject,
  getObjectBuffer,
  scanBufferForMalware,
} = require('../src/lib/object-storage');
const { runRetentionCleanup } = require('../src/lib/retention');

describe('Step 4: OHK Active Sync & Webhook Queue', () => {
  it('syncs product link when contract is approved and updates OhkShopLink via queue', async () => {
    const adapter = createOhkAdapter({
      baseUrl: 'https://api.ohk-shop.com',
      clientId: 'cid',
      clientSecret: 'csecret',
      contractApproved: 'true',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            id: 'ohk-99',
            name: 'ผ้าไหมแพรวากาฬสินธุ์',
            url: 'https://ohk-shop.com/p/ohk-99',
            description: 'ทอมือ 100%',
            imageUrl: 'https://ohk-shop.com/img/99.jpg',
          },
        }),
      }),
    });

    let updatedRecord = null;
    const db = {
      ohkShopLink: {
        update: async ({ where, data }) => {
          updatedRecord = { where, data };
          return updatedRecord;
        },
        updateMany: async ({ where, data }) => ({ where, data, count: 1 }),
      },
    };

    const handler = createNotificationHandler({ db, getOhkAdapter: () => adapter });
    const res = await handler({
      id: 'job-ohk-1',
      channel: 'OHK_SYNC',
      payload: { linkId: 'link-1', externalProductId: 'ohk-99', url: 'https://ohk-shop.com/p/ohk-99' },
    });

    assert.deepEqual(res, { delivered: true, channel: 'OHK_SYNC', syncStatus: 'SYNCED' });
    assert.equal(updatedRecord.where.id, 'link-1');
    assert.equal(updatedRecord.data.syncStatus, 'SYNCED');
    assert.equal(updatedRecord.data.productName, 'ผ้าไหมแพรวากาฬสินธุ์');

    const webhookRes = await handler({
      id: 'job-ohk-2',
      channel: 'OHK_WEBHOOK',
      payload: { externalProductId: 'ohk-99', eventType: 'PRODUCT_UNPUBLISHED' },
    });
    assert.deepEqual(webhookRes, { delivered: true, channel: 'OHK_WEBHOOK' });
  });

  it('skips OHK_SYNC safely when contract is not approved', async () => {
    const adapter = createOhkAdapter({ contractApproved: 'false' });
    const handler = createNotificationHandler({ getOhkAdapter: () => adapter });
    const res = await handler({
      id: 'job-ohk-skip',
      channel: 'OHK_SYNC',
      payload: { linkId: 'link-1', url: 'https://ohk-shop.com/p/1' },
    });
    assert.deepEqual(res, { skipped: true, reason: 'OHK_CONTRACT_NOT_READY' });
  });
});

describe('Step 5: Object Storage, Malware Scan Hook & PDPA Retention', () => {
  it('stores and retrieves files on local disk and blocks path traversal', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'otop-storage-'));
    try {
      const env = { OBJECT_STORAGE_PROVIDER: 'local', OBJECT_STORAGE_DIR: tmpDir };
      assert.throws(() => resolveStoredPath('../../etc/passwd', tmpDir), /Invalid object key/);

      const payload = Buffer.from('%PDF-1.4 sample');
      const stored = await putObject({ objectKey: 'requests/r1/test.pdf', buffer: payload, contentType: 'application/pdf', env });
      assert.equal(stored.storageMode, 'LOCAL_DISK');

      const loaded = await getObjectBuffer({ objectKey: 'requests/r1/test.pdf', env });
      assert.equal(loaded.toString(), '%PDF-1.4 sample');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('signs S3 SigV4 requests and supports S3_COMPATIBLE storage mode', async () => {
    const env = {
      OBJECT_STORAGE_PROVIDER: 's3',
      S3_ENDPOINT: 'https://r2.example.com',
      S3_BUCKET: 'otop-attachments',
      S3_REGION: 'auto',
      S3_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      S3_SECRET_ACCESS_KEY: 'secret-example-key',
    };
    const cfg = getStorageConfig(env);
    assert.equal(cfg.provider, 's3');
    assert.equal(cfg.storageMode, 'S3_COMPATIBLE');

    const headers = signS3Request({
      method: 'PUT',
      url: 'https://r2.example.com/otop-attachments/requests/1/a.pdf',
      region: 'auto',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'secret-example-key',
      bodyBuffer: Buffer.from('abc'),
      contentType: 'application/pdf',
    });
    assert.ok(headers.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/'));

    let calledMethod = null;
    await putObject({
      objectKey: 'requests/1/a.pdf',
      buffer: Buffer.from('abc'),
      contentType: 'application/pdf',
      env,
      fetchImpl: async (_url, init) => {
        calledMethod = init.method;
        return { ok: true, status: 200 };
      },
    });
    assert.equal(calledMethod, 'PUT');
  });

  it('returns PENDING when malware scanner is unconfigured and flags INFECTED when detected', async () => {
    const pending = await scanBufferForMalware(Buffer.from('ok'), { webhookUrl: '' });
    assert.equal(pending.status, 'PENDING');

    const infected = await scanBufferForMalware(Buffer.from('bad'), {
      webhookUrl: 'https://scanner.internal/scan',
      fetchImpl: async () => ({ ok: true, json: async () => ({ infected: true, reason: 'EICAR' }) }),
    });
    assert.deepEqual(infected, { status: 'INFECTED', reason: 'EICAR' });
  });

  it('runs PDPA retention cleanup for expired sessions, invitations, and old jobs', async () => {
    const db = {
      serviceChatSession: { deleteMany: async () => ({ count: 4 }) },
      userInvitation: { deleteMany: async () => ({ count: 2 }) },
      backgroundJob: { deleteMany: async () => ({ count: 9 }) },
    };
    const result = await runRetentionCleanup({ db, retentionDays: 30 });
    assert.deepEqual(result.deleted, {
      expiredChatSessions: 4,
      purgedInvitations: 2,
      purgedJobs: 9,
    });
  });
});
