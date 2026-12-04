const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const landingRouter = Router();

const draftSchema = z.object({
  slug: z.string().trim().min(1).max(100).default('home'),
  title: z.string().trim().min(2).max(200),
  locale: z.string().trim().min(2).max(10).default('th'),
  content: z.record(z.unknown()),
});

landingRouter.get('/published', async (_req, res, next) => {
  try {
    const page = await prisma.landingPage.findFirst({
      where: { status: 'PUBLISHED', locale: 'th' },
      orderBy: { publishedAt: 'desc' },
    });
    return res.json({ data: page });
  } catch (error) {
    return next(error);
  }
});

landingRouter.get('/page/:slug', async (req, res, next) => {
  try {
    const slug = z.string().trim().min(1).max(100).safeParse(req.params.slug);
    if (!slug.success) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบหน้าเว็บไซต์' } });
    const page = await prisma.landingPage.findFirst({ where: { slug: slug.data, status: 'PUBLISHED' } });
    if (!page) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบหน้าเว็บไซต์' } });
    return res.json({ data: page });
  } catch (error) { return next(error); }
});

landingRouter.get(
  '/drafts',
  authenticate,
  requireRoles('SYSTEM_ADMIN', 'CONTENT_EDITOR', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'),
  async (_req, res, next) => {
    try {
      const pages = await prisma.landingPage.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 20,
      });
      return res.json({ data: pages });
    } catch (error) {
      return next(error);
    }
  }
);

landingRouter.post(
  '/drafts',
  authenticate,
  requireRoles('SYSTEM_ADMIN', 'CONTENT_EDITOR', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'),
  validateBody(draftSchema),
  async (req, res, next) => {
    try {
      const { slug, title, locale, content } = req.validatedBody;
      const saved = await prisma.$transaction(async (tx) => {
        const existing = await tx.landingPage.findUnique({ where: { slug } });
        const record = existing
          ? await tx.landingPage.update({
              where: { slug },
              data: {
                title,
                locale,
                content,
                status: 'DRAFT',
                version: existing.version + 1,
                updatedById: req.user.id,
              },
            })
          : await tx.landingPage.create({
              data: {
                slug,
                title,
                locale,
                content,
                status: 'DRAFT',
                createdById: req.user.id,
                updatedById: req.user.id,
              },
            });

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'LANDING_DRAFT_SAVED',
          resourceType: 'LandingPage',
          resourceId: record.id,
          after: { slug, version: record.version, status: record.status },
        });

        return record;
      });

      return res.status(201).json({ data: saved });
    } catch (error) {
      return next(error);
    }
  }
);

landingRouter.post(
  '/:id/publish',
  authenticate,
  requireRoles('SYSTEM_ADMIN', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'),
  async (req, res, next) => {
    try {
      const idCheck = z.string().uuid().safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ id ไม่ถูกต้อง' } });
      }

      const existing = await prisma.landingPage.findUnique({ where: { id: idCheck.data } });
      if (!existing) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบข้อมูลหน้า Landing Page' } });
      }

      const published = await prisma.$transaction(async (tx) => {
        const updated = await tx.landingPage.update({
          where: { id: existing.id },
          data: { status: 'PUBLISHED', publishedAt: new Date(), updatedById: req.user.id },
        });

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'LANDING_PUBLISHED',
          resourceType: 'LandingPage',
          resourceId: updated.id,
          before: { status: existing.status },
          after: { status: updated.status, version: updated.version },
        });

        return updated;
      });

      return res.json({ data: published });
    } catch (error) {
      return next(error);
    }
  }
);

module.exports = { landingRouter };
