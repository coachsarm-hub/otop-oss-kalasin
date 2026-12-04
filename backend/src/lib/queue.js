const { prisma } = require('./prisma');
const { resolveEmailConfig, renderTemplateFromDb, sendResendEmail } = require('./mailer');
const { createOhkAdapter } = require('../services/ohk-adapter');

// In-memory adapter retained for isolated unit tests and local experiments.
class NotificationQueue {
  constructor({ maxRetries = 3, baseBackoffMs = 50, handler = null } = {}) {
    this.maxRetries = maxRetries;
    this.baseBackoffMs = baseBackoffMs;
    this.handler = handler || defaultNotificationHandler;
    this.pending = [];
    this.deadLetterQueue = [];
    this.processedKeys = new Set();
    this.stats = { enqueued: 0, succeeded: 0, retried: 0, deadLettered: 0, deduplicated: 0 };
  }

  enqueue(job) {
    if (job.dedupeKey && this.processedKeys.has(job.dedupeKey)) {
      this.stats.deduplicated += 1;
      return { queued: false, reason: 'DEDUPLICATED' };
    }
    const entry = {
      id: job.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      dedupeKey: job.dedupeKey || null,
      channel: job.channel || 'IN_APP',
      recipientId: job.recipientId || null,
      subject: job.subject,
      payload: job.payload || {},
      attempts: 0,
      createdAt: new Date().toISOString(),
    };
    if (entry.dedupeKey) this.processedKeys.add(entry.dedupeKey);
    this.pending.push(entry);
    this.stats.enqueued += 1;
    return { queued: true, jobId: entry.id };
  }

  async processNext() {
    const job = this.pending.shift();
    if (!job) return null;
    job.attempts += 1;
    try {
      await this.handler(job);
      this.stats.succeeded += 1;
      return { status: 'SUCCEEDED', job };
    } catch (error) {
      if (job.attempts < this.maxRetries) {
        this.stats.retried += 1;
        await new Promise((resolve) => setTimeout(resolve, this.baseBackoffMs * 2 ** (job.attempts - 1)));
        this.pending.push(job);
        return { status: 'RETRY_SCHEDULED', job, error: error.message };
      }
      this.stats.deadLettered += 1;
      this.deadLetterQueue.push({ ...job, failedAt: new Date().toISOString(), lastError: error.message });
      return { status: 'DEAD_LETTERED', job, error: error.message };
    }
  }

  async drain() {
    const results = [];
    while (this.pending.length) results.push(await this.processNext());
    return results;
  }
}

async function enqueuePersistent(job, client = prisma) {
  const data = {
    dedupeKey: job.dedupeKey || null,
    channel: job.channel || 'IN_APP',
    recipientId: job.recipientId || null,
    subject: job.subject,
    payload: job.payload || {},
  };
  try {
    const created = await client.backgroundJob.create({ data });
    return { queued: true, jobId: created.id };
  } catch (error) {
    if (data.dedupeKey && error.code === 'P2002') {
      const existing = await client.backgroundJob.findUnique({ where: { dedupeKey: data.dedupeKey } });
      if (existing) return { queued: false, reason: 'DEDUPLICATED', jobId: existing.id };
    }
    throw error;
  }
}

async function processPersistentNext(handler = defaultNotificationHandler) {
  const job = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw`SELECT * FROM "BackgroundJob" WHERE ("status" = 'PENDING' AND "availableAt" <= NOW()) OR ("status" = 'PROCESSING' AND "lockedAt" <= NOW() - INTERVAL '5 minutes') ORDER BY "createdAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!rows.length) return null;
    const row = rows[0];
    await tx.backgroundJob.update({
      where: { id: row.id },
      data: { status: 'PROCESSING', lockedAt: new Date(), attempts: { increment: 1 } },
    });
    return { ...row, attempts: row.attempts + 1 };
  });
  if (!job) return null;

  try {
    await handler(job);
    await prisma.backgroundJob.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', lockedAt: null, lastError: null } });
    return { status: 'SUCCEEDED', jobId: job.id };
  } catch (error) {
    const exhausted = job.attempts >= job.maxAttempts;
    const delayMs = Math.min(60_000, 1_000 * 2 ** Math.max(0, job.attempts - 1));
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: exhausted ? 'FAILED' : 'PENDING',
        availableAt: exhausted ? new Date() : new Date(Date.now() + delayMs),
        lockedAt: null,
        lastError: String(error.message || error).slice(0, 2000),
      },
    });
    return { status: exhausted ? 'FAILED' : 'RETRY_SCHEDULED', jobId: job.id };
  }
}

async function getPersistentQueueStats() {
  const groups = await prisma.backgroundJob.groupBy({ by: ['status'], _count: { _all: true } });
  return Object.fromEntries(groups.map((item) => [item.status.toLowerCase(), item._count._all]));
}

function createNotificationHandler({
  db = prisma,
  getEmailConfig = resolveEmailConfig,
  renderTemplate = renderTemplateFromDb,
  sendEmail = sendResendEmail,
  getOhkAdapter = createOhkAdapter,
} = {}) {
  return async function handleNotification(job) {
    const payload = job.payload && typeof job.payload === 'object' ? job.payload : {};

    if (job.channel === 'OHK_SYNC') {
      const adapter = getOhkAdapter();
      if (!adapter.status().ready) {
        if (process.env.NODE_ENV !== 'test') console.log(`[notify] skipped job=${job.id} channel=OHK_SYNC reason=CONTRACT_REQUIRED`);
        return { skipped: true, reason: 'OHK_CONTRACT_NOT_READY' };
      }
      const synced = await adapter.syncProductLink({
        externalProductId: payload.externalProductId,
        url: payload.url,
      });
      if (payload.linkId && db?.ohkShopLink?.update) {
        await db.ohkShopLink.update({
          where: { id: payload.linkId },
          data: {
            syncStatus: synced.syncStatus,
            lastSyncedAt: new Date(),
            ...(synced.externalProductId ? { externalProductId: synced.externalProductId } : {}),
            ...(synced.productName ? { productName: synced.productName } : {}),
            ...(synced.description ? { description: synced.description } : {}),
            ...(synced.imageUrl ? { imageUrl: synced.imageUrl } : {}),
          },
        });
      }
      return { delivered: true, channel: 'OHK_SYNC', syncStatus: synced.syncStatus };
    }

    if (job.channel === 'OHK_WEBHOOK') {
      if (payload.externalProductId && db?.ohkShopLink?.updateMany) {
        const nextStatus = payload.eventType === 'PRODUCT_UNPUBLISHED' ? 'UNPUBLISHED' : 'SYNCED';
        await db.ohkShopLink.updateMany({
          where: { externalProductId: String(payload.externalProductId) },
          data: { syncStatus: nextStatus, lastSyncedAt: new Date() },
        });
      }
      return { delivered: true, channel: 'OHK_WEBHOOK' };
    }

    if (job.channel !== 'EMAIL') {
      // Never log user-supplied payloads.
      if (process.env.NODE_ENV !== 'test') console.log(`[notify] processed job=${job.id} channel=${job.channel}`);
      return { delivered: false, channel: job.channel };
    }

    let recipientEmail = typeof payload.to === 'string' ? payload.to.trim() : '';
    if (!recipientEmail && job.recipientId) {
      const user = await db.user.findUnique({
        where: { id: job.recipientId },
        select: { email: true, active: true },
      });
      if (!user?.active || !user.email) return { skipped: true, reason: 'RECIPIENT_UNAVAILABLE' };
      recipientEmail = user.email;
    }
    if (!recipientEmail) return { skipped: true, reason: 'RECIPIENT_MISSING' };

    const config = await getEmailConfig();
    if (!config.configured) {
      if (process.env.NODE_ENV !== 'test') console.log(`[notify] skipped job=${job.id} channel=EMAIL reason=UNCONFIGURED`);
      return { skipped: true, reason: 'EMAIL_UNCONFIGURED' };
    }

    const rendered = await renderTemplate({
      templateKey: payload.templateKey,
      fallbackSubject: job.subject,
      fallbackBody: payload.fallbackBody || job.subject,
      variables: payload.variables && typeof payload.variables === 'object' ? payload.variables : {},
      db,
    });

    await sendEmail({
      to: recipientEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      apiKey: config.apiKey,
      from: config.from,
    });
    if (process.env.NODE_ENV !== 'test') console.log(`[notify] sent job=${job.id} channel=EMAIL`);
    return { delivered: true, channel: 'EMAIL' };
  };
}

const defaultNotificationHandler = createNotificationHandler();

const notificationQueue = new NotificationQueue();
module.exports = {
  NotificationQueue,
  notificationQueue,
  enqueuePersistent,
  processPersistentNext,
  getPersistentQueueStats,
  createNotificationHandler,
};
