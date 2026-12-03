const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { enqueuePersistent } = require('../lib/queue');
const { authenticate, requireRoles, buildOrganizationScope } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { createOhkAdapter, isAllowedOhkUrl, verifyWebhookSignature } = require('../services/ohk-adapter');

const ohkRouter = Router();

const linkPayloadSchema = z.object({
  organizationId: z.string().uuid(),
  productName: z.string().trim().min(1).max(200),
  url: z.string().trim().url().max(2048),
  externalProductId: z.string().trim().max(120).optional(),
});

const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  eventType: z.string().trim().min(1).max(80),
  externalProductId: z.string().trim().max(120).optional(),
  data: z.record(z.unknown()).optional(),
});

ohkRouter.get('/status', (_req, res) => res.json(createOhkAdapter().status()));

ohkRouter.post('/links/validate', validateBody(linkPayloadSchema), (req, res) => {
  const { organizationId, productName, url: rawUrl } = req.validatedBody;
  const check = isAllowedOhkUrl(rawUrl);
  if (!check.valid) {
    return res.status(422).json({ error: { code: 'OHK_URL_NOT_ALLOWED', message: check.reason } });
  }
  const adapterStatus = createOhkAdapter().status();
  return res.status(202).json({
    data: {
      organizationId,
      productName,
      url: check.normalizedUrl,
      integrationMode: adapterStatus.mode,
      message: 'ตรวจสอบ URL แล้ว; อยู่บนโดเมน OHK Shop ที่อนุมัติ',
    },
  });
});

ohkRouter.get('/links', authenticate, async (req, res, next) => {
  try {
    const orgScope = buildOrganizationScope(req.user);
    const links = await prisma.ohkShopLink.findMany({
      where: { organization: orgScope },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { organization: { select: { id: true, name: true, amphoeCode: true } } },
    });
    return res.json({ data: links });
  } catch (error) {
    return next(error);
  }
});

ohkRouter.post(
  '/links',
  authenticate,
  requireRoles('ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'),
  validateBody(linkPayloadSchema),
  async (req, res, next) => {
    try {
      const { organizationId, productName, url: rawUrl, externalProductId } = req.validatedBody;
      const check = isAllowedOhkUrl(rawUrl);
      if (!check.valid) {
        return res.status(422).json({ error: { code: 'OHK_URL_NOT_ALLOWED', message: check.reason } });
      }

      const org = await prisma.organization.findFirst({
        where: { AND: [{ id: organizationId }, buildOrganizationScope(req.user)] },
      });
      if (!org) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์บันทึกลิงก์ให้กิจการนี้' } });
      }

      const created = await prisma.$transaction(async (tx) => {
        const link = await tx.ohkShopLink.create({
          data: {
            organizationId,
            productName,
            url: check.normalizedUrl,
            externalProductId: externalProductId || null,
            syncStatus: 'LINK_ONLY',
          },
        });

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'OHK_LINK_CREATED',
          resourceType: 'OhkShopLink',
          resourceId: link.id,
          after: { organizationId, productName, url: check.normalizedUrl },
        });

        return link;
      });

      return res.status(201).json({ data: created });
    } catch (error) {
      return next(error);
    }
  }
);

ohkRouter.post(
  '/links/:linkId/sync',
  authenticate,
  requireRoles('ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'),
  async (req, res, next) => {
    try {
      const idCheck = z.string().uuid().safeParse(req.params.linkId);
      if (!idCheck.success) {
        return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ linkId ไม่ถูกต้อง' } });
      }

      const link = await prisma.ohkShopLink.findFirst({
        where: { AND: [{ id: idCheck.data }, { organization: buildOrganizationScope(req.user) }] },
      });
      if (!link) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบลิงก์สินค้าในขอบเขตสิทธิ์ของคุณ' } });
      }

      const adapter = createOhkAdapter();
      const status = adapter.status();
      if (!status.ready) {
        return res.status(503).json({
          error: { code: 'OHK_CONTRACT_REQUIRED', message: status.reason },
          data: { linkId: link.id, mode: status.mode },
        });
      }

      await enqueuePersistent({
        dedupeKey: `ohk-sync:${link.id}:${Math.floor(Date.now() / 60000)}`,
        channel: 'OHK_SYNC',
        subject: `ซิงก์ข้อมูลสินค้า ${link.productName}`,
        payload: { linkId: link.id, externalProductId: link.externalProductId, url: link.url },
      });

      return res.status(202).json({
        data: { linkId: link.id, syncStatus: 'QUEUED', message: 'ส่งคำขอซิงก์เข้าคิวงานแล้ว' },
      });
    } catch (error) {
      return next(error);
    }
  }
);

ohkRouter.post('/webhooks', validateBody(webhookPayloadSchema), async (req, res, next) => {
  try {
    const secret = process.env.OHK_WEBHOOK_SECRET;
    if (!secret) {
      return res.status(503).json({
        error: { code: 'OHK_WEBHOOK_NOT_CONFIGURED', message: 'ยังไม่ได้ตั้งค่า OHK_WEBHOOK_SECRET' },
      });
    }

    const signature = req.headers['x-ohk-signature'];
    const timestamp = req.headers['x-ohk-timestamp'];
    const rawBody = JSON.stringify(req.body || {});
    const check = verifyWebhookSignature(rawBody, signature, secret, timestamp);
    if (!check.valid) {
      return res.status(401).json({
        error: { code: 'INVALID_SIGNATURE', message: 'ลายเซ็น Webhook ไม่ถูกต้องหรือหมดอายุ', reason: check.reason },
      });
    }

    const { eventId, eventType, externalProductId, data } = req.validatedBody;
    await prisma.$transaction(async (tx) => {
      await enqueuePersistent({
        dedupeKey: `ohk-webhook:${eventId}`,
        channel: 'OHK_WEBHOOK',
        subject: `OHK Webhook: ${eventType}`,
        payload: { eventId, eventType, externalProductId, data },
      }, tx);
      await recordAudit(tx, {
        action: 'OHK_WEBHOOK_RECEIVED',
        resourceType: 'OhkShopLink',
        resourceId: externalProductId || eventId,
        after: { eventId, eventType },
      });
    });

    return res.status(202).json({ data: { accepted: true, eventId } });
  } catch (error) {
    return next(error);
  }
});

module.exports = { ohkRouter };
