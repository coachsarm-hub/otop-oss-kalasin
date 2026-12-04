const { Router } = require('express');
const { z } = require('zod');
const crypto = require('crypto');
const { prisma } = require('../lib/prisma');
const { hashPassword } = require('../lib/password');
const { recordAudit } = require('../lib/audit');
const { enqueuePersistent } = require('../lib/queue');
const { resolveAppOrigin } = require('../lib/mailer');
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

const invitationSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(2).max(160).optional(),
  role: z.enum(['ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'CONTENT_EDITOR', 'SYSTEM_ADMIN']).optional(),
  amphoeCode: z.string().trim().max(10).optional(),
  resetExisting: z.boolean().default(false),
}).superRefine((value, context) => {
  if (!value.resetExisting && (!value.displayName || !value.role)) context.addIssue({ code: 'custom', message: 'กรุณาระบุชื่อและบทบาทสำหรับบัญชีใหม่' });
});
const bulkInvitationSchema = z.object({
  invitations: z.array(z.object({ email: z.string().trim().email().max(254), displayName: z.string().trim().min(2).max(160), amphoeCode: z.string().trim().max(10) })).min(1).max(100),
}).superRefine((value, context) => {
  const emails = value.invitations.map((item) => item.email.toLowerCase());
  if (new Set(emails).size !== emails.length) context.addIssue({ code: 'custom', message: 'พบอีเมลซ้ำในรายการนำเข้า' });
  const areas = value.invitations.map((item) => item.amphoeCode);
  if (areas.some((area) => !area)) context.addIssue({ code: 'custom', message: 'เจ้าหน้าที่ทุกคนต้องมีอำเภอ' });
});

usersRouter.post('/invitations/bulk', requireRoles('SYSTEM_ADMIN'), validateBody(bulkInvitationSchema), async (req, res, next) => {
  try {
    const inputs = req.validatedBody.invitations.map((item) => ({ ...item, email: item.email.toLowerCase() }));
    const areaCodes = [...new Set(inputs.map((item) => item.amphoeCode))];
    const areas = await prisma.amphoe.findMany({ where: { code: { in: areaCodes }, active: true }, select: { code: true } });
    if (areas.length !== areaCodes.length) return res.status(422).json({ error: { code: 'INVALID_AMPHOE', message: 'มีอำเภอที่ไม่ถูกต้องหรือปิดใช้งาน' } });
    const existing = await prisma.user.findMany({ where: { email: { in: inputs.map((item) => item.email) } }, select: { email: true } });
    if (existing.length) return res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: `มีอีเมลในระบบแล้ว: ${existing.map((item) => item.email).join(', ')}` } });
    const records = inputs.map((item) => {
      const token = crypto.randomBytes(32).toString('base64url');
      return { ...item, token, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) };
    });
    await prisma.$transaction(async (tx) => {
      const created = [];
      const appOrigin = resolveAppOrigin();
      for (const item of records) {
        await tx.userInvitation.updateMany({ where: { email: item.email, usedAt: null }, data: { usedAt: new Date() } });
        const invite = await tx.userInvitation.create({ data: { email: item.email, displayName: item.displayName, role: 'AMPHOE_OFFICER', amphoeCode: item.amphoeCode, tokenHash: item.tokenHash, expiresAt: item.expiresAt, createdById: req.user.id } });
        await enqueuePersistent({
          dedupeKey: `user-invite:${invite.id}`,
          channel: 'EMAIL',
          subject: 'คำเชิญเปิดใช้งานบัญชีเจ้าหน้าที่ OTOP OSS จังหวัดกาฬสินธุ์',
          payload: {
            to: item.email,
            templateKey: 'staff_invitation',
            fallbackBody: 'เรียน {{displayName}}\n\nกรุณาตั้งรหัสผ่านเพื่อเปิดใช้งานบัญชีเจ้าหน้าที่ OTOP OSS ผ่านลิงก์ด้านล่าง (หมดอายุภายใน 24 ชั่วโมง):\n{{inviteUrl}}',
            variables: {
              displayName: item.displayName,
              role: 'AMPHOE_OFFICER',
              amphoeCode: item.amphoeCode,
              inviteUrl: `${appOrigin}/invite/${item.token}`,
            },
          },
        }, tx);
        created.push(invite);
      }
      await recordAudit(tx, { actorId: req.user.id, action: 'USER_INVITATIONS_BULK_CREATED', resourceType: 'UserInvitation', after: { count: created.length, role: 'AMPHOE_OFFICER', amphoeCodes: areaCodes } });
    });
    return res.status(201).json({ data: records.map(({ token, tokenHash, ...item }) => ({ ...item, activationToken: token })) });
  } catch (error) { return next(error); }
});

usersRouter.post('/invitations', requireRoles('SYSTEM_ADMIN'), validateBody(invitationSchema), async (req, res, next) => {
  try {
    let { email, displayName, role, amphoeCode } = req.validatedBody;
    const { resetExisting } = req.validatedBody;
    const normalizedEmail = email.toLowerCase();
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true, displayName: true, role: true, amphoeCode: true } });
    if (resetExisting && !existingUser) return res.status(404).json({ error: { code: 'USER_NOT_FOUND', message: 'ไม่พบบัญชีนี้สำหรับตั้งรหัสผ่านใหม่' } });
    if (!resetExisting && existingUser) return res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'อีเมลนี้มีบัญชีอยู่แล้ว หากต้องการตั้งรหัสผ่านใหม่ให้เลือกคำเชิญสำหรับบัญชีเดิม' } });
    if (resetExisting && existingUser) {
      displayName = existingUser.displayName; role = existingUser.role; amphoeCode = existingUser.amphoeCode || undefined;
    }
    if (role === 'AMPHOE_OFFICER' && !amphoeCode) {
      return res.status(422).json({ error: { code: 'AMPHOE_REQUIRED', message: 'กรุณาเลือกอำเภอสำหรับเจ้าหน้าที่อำเภอ' } });
    }
    if (role !== 'AMPHOE_OFFICER' && amphoeCode) {
      return res.status(422).json({ error: { code: 'AMPHOE_NOT_ALLOWED', message: 'บทบาทนี้ไม่ต้องผูกกับอำเภอ' } });
    }
    if (amphoeCode) {
      const area = await prisma.amphoe.findUnique({ where: { code: amphoeCode }, select: { active: true } });
      if (!area?.active) return res.status(422).json({ error: { code: 'INVALID_AMPHOE', message: 'ไม่พบอำเภอที่เปิดใช้งาน' } });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const invitation = await prisma.$transaction(async (tx) => {
      await tx.userInvitation.updateMany({ where: { email: normalizedEmail, usedAt: null }, data: { usedAt: new Date() } });
      const created = await tx.userInvitation.create({ data: {
        email: normalizedEmail, displayName, role, amphoeCode: amphoeCode || null,
        isPasswordReset: resetExisting, tokenHash, expiresAt, createdById: req.user.id,
      } });
      const appOrigin = resolveAppOrigin();
      await enqueuePersistent({
        dedupeKey: `user-invite:${created.id}`,
        channel: 'EMAIL',
        subject: resetExisting ? 'ลิงก์ตั้งรหัสผ่านใหม่ OTOP OSS จังหวัดกาฬสินธุ์' : 'คำเชิญเปิดใช้งานบัญชี OTOP OSS จังหวัดกาฬสินธุ์',
        payload: {
          to: normalizedEmail,
          templateKey: resetExisting ? 'password_reset' : 'staff_invitation',
          fallbackBody: resetExisting
            ? 'เรียน {{displayName}}\n\nระบบได้รับคำขอตั้งรหัสผ่านใหม่ กรุณาดำเนินการผ่านลิงก์ด้านล่าง (หมดอายุภายใน 24 ชั่วโมง):\n{{inviteUrl}}'
            : 'เรียน {{displayName}}\n\nกรุณาตั้งรหัสผ่านเพื่อเปิดใช้งานบัญชี OTOP OSS ผ่านลิงก์ด้านล่าง (หมดอายุภายใน 24 ชั่วโมง):\n{{inviteUrl}}',
          variables: {
            displayName,
            role,
            amphoeCode: amphoeCode || '',
            inviteUrl: `${appOrigin}/invite/${token}`,
          },
        },
      }, tx);
      await recordAudit(tx, {
        actorId: req.user.id, action: 'USER_INVITATION_CREATED', resourceType: 'UserInvitation', resourceId: created.id,
        after: { role, amphoeCode: amphoeCode || null },
      });
      return created;
    });
    return res.status(201).json({ data: {
      id: invitation.id, email: invitation.email, displayName: invitation.displayName,
      role: invitation.role, amphoeCode: invitation.amphoeCode, expiresAt: invitation.expiresAt,
      isPasswordReset: invitation.isPasswordReset, activationToken: token,
    } });
  } catch (error) { return next(error); }
});

usersRouter.get('/invitations', requireRoles('SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const invitations = await prisma.userInvitation.findMany({
      orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, isPasswordReset: true, expiresAt: true, usedAt: true, createdAt: true },
    });
    return res.json({ data: invitations });
  } catch (error) { return next(error); }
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

const updateUserSchema = z.object({
  active: z.boolean().optional(),
  role: z.enum(ROLES).optional(),
  amphoeCode: z.string().trim().max(10).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'กรุณาระบุข้อมูลที่ต้องการแก้ไข' });

usersRouter.patch('/:userId', requireRoles('SYSTEM_ADMIN'), validateBody(updateUserSchema), async (req, res, next) => {
  try {
    const userIdCheck = z.string().uuid().safeParse(req.params.userId);
    if (!userIdCheck.success) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ userId ไม่ถูกต้อง' } });
    }
    const existing = await prisma.user.findUnique({
      where: { id: userIdCheck.data },
      select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true },
    });
    if (!existing) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบบัญชีผู้ใช้' } });
    }
    if (existing.id === req.user.id && req.validatedBody.active === false) {
      return res.status(422).json({ error: { code: 'SELF_DEACTIVATION_FORBIDDEN', message: 'ไม่สามารถปิดใช้งานบัญชีของตนเองได้' } });
    }
    const nextRole = req.validatedBody.role ?? existing.role;
    const nextAmphoe = req.validatedBody.amphoeCode !== undefined ? req.validatedBody.amphoeCode : existing.amphoeCode;
    if (nextRole === 'AMPHOE_OFFICER' && !nextAmphoe) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'เจ้าหน้าที่อำเภอต้องระบุอำเภอรับผิดชอบ' } });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: existing.id },
        data: {
          ...(req.validatedBody.active !== undefined ? { active: req.validatedBody.active } : {}),
          ...(req.validatedBody.role !== undefined ? { role: req.validatedBody.role } : {}),
          ...(req.validatedBody.amphoeCode !== undefined ? { amphoeCode: req.validatedBody.amphoeCode || null } : {}),
        },
        select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true, createdAt: true },
      });
      await recordAudit(tx, {
        actorId: req.user.id,
        action: 'USER_UPDATED',
        resourceType: 'User',
        resourceId: user.id,
        before: { active: existing.active, role: existing.role, amphoeCode: existing.amphoeCode },
        after: { active: user.active, role: user.role, amphoeCode: user.amphoeCode },
      });
      return user;
    });
    return res.json({ data: updated });
  } catch (error) {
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
