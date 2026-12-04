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

const featuredProductSchema = z.object({
  organizationId: z.string().uuid(),
  productName: z.string().trim().min(1).max(200),
  url: z.string().trim().url().max(2048),
  description: z.string().trim().max(500).optional(),
  imageUrl: z.string().trim().url().max(2048).optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

const featuredUpdateSchema = featuredProductSchema.omit({ organizationId: true }).partial();
const featuredReorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) });

function featuredOrganizationScope(user) {
  if (user.role === 'SYSTEM_ADMIN') return { active: true };
  if (user.role === 'AMPHOE_OFFICER' && user.amphoeCode) {
    return { active: true, amphoeCode: user.amphoeCode };
  }
  return { id: { in: [] } };
}

function isSafeImageUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ['ohk-shop.com', 'new.ohk-shop.com'].some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
  } catch { return false; }
}

const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  eventType: z.string().trim().min(1).max(80),
  externalProductId: z.string().trim().max(120).optional(),
  data: z.record(z.unknown()).optional(),
});

ohkRouter.get('/status', (_req, res) => res.json(createOhkAdapter().status()));

// Public landing-page feed: only products explicitly published by area admins.
ohkRouter.get('/featured', async (_req, res, next) => {
  res.set('Cache-Control', 'public, max-age=60');
  try {
    const products = await prisma.ohkShopLink.findMany({
      where: { published: true, featured: true, organization: { active: true } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      take: 24,
      select: {
        id: true, productName: true, url: true, description: true, imageUrl: true, sortOrder: true,
        organization: { select: { name: true, amphoeCode: true, amphoe: { select: { nameTh: true } } } },
      },
    });
    return res.json({ data: products });
  } catch (error) { return next(error); }
});

ohkRouter.get('/featured/manage', authenticate, requireRoles('SYSTEM_ADMIN', 'AMPHOE_OFFICER'), async (req, res, next) => {
  try {
    const products = await prisma.ohkShopLink.findMany({
      where: { organization: featuredOrganizationScope(req.user) },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      take: 100,
      include: { organization: { select: { id: true, name: true, amphoeCode: true, amphoe: { select: { nameTh: true } } } } },
    });
    return res.json({ data: products });
  } catch (error) { return next(error); }
});

ohkRouter.get('/featured/manage/organizations', authenticate, requireRoles('SYSTEM_ADMIN', 'AMPHOE_OFFICER'), async (req, res, next) => {
  try {
    const organizations = await prisma.organization.findMany({
      where: featuredOrganizationScope(req.user),
      orderBy: [{ amphoeCode: 'asc' }, { name: 'asc' }],
      take: 200,
      select: { id: true, name: true, amphoeCode: true, amphoe: { select: { nameTh: true } } },
    });
    return res.json({ data: organizations });
  } catch (error) { return next(error); }
});

ohkRouter.post('/featured/manage/reorder', authenticate, requireRoles('SYSTEM_ADMIN', 'AMPHOE_OFFICER'), validateBody(featuredReorderSchema), async (req, res, next) => {
  try {
    const { ids } = req.validatedBody;
    if (new Set(ids).size !== ids.length) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'พบรายการสินค้าซ้ำในลำดับที่ส่งมา' } });
    const scope = featuredOrganizationScope(req.user);
    const existing = await prisma.ohkShopLink.findMany({ where: { id: { in: ids }, organization: scope }, select: { id: true, sortOrder: true } });
    if (existing.length !== ids.length) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ลำดับสินค้ามีรายการอยู่นอกขอบเขตอำเภอของคุณ' } });
    await prisma.$transaction(async (tx) => {
      for (const [sortOrder, id] of ids.entries()) {
        const before = existing.find((item) => item.id === id);
        await tx.ohkShopLink.update({ where: { id }, data: { sortOrder } });
        if (before && before.sortOrder !== sortOrder) await recordAudit(tx, { actorId: req.user.id, action: 'OHK_FEATURED_PRODUCT_REORDERED', resourceType: 'OhkShopLink', resourceId: id, before: { sortOrder: before.sortOrder }, after: { sortOrder } });
      }
    });
    return res.json({ data: { ids } });
  } catch (error) { return next(error); }
});

ohkRouter.post('/featured/manage', authenticate, requireRoles('SYSTEM_ADMIN', 'AMPHOE_OFFICER'), validateBody(featuredProductSchema), async (req, res, next) => {
  try {
    const payload = req.validatedBody;
    const check = isAllowedOhkUrl(payload.url);
    if (!check.valid) return res.status(422).json({ error: { code: 'OHK_URL_NOT_ALLOWED', message: check.reason } });
    if (payload.imageUrl && !isSafeImageUrl(payload.imageUrl)) {
      return res.status(422).json({ error: { code: 'INVALID_IMAGE_URL', message: 'ลิงก์ภาพต้องเป็น HTTPS จากโดเมน OHK Shop ที่อนุมัติ' } });
    }
    const organization = await prisma.organization.findFirst({
      where: { AND: [{ id: payload.organizationId }, featuredOrganizationScope(req.user)] },
      select: { id: true },
    });
    if (!organization) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์จัดการสินค้าในอำเภอนี้' } });
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.ohkShopLink.create({
        data: {
          organizationId: organization.id, productName: payload.productName, url: check.normalizedUrl,
          description: payload.description || null, imageUrl: payload.imageUrl || null,
          featured: payload.featured ?? true, published: payload.published ?? false, sortOrder: payload.sortOrder ?? 0,
          syncStatus: 'LINK_ONLY',
        },
        include: { organization: { select: { id: true, name: true, amphoeCode: true } } },
      });
      await recordAudit(tx, { actorId: req.user.id, action: 'OHK_FEATURED_PRODUCT_CREATED', resourceType: 'OhkShopLink', resourceId: row.id, after: { organizationId: row.organizationId, productName: row.productName, featured: row.featured, published: row.published, sortOrder: row.sortOrder } });
      return row;
    });
    return res.status(201).json({ data: created });
  } catch (error) { return next(error); }
});

ohkRouter.patch('/featured/manage/:linkId', authenticate, requireRoles('SYSTEM_ADMIN', 'AMPHOE_OFFICER'), validateBody(featuredUpdateSchema), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.linkId);
    if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ linkId ไม่ถูกต้อง' } });
    const payload = req.validatedBody;
    if (payload.url) {
      const check = isAllowedOhkUrl(payload.url);
      if (!check.valid) return res.status(422).json({ error: { code: 'OHK_URL_NOT_ALLOWED', message: check.reason } });
      payload.url = check.normalizedUrl;
    }
    if (payload.imageUrl && !isSafeImageUrl(payload.imageUrl)) return res.status(422).json({ error: { code: 'INVALID_IMAGE_URL', message: 'ลิงก์ภาพต้องเป็น HTTPS จากโดเมน OHK Shop ที่อนุมัติ' } });
    const before = await prisma.ohkShopLink.findFirst({ where: { id: id.data, organization: featuredOrganizationScope(req.user) } });
    if (!before) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบสินค้าในขอบเขตอำเภอของคุณ' } });
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.ohkShopLink.update({ where: { id: id.data }, data: payload, include: { organization: { select: { id: true, name: true, amphoeCode: true } } } });
      await recordAudit(tx, { actorId: req.user.id, action: 'OHK_FEATURED_PRODUCT_UPDATED', resourceType: 'OhkShopLink', resourceId: row.id, before: { featured: before.featured, published: before.published, sortOrder: before.sortOrder }, after: { featured: row.featured, published: row.published, sortOrder: row.sortOrder } });
      return row;
    });
    return res.json({ data: updated });
  } catch (error) { return next(error); }
});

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

module.exports = { ohkRouter, featuredOrganizationScope, isSafeImageUrl };
