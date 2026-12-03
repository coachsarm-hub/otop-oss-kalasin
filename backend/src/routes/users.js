const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { hashPassword } = require('../lib/password');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateBody, validateQuery } = require('../middleware/validate');

const usersRouter = Router();
usersRouter.use(authenticate);
usersRouter.use(requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'));

const ROLES = ['ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'SYSTEM_ADMIN', 'CONTENT_EDITOR'];

const listQuerySchema = z.object({
  role: z.enum(ROLES).optional(),
  amphoeCode: z.string().max(10).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createUserSchema = z.object({
  email: z.string().trim().email(),
  displayName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(200),
  role: z.enum(ROLES),
  amphoeCode: z.string().trim().max(10).optional(),
});

const CENTRAL_OFFICER_CREATABLE_ROLES = new Set([
  'ENTREPRENEUR',
  'AMPHOE_OFFICER',
  'PROVINCE_OFFICER',
  'CONTENT_EDITOR',
]);

const grantSchema = z.object({
  permission: z.string().trim().min(2).max(100),
  scopeType: z.enum(['GLOBAL', 'PROVINCE', 'AMPHOE', 'ORGANIZATION']),
  scopeCode: z.string().trim().max(50).optional(),
  expiresAt: z.string().datetime().optional(),
});

usersRouter.get('/', validateQuery(listQuerySchema), async (req, res, next) => {
  try {
    const { role, amphoeCode, limit } = req.validatedQuery;
    const where = {
      ...(role ? { role } : {}),
      ...(amphoeCode ? { amphoeCode } : {}),
    };
    if (req.user.role === 'PROVINCE_OFFICER') {
      where.role = where.role || { in: ['ENTREPRENEUR', 'AMPHOE_OFFICER'] };
    }

    const users = await prisma.user.findMany({
      where,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true, createdAt: true },
    });
    return res.json({ data: users });
  } catch (error) {
    return next(error);
  }
});

usersRouter.post('/', requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER'), validateBody(createUserSchema), async (req, res, next) => {
  try {
    const { email, displayName, password, role, amphoeCode } = req.validatedBody;
    if (req.user.role === 'CENTRAL_OFFICER' && !CENTRAL_OFFICER_CREATABLE_ROLES.has(role)) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'เจ้าหน้าที่ส่วนกลางไม่มีสิทธิ์สร้างบัญชีบทบาทนี้' } });
    }
    if (role === 'AMPHOE_OFFICER' && !amphoeCode) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'เจ้าหน้าที่อำเภอต้องระบุ amphoeCode' } });
    }

    const passwordHash = await hashPassword(password);
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: email.toLowerCase(), displayName, passwordHash, role, amphoeCode: amphoeCode || null },
        select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true, createdAt: true },
      });

      await recordAudit(tx, {
        actorId: req.user.id,
        action: 'USER_CREATED',
        resourceType: 'User',
        resourceId: user.id,
        after: { email: user.email, role: user.role, amphoeCode: user.amphoeCode },
      });

      return user;
    });

    return res.status(201).json({ data: created });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'อีเมลนี้ถูกใช้งานแล้ว' } });
    }
    return next(error);
  }
});

usersRouter.post('/:userId/grants', requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER'), validateBody(grantSchema), async (req, res, next) => {
  try {
    const userIdCheck = z.string().uuid().safeParse(req.params.userId);
    if (!userIdCheck.success) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ userId ไม่ถูกต้อง' } });
    }

    const { permission, scopeType, scopeCode, expiresAt } = req.validatedBody;
    const grant = await prisma.$transaction(async (tx) => {
      const created = await tx.userRoleGrant.create({
        data: {
          userId: userIdCheck.data,
          permission,
          scopeType,
          scopeCode: scopeCode || null,
          grantedBy: req.user.id,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
        },
      });

      await recordAudit(tx, {
        actorId: req.user.id,
        action: 'USER_ROLE_GRANTED',
        resourceType: 'UserRoleGrant',
        resourceId: created.id,
        after: { userId: userIdCheck.data, permission, scopeType, scopeCode: scopeCode || null },
      });

      return created;
    });

    return res.status(201).json({ data: grant });
  } catch (error) {
    return next(error);
  }
});

module.exports = { usersRouter };
