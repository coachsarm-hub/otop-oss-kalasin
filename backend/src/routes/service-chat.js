const crypto = require('node:crypto');
const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { parseCookies, authenticate, requireRoles } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { queryKnowledgeBase } = require('../services/rag-retriever');

const serviceChatRouter = Router();
const SESSION_COOKIE = 'otop_service_chat';
const SESSION_DAYS = 30;
const startLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

const startSchema = z.discriminatedUnion('identityType', [
  z.object({
    identityType: z.literal('ENTREPRENEUR'),
    registrationRef: z.string().trim().min(3).max(120),
    displayName: z.string().trim().min(2).max(120),
    serviceType: z.enum(['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS']).optional(),
    consent: z.literal(true),
    humanConfirmed: z.literal(true),
  }),
  z.object({
    identityType: z.literal('GENERAL'),
    amphoeCode: z.string().trim().min(4).max(10),
    displayName: z.string().trim().min(2).max(120),
    phone: z.string().trim().regex(/^[0-9+()\-\s]{8,24}$/),
    serviceType: z.enum(['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS']).optional(),
    consent: z.literal(true),
    humanConfirmed: z.literal(true),
  }),
]);
const messageSchema = z.object({ content: z.string().trim().min(2).max(500) });
const reportSchema = z.object({
  outcome: z.enum(['SERVED', 'FOLLOW_UP', 'REFERRED', 'PENDING']),
  actionFlags: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  formData: z.record(z.union([z.string().max(2000), z.boolean()])).default({}),
  notes: z.string().trim().min(3).max(2000),
});
const adminSessionQuerySchema = z.object({
  from: z.string().datetime().optional(), to: z.string().datetime().optional(),
  serviceType: z.enum(['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

serviceChatRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

serviceChatRouter.get('/admin/sessions', authenticate, requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'), async (req, res, next) => {
  try {
    const parsedQuery = adminSessionQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'ตัวกรองรายงานไม่ถูกต้อง' } });
    const query = parsedQuery.data;
    if (req.user.role === 'AMPHOE_OFFICER' && !req.user.amphoeCode) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'บัญชีนี้ยังไม่ได้กำหนดอำเภอรับผิดชอบ' } });
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) return res.status(422).json({ error: { code: 'INVALID_DATE_RANGE', message: 'วันเริ่มต้นต้องไม่อยู่หลังวันสิ้นสุด' } });
    const sessions = await prisma.serviceChatSession.findMany({
      where: {
        ...(req.user.role === 'AMPHOE_OFFICER' ? { amphoeCode: req.user.amphoeCode } : {}),
        ...(query.serviceType ? { serviceType: query.serviceType } : {}),
        ...(query.from || query.to ? { createdAt: { ...(query.from ? { gte: new Date(query.from) } : {}), ...(query.to ? { lte: new Date(query.to) } : {}) } } : {}),
      },
      orderBy: { createdAt: 'desc' }, take: query.limit,
      select: {
        id: true, identityType: true, displayName: true, phone: true, amphoeCode: true, serviceType: true, organizationId: true, createdAt: true,
        organization: { select: { name: true } }, _count: { select: { messages: true } },
        reports: { orderBy: { createdAt: 'desc' }, take: 1, include: { actor: { select: { displayName: true } } } },
      },
    });
    const data = sessions.map(({ _count, ...session }) => ({ ...session, messageCount: _count.messages }));
    return res.json({ data });
  } catch (error) { return next(error); }
});

serviceChatRouter.get('/admin/sessions/:sessionId/messages', authenticate, requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.sessionId);
    if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รหัสประวัติบริการไม่ถูกต้อง' } });
    const session = await prisma.serviceChatSession.findUnique({
      where: { id: id.data },
      select: { id: true, amphoeCode: true, displayName: true, identityType: true },
    });
    if (!session) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบประวัติการใช้บริการ' } });
    if (req.user.role === 'AMPHOE_OFFICER' && session.amphoeCode !== req.user.amphoeCode) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบประวัติการใช้บริการในพื้นที่ของคุณ' } });
    }
    const messages = await prisma.serviceChatMessage.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, sender: true, content: true, citations: true, createdAt: true },
    });
    return res.json({ data: messages.map((m) => ({ id: m.id, role: m.sender === 'USER' ? 'user' : 'assistant', content: m.content, citations: m.citations, createdAt: m.createdAt })) });
  } catch (error) { return next(error); }
});

serviceChatRouter.post('/admin/sessions/:sessionId/reports', authenticate, requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'), validateBody(reportSchema), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.sessionId);
    if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รหัสประวัติบริการไม่ถูกต้อง' } });
    const session = await prisma.serviceChatSession.findUnique({ where: { id: id.data }, select: { id: true, amphoeCode: true, serviceType: true } });
    if (!session) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบประวัติการใช้บริการ' } });
    if (req.user.role === 'AMPHOE_OFFICER' && session.amphoeCode !== req.user.amphoeCode) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบประวัติการใช้บริการในพื้นที่ของคุณ' } });
    const report = await prisma.$transaction(async (tx) => {
      const created = await tx.serviceReport.create({ data: {
        sessionId: session.id, actorId: req.user.id, amphoeCode: session.amphoeCode,
        serviceType: session.serviceType, ...req.validatedBody,
      }, include: { actor: { select: { displayName: true } } } });
      await recordAudit(tx, { actorId: req.user.id, action: 'SERVICE_REPORT_CREATED', resourceType: 'ServiceChatSession', resourceId: session.id, after: { outcome: created.outcome, actionFlags: created.actionFlags } });
      return created;
    });
    return res.status(201).json({ data: report });
  } catch (error) { return next(error); }
});

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getSessionToken(req) {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE];
}

async function findActiveSession(req) {
  const token = getSessionToken(req);
  if (!token || token.length < 40) return null;
  return prisma.serviceChatSession.findFirst({
    where: { sessionTokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    include: { organization: { select: { id: true, name: true, amphoeCode: true, amphoe: { select: { nameTh: true } } } } },
  });
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/api/v1/service-chat',
  });
}

serviceChatRouter.post('/session', startLimiter, validateBody(startSchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    let sessionData;
    if (body.identityType === 'ENTREPRENEUR') {
      const normalizedRef = body.registrationRef.normalize('NFKC').replace(/\s+/g, '');
      const organization = await prisma.organization.findFirst({
        where: {
          active: true,
          amphoe: { active: true },
          OR: [
            { otopRegistrationRef: normalizedRef },
            { otopRegistrationRef: { equals: body.registrationRef.trim(), mode: 'insensitive' } },
          ],
        },
        select: { id: true, amphoeCode: true, active: true },
      });
      if (!organization) {
        const activeCount = await prisma.organization.count({ where: { active: true } });
        if (activeCount === 0) {
          return res.status(404).json({
            error: {
              code: 'ORGANIZATIONS_NOT_SEEDED',
              message: 'ระบบยังไม่มีข้อมูลผู้ประกอบการในฐานข้อมูล กรุณานำเข้าข้อมูลผ่าน /admin/import หรือสลับไปใช้แบบบุคคลทั่วไป',
            },
          });
        }
        return res.status(404).json({ error: { code: 'ORGANIZATION_NOT_FOUND', message: 'ไม่พบกิจการจากเลขทะเบียนนี้ กรุณาตรวจสอบเลขทะเบียนหรือติดต่อเจ้าหน้าที่' } });
      }
      sessionData = {
        identityType: 'ENTREPRENEUR', displayName: body.displayName.replace(/\s+/g, ' ').trim(),
        phone: null, amphoeCode: organization.amphoeCode,
        organizationId: organization.id, serviceType: body.serviceType || null, consentedAt: new Date(),
      };
    } else {
      const amphoe = await prisma.amphoe.findFirst({ where: { code: body.amphoeCode, active: true }, select: { code: true } });
      if (!amphoe) return res.status(422).json({ error: { code: 'INVALID_AMPHOE', message: 'กรุณาเลือกอำเภอในจังหวัดกาฬสินธุ์' } });
      sessionData = {
        identityType: 'GENERAL', displayName: body.displayName.replace(/\s+/g, ' ').trim(),
        phone: body.phone.trim(), amphoeCode: amphoe.code, organizationId: null, serviceType: body.serviceType || null, consentedAt: new Date(),
      };
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.serviceChatSession.create({
        data: { ...sessionData, sessionTokenHash: hashToken(token), expiresAt },
        include: { organization: { select: { id: true, name: true, amphoeCode: true, amphoe: { select: { nameTh: true } } } } },
      });
      await recordAudit(tx, {
        actorId: null, action: 'SERVICE_CHAT_SESSION_CREATED', resourceType: 'ServiceChatSession', resourceId: created.id,
        after: { identityType: created.identityType, amphoeCode: created.amphoeCode, organizationId: created.organizationId, serviceType: created.serviceType, consentedAt: created.consentedAt.toISOString() },
      });
      return created;
    });
    setSessionCookie(res, token);
    return res.status(201).json({ data: { id: session.id, identityType: session.identityType, displayName: session.displayName, amphoeCode: session.amphoeCode, serviceType: session.serviceType, organization: session.organization, expiresAt: session.expiresAt } });
  } catch (error) { return next(error); }
});

serviceChatRouter.get('/session', async (req, res, next) => {
  try {
    const session = await findActiveSession(req);
    if (!session) return res.status(401).json({ error: { code: 'CHAT_SESSION_EXPIRED', message: 'ไม่พบเซสชันสนทนา กรุณาเริ่มต้นใหม่' } });
    const recentMessages = await prisma.serviceChatMessage.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    const messages = recentMessages.reverse();
    return res.json({ data: { id: session.id, identityType: session.identityType, displayName: session.displayName, amphoeCode: session.amphoeCode, serviceType: session.serviceType, organization: session.organization, expiresAt: session.expiresAt, messages } });
  } catch (error) { return next(error); }
});

serviceChatRouter.post('/messages', validateBody(messageSchema), async (req, res, next) => {
  try {
    const session = await findActiveSession(req);
    if (!session) return res.status(401).json({ error: { code: 'CHAT_SESSION_EXPIRED', message: 'เซสชันหมดอายุ กรุณาเริ่มต้นใหม่' } });
    const existingCount = await prisma.serviceChatMessage.count({ where: { sessionId: session.id } });
    if (existingCount >= 500) return res.status(429).json({ error: { code: 'CHAT_LIMIT_REACHED', message: 'ห้องสนทนานี้ครบจำนวนข้อความแล้ว กรุณาเริ่มห้องใหม่' } });
    const userMessage = await prisma.serviceChatMessage.create({ data: { sessionId: session.id, role: 'user', content: req.validatedBody.content } });

    let answer;
    try {
      answer = await queryKnowledgeBase({
        query: req.validatedBody.content,
        requestedAudience: 'PUBLIC',
        amphoeCode: session.amphoeCode,
        user: null,
      });
    } catch {
      answer = { answer: 'ขออภัย ขณะนี้ผู้ช่วยไม่สามารถตอบได้ กรุณาลองอีกครั้ง หรือติดต่อสำนักงานพัฒนาชุมชนอำเภอ', citations: [] };
    }
    const assistantMessage = await prisma.serviceChatMessage.create({
      data: {
        sessionId: session.id, role: 'assistant', content: answer.answer,
        citations: answer.citations?.length ? answer.citations : undefined,
      },
    });
    return res.status(201).json({ data: { userMessage, assistantMessage } });
  } catch (error) { return next(error); }
});

serviceChatRouter.delete('/session', async (req, res, next) => {
  try {
    const session = await findActiveSession(req);
    if (session) {
      await recordAudit(prisma, { action: 'SERVICE_CHAT_SESSION_ENDED', resourceType: 'ServiceChatSession', resourceId: session.id, after: { identityType: session.identityType } });
    }
    res.clearCookie(SESSION_COOKIE, { path: '/api/v1/service-chat' });
    return res.json({ data: { ended: true } });
  } catch (error) { return next(error); }
});

module.exports = { serviceChatRouter, hashToken };
