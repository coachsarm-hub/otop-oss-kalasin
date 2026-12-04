const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles, buildOrganizationScope } = require('../middleware/auth');
const { validateBody, validateQuery } = require('../middleware/validate');

const organizationsRouter = Router();
organizationsRouter.use(authenticate);

const listQuerySchema = z.object({
  amphoeCode: z.string().max(10).optional(),
  q: z.string().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(200),
  amphoeCode: z.string().trim().min(1).max(10),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  otopRegistrationRef: z.string().trim().max(120).optional(),
});

const updateOrgSchema = createOrgSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'กรุณาระบุข้อมูลที่ต้องการแก้ไข',
});

function organizationAccessWhere(user) {
  if (user.role === 'AMPHOE_OFFICER') {
    return user.amphoeCode ? { amphoeCode: user.amphoeCode } : { id: { in: [] } };
  }
  if (['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'].includes(user.role)) return {};
  if (user.role === 'ENTREPRENEUR') return { id: { in: user.organizationIds || [] } };
  return { id: { in: [] } };
}

organizationsRouter.get('/', validateQuery(listQuerySchema), async (req, res, next) => {
  try {
    const { amphoeCode, q, cursor, limit } = req.validatedQuery;
    const scope = buildOrganizationScope(req.user);

    const where = {
      AND: [
        scope,
        amphoeCode ? { amphoeCode } : {},
        q ? { OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { otopRegistrationRef: { contains: q, mode: 'insensitive' } },
        ] } : {},
      ],
    };

    const items = await prisma.organization.findMany({
      where,
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { amphoe: { select: { code: true, nameTh: true } } },
    });

    const hasMore = items.length > limit;
    const data = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? data[data.length - 1].id : null;

    return res.json({ data, pagination: { nextCursor, limit } });
  } catch (error) {
    return next(error);
  }
});

organizationsRouter.post(
  '/',
  requireRoles('ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'SYSTEM_ADMIN'),
  validateBody(createOrgSchema),
  async (req, res, next) => {
    try {
      const payload = req.validatedBody;
      if (req.user.role === 'AMPHOE_OFFICER' && payload.amphoeCode !== req.user.amphoeCode) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'เจ้าหน้าที่อำเภอสร้างกิจการได้เฉพาะในอำเภอที่รับผิดชอบ' },
        });
      }

      const amphoe = await prisma.amphoe.findUnique({ where: { code: payload.amphoeCode } });
      if (!amphoe || !amphoe.active) {
        return res.status(422).json({
          error: { code: 'VALIDATION_ERROR', message: 'ไม่พบรหัสอำเภอที่ระบุในระบบ' },
        });
      }

      const created = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.create({
          data: payload,
          include: { amphoe: { select: { code: true, nameTh: true } } },
        });

        if (req.user.role === 'ENTREPRENEUR') {
          await tx.organizationUser.create({
            data: { organizationId: org.id, userId: req.user.id },
          });
        }

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'ORGANIZATION_CREATED',
          resourceType: 'Organization',
          resourceId: org.id,
          after: { name: org.name, amphoeCode: org.amphoeCode },
        });

        return org;
      });

      return res.status(201).json({ data: created });
    } catch (error) {
      return next(error);
    }
  }
);

organizationsRouter.patch(
  '/:organizationId',
  requireRoles('AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'SYSTEM_ADMIN'),
  validateBody(updateOrgSchema),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.organizationId);
      if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รหัสกิจการไม่ถูกต้อง' } });
      const payload = req.validatedBody;
      const access = organizationAccessWhere(req.user);
      const current = await prisma.organization.findFirst({ where: { id: id.data, ...access } });
      if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบกิจการในพื้นที่ที่มีสิทธิ์จัดการ' } });
      if (req.user.role === 'AMPHOE_OFFICER' && payload.amphoeCode && payload.amphoeCode !== req.user.amphoeCode) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'แก้ไขข้อมูลได้เฉพาะกิจการในอำเภอที่รับผิดชอบ' } });
      }
      if (payload.amphoeCode) {
        const area = await prisma.amphoe.findUnique({ where: { code: payload.amphoeCode }, select: { code: true, active: true } });
        if (!area?.active) return res.status(422).json({ error: { code: 'INVALID_AMPHOE', message: 'ไม่พบอำเภอที่เปิดใช้งานในระบบ' } });
      }
      const updated = await prisma.$transaction(async (tx) => {
        const row = await tx.organization.update({ where: { id: id.data }, data: payload, include: { amphoe: { select: { code: true, nameTh: true } } } });
        await recordAudit(tx, {
          actorId: req.user.id, action: 'ORGANIZATION_UPDATED', resourceType: 'Organization', resourceId: row.id,
          before: { name: current.name, amphoeCode: current.amphoeCode, active: current.active },
          after: { name: row.name, amphoeCode: row.amphoeCode, active: row.active },
        });
        return row;
      });
      return res.json({ data: updated });
    } catch (error) { return next(error); }
  },
);

module.exports = { organizationsRouter };
