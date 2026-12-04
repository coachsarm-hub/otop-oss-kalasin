const crypto = require('node:crypto');
const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { parseCookies } = require('../middleware/auth');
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

serviceChatRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeRegisteredName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('th-TH');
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
      const organization = await prisma.organization.findFirst({
        where: { otopRegistrationRef: body.registrationRef, active: true, amphoe: { active: true } },
        include: { amphoe: { select: { code: true, nameTh: true } } },
      });
      const enteredName = normalizeRegisteredName(body.displayName);
      const registeredName = normalizeRegisteredName(organization?.contactName);
      if (!organization || !registeredName || enteredName !== registeredName) {
        return res.status(401).json({ error: { code: 'IDENTITY_NOT_MATCHED', message: 'เลขทะเบียนหรือชื่อผู้ประกอบการไม่ตรงกับข้อมูลที่ลงทะเบียน กรุณาตรวจสอบ หรือติดต่อเจ้าหน้าที่' } });
      }
      sessionData = {
        identityType: 'ENTREPRENEUR', displayName: organization.contactName,
        phone: organization.contactPhone || null, amphoeCode: organization.amphoeCode,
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

module.exports = { serviceChatRouter, hashToken, normalizeRegisteredName };
