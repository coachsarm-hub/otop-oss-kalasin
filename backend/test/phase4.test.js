const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { NotificationQueue } = require('../src/lib/queue');
const { kalasinAmphoes } = require('../src/services/areas');

describe('NotificationQueue (Retry, Backoff, DLQ & Deduplication)', () => {
  it('processes valid jobs and deduplicates repeated dedupeKey', async () => {
    const delivered = [];
    const queue = new NotificationQueue({
      baseBackoffMs: 1,
      handler: async (job) => {
        delivered.push(job.subject);
      },
    });

    const r1 = queue.enqueue({ dedupeKey: 'k1', subject: 'แจ้งเตือน 1' });
    const r2 = queue.enqueue({ dedupeKey: 'k1', subject: 'แจ้งเตือน 1 ซ้ำ' });
    assert.equal(r1.queued, true);
    assert.equal(r2.queued, false);
    assert.equal(r2.reason, 'DEDUPLICATED');

    await queue.drain();
    assert.deepEqual(delivered, ['แจ้งเตือน 1']);
    assert.equal(queue.stats.succeeded, 1);
    assert.equal(queue.stats.deduplicated, 1);
  });

  it('retries transient failures and succeeds within maxRetries', async () => {
    let attempts = 0;
    const queue = new NotificationQueue({
      maxRetries: 3,
      baseBackoffMs: 1,
      handler: async () => {
        attempts += 1;
        if (attempts < 2) throw new Error('temporary network error');
      },
    });

    queue.enqueue({ subject: 'retry-job' });
    await queue.drain();

    assert.equal(attempts, 2);
    assert.equal(queue.stats.retried, 1);
    assert.equal(queue.stats.succeeded, 1);
    assert.equal(queue.deadLetterQueue.length, 0);
  });

  it('moves job to deadLetterQueue after exhausting maxRetries', async () => {
    const queue = new NotificationQueue({
      maxRetries: 2,
      baseBackoffMs: 1,
      handler: async () => {
        throw new Error('permanent failure');
      },
    });

    queue.enqueue({ subject: 'broken-job' });
    await queue.drain();

    assert.equal(queue.stats.deadLettered, 1);
    assert.equal(queue.deadLetterQueue.length, 1);
    assert.equal(queue.deadLetterQueue[0].lastError, 'permanent failure');
  });
});

describe('Kalasin 18 Amphoes Reference Integrity', () => {
  it('contains exactly 18 districts including Nakhu (4616)', () => {
    assert.equal(kalasinAmphoes.length, 18);
    const nakhu = kalasinAmphoes.find((a) => a.code === '4616');
    assert.equal(nakhu?.nameTh, 'นาคู');
    assert.equal(kalasinAmphoes.some((a) => a.nameTh.includes('คำชะอี')), false);
  });
});
