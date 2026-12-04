const crypto = require('crypto');
const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { encrypt } = require('../lib/secret-store');
const { runRetentionCleanup } = require('../lib/retention');

const adminRouter = Router();

const settingsSchema = z.object({
  integrations: z.object({
    openAiApiKey: z.string().max(500).optional(),
    openAiModel: z.string().trim().min(2).max(100).optional(),
    resendApiKey: z.string().max(500).optional(),
    emailFrom: z.string().trim().max(200).optional(),
  }).optional(),
  templates: z.array(z.object({ key: z.string().regex(/^[a-z0-9_-]{2,80}$/), subject: z.string().trim().min(2).max(300), body: z.string().min(1).max(10000) })).max(20).optional(),
  forms: z.array(z.object({ serviceType: z.enum(['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS']), title: z.string().trim().min(2).max(200), fields: z.array(z.object({ key: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/), label: z.string().trim().min(1).max(160), type: z.enum(['text', 'textarea', 'checkbox']), required: z.boolean().default(false) })).max(40), active: z.boolean().default(true) })).max(4).optional(),
});

adminRouter.get('/settings', authenticate, requireRoles('SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const [integrations, templates, forms] = await Promise.all([
      prisma.systemIntegration.findMany({ select: { key: true, updatedAt: true } }),
      prisma.emailTemplate.findMany({ orderBy: { key: 'asc' } }),
      prisma.serviceFormDefinition.findMany({ orderBy: { serviceType: 'asc' } }),
    ]);
    return res.json({ data: {
      integrations: Object.fromEntries(['OPENAI_API_KEY', 'RESEND_API_KEY', 'OPENAI_MODEL', 'EMAIL_FROM'].map((key) => [key, { configured: integrations.some((item) => item.key === key), updatedAt: integrations.find((item) => item.key === key)?.updatedAt || null }])),
      templates, forms,
    } });
  } catch (error) { return next(error); }
});

adminRouter.get('/service-forms', authenticate, requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'), async (_req, res, next) => {
  try {
    const forms = await prisma.serviceFormDefinition.findMany({ where: { active: true }, orderBy: { serviceType: 'asc' } });
    return res.json({ data: forms });
  } catch (error) { return next(error); }
});

adminRouter.put('/settings', authenticate, requireRoles('SYSTEM_ADMIN'), validateBody(settingsSchema), async (req, res, next) => {
  try {
    const { integrations = {}, templates = [], forms = [] } = req.validatedBody;
    const secretValues = { OPENAI_API_KEY: integrations.openAiApiKey, RESEND_API_KEY: integrations.resendApiKey };
    const modelValues = { OPENAI_MODEL: integrations.openAiModel, EMAIL_FROM: integrations.emailFrom };
    const result = await prisma.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(secretValues)) if (value?.trim()) {
        const encrypted = encrypt(value.trim());
        await tx.systemIntegration.upsert({ where: { key }, create: { key, ...encrypted, updatedById: req.user.id }, update: { ...encrypted, updatedById: req.user.id } });
      }
      for (const [key, value] of Object.entries(modelValues)) if (value?.trim()) {
        const encrypted = encrypt(value.trim());
        await tx.systemIntegration.upsert({ where: { key }, create: { key, ...encrypted, updatedById: req.user.id }, update: { ...encrypted, updatedById: req.user.id } });
      }
      for (const template of templates) await tx.emailTemplate.upsert({ where: { key: template.key }, create: { ...template, updatedById: req.user.id }, update: { subject: template.subject, body: template.body, updatedById: req.user.id } });
      for (const form of forms) await tx.serviceFormDefinition.upsert({ where: { serviceType: form.serviceType }, create: { ...form, updatedById: req.user.id }, update: { title: form.title, fields: form.fields, active: form.active, updatedById: req.user.id } });
      await recordAudit(tx, { actorId: req.user.id, action: 'SYSTEM_SETTINGS_UPDATED', resourceType: 'SystemSettings', after: { integrationKeysUpdated: Object.entries({ ...secretValues, ...modelValues }).filter(([, value]) => value?.trim()).map(([key]) => key), templatesUpdated: templates.map((item) => item.key), formsUpdated: forms.map((item) => item.serviceType) } });
      return true;
    });
    return res.json({ data: { saved: result } });
  } catch (error) { return next(error); }
});

adminRouter.get(
  '/modules',
  authenticate,
  requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'CONTENT_EDITOR'),
  (_req, res) =>
    res.json({
      data: [
        { key: 'users', label: 'บัญชีและสิทธิ์', status: 'blueprint' },
        { key: 'service-catalog', label: 'บริการและ SLA', status: 'blueprint' },
        { key: 'landing-page', label: 'จัดการ Landing Page', status: 'blueprint' },
        { key: 'rag-sources', label: 'คลังความรู้ RAG', status: 'blueprint' },
        { key: 'ohk-integration', label: 'เชื่อมต่อ OHK Shop', status: 'contract-required' },
      ],
    })
);



const ragEditors = ['SYSTEM_ADMIN', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'CONTENT_EDITOR'];
const ragApprovers = ['SYSTEM_ADMIN', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'];
const knowledgeSourceSchema = z.object({
  title: z.string().trim().min(3).max(300),
  sourceUri: z.string().trim().url().max(2048).optional().or(z.literal('')),
  sourceType: z.string().trim().min(2).max(40).default('STAFF_SUBMISSION'),
  visibility: z.enum(['PUBLIC', 'STAFF']).default('STAFF'),
  amphoeCode: z.string().trim().max(10).nullable().optional(),
  content: z.string().trim().min(20).max(50000),
});
const knowledgeFetchSchema = z.object({ sourceUri: z.string().trim().url().max(2048) });

function decodeBasicEntities(value) {
  return value.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
}

function extractPageText(html) {
  const title = decodeBasicEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 300);
  const text = decodeBasicEntities(html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|footer|header|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|amp|lt|gt|quot);|&#39;|&apos;/gi, (entity) => decodeBasicEntities(entity))
    .replace(/[\t\f\v ]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()).slice(0, 50000);
  return { title, content: text };
}

async function readLimitedText(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      const error = new Error('SOURCE_TOO_LARGE');
      error.code = 'SOURCE_TOO_LARGE';
      throw error;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

adminRouter.post('/rag/fetch-preview', authenticate, requireRoles(...ragEditors), validateBody(knowledgeFetchSchema), async (req, res, next) => {
  try {
    const url = new URL(req.validatedBody.sourceUri);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || (hostname !== 'cdd.go.th' && !hostname.endsWith('.cdd.go.th')) || (url.port && url.port !== '443')) {
      return res.status(422).json({ error: { code: 'SOURCE_NOT_ALLOWED', message: 'ดึงข้อมูลได้เฉพาะเว็บไซต์ HTTPS ของกรมการพัฒนาชุมชน (*.cdd.go.th)' } });
    }
    const response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(12000),
      headers: { Accept: 'text/html,text/plain,application/xhtml+xml', 'User-Agent': 'OTOP-OSS-KnowledgeImporter/1.0' },
    });
    if (response.status >= 300 && response.status < 400) return res.status(422).json({ error: { code: 'SOURCE_REDIRECT', message: 'เว็บต้นทางเปลี่ยนเส้นทาง กรุณาใช้ลิงก์ปลายทางบนโดเมน cdd.go.th โดยตรง' } });
    if (!response.ok) return res.status(502).json({ error: { code: 'SOURCE_UNAVAILABLE', message: `เว็บต้นทางตอบกลับ ${response.status}` } });
    const contentType = response.headers.get('content-type') || '';
    if (!/text\/html|text\/plain|application\/xhtml\+xml/i.test(contentType)) return res.status(415).json({ error: { code: 'UNSUPPORTED_SOURCE_TYPE', message: 'รองรับเฉพาะหน้าเว็บ HTML หรือข้อความ' } });
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > 2_000_000) return res.status(413).json({ error: { code: 'SOURCE_TOO_LARGE', message: 'หน้าเว็บมีขนาดใหญ่เกินกำหนด' } });
    let html;
    try { html = await readLimitedText(response, 2_000_000); }
    catch (error) {
      if (error.code === 'SOURCE_TOO_LARGE') return res.status(413).json({ error: { code: 'SOURCE_TOO_LARGE', message: 'หน้าเว็บมีขนาดใหญ่เกินกำหนด' } });
      throw error;
    }
    const extracted = contentType.includes('text/plain') ? { title: url.pathname.split('/').filter(Boolean).pop() || hostname, content: html.slice(0, 50000).trim() } : extractPageText(html);
    if (extracted.content.length < 20) return res.status(422).json({ error: { code: 'SOURCE_EMPTY', message: 'ไม่พบเนื้อหาที่นำมาทบทวนได้จากหน้าเว็บนี้' } });
    return res.json({ data: { sourceUri: url.toString(), title: extracted.title || hostname, content: extracted.content, requiresReview: true } });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return res.status(504).json({ error: { code: 'SOURCE_TIMEOUT', message: 'ดึงหน้าเว็บใช้เวลานานเกินไป กรุณาลองใหม่' } });
    return next(error);
  }
});

function splitKnowledgeContent(content, maxLength = 1600) {
  const paragraphs = content.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const paragraph of paragraphs) {
    let remaining = paragraph;
    while (remaining.length > maxLength) {
      const cut = remaining.lastIndexOf(' ', maxLength);
      const length = cut > maxLength * 0.55 ? cut : maxLength;
      const piece = remaining.slice(0, length).trim();
      if (piece) chunks.push(piece);
      remaining = remaining.slice(length).trim();
    }
    if (current && current.length + paragraph.length + 2 > maxLength) {
      chunks.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${remaining}` : remaining;
  }
  if (current) chunks.push(current);
  return chunks;
}

adminRouter.get('/rag/documents', authenticate, requireRoles(...ragEditors), async (_req, res, next) => {
  try {
    const documents = await prisma.ragDocument.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { _count: { select: { chunks: true } } },
    });
    return res.json({ data: documents });
  } catch (error) { return next(error); }
});

adminRouter.post('/rag/documents', authenticate, requireRoles(...ragEditors), validateBody(knowledgeSourceSchema), async (req, res, next) => {
  try {
    const { title, sourceUri, sourceType, visibility, amphoeCode, content } = req.validatedBody;
    if (amphoeCode) {
      const area = await prisma.amphoe.findUnique({ where: { code: amphoeCode }, select: { code: true } });
      if (!area) return res.status(422).json({ error: { code: 'INVALID_AMPHOE', message: 'ไม่พบรหัสอำเภอนี้ในจังหวัดกาฬสินธุ์' } });
    }
    const checksum = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
    const chunks = splitKnowledgeContent(content);
    const document = await prisma.$transaction(async (tx) => {
      const created = await tx.ragDocument.create({
        data: {
          title, sourceUri: sourceUri || null, sourceType, visibility, amphoeCode: amphoeCode || null,
          checksum, ingestStatus: 'PENDING',
          chunks: { create: chunks.map((chunk, chunkIndex) => ({ chunkIndex, content: chunk })) },
        },
        include: { _count: { select: { chunks: true } } },
      });
      await recordAudit(tx, {
        actorId: req.user.id,
        action: 'RAG_DOCUMENT_SUBMITTED',
        resourceType: 'RagDocument',
        resourceId: created.id,
        after: { title, visibility, amphoeCode: amphoeCode || null, chunkCount: chunks.length },
      });
      return created;
    });
    return res.status(201).json({ data: document });
  } catch (error) { return next(error); }
});

adminRouter.post('/rag/documents/:documentId/approve', authenticate, requireRoles(...ragApprovers), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.documentId);
    if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ documentId ไม่ถูกต้อง' } });
    const current = await prisma.ragDocument.findUnique({ where: { id: id.data } });
    if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบเอกสารในคลังความรู้' } });
    const approved = await prisma.$transaction(async (tx) => {
      const row = await tx.ragDocument.update({ where: { id: current.id }, data: { ingestStatus: 'INDEXED', approvedById: req.user.id, indexedAt: new Date() } });
      await recordAudit(tx, { actorId: req.user.id, action: 'RAG_DOCUMENT_APPROVED', resourceType: 'RagDocument', resourceId: row.id, after: { visibility: row.visibility, amphoeCode: row.amphoeCode } });
      return row;
    });
    return res.json({ data: approved });
  } catch (error) { return next(error); }
});

adminRouter.post('/rag/documents/:documentId/reject', authenticate, requireRoles(...ragApprovers), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.documentId);
    if (!id.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ documentId ไม่ถูกต้อง' } });
    const current = await prisma.ragDocument.findUnique({ where: { id: id.data } });
    if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบเอกสารในคลังความรู้' } });
    const rejected = await prisma.$transaction(async (tx) => {
      const row = await tx.ragDocument.update({ where: { id: current.id }, data: { ingestStatus: 'REJECTED', approvedById: req.user.id, indexedAt: null } });
      await recordAudit(tx, { actorId: req.user.id, action: 'RAG_DOCUMENT_REJECTED', resourceType: 'RagDocument', resourceId: row.id });
      return row;
    });
    return res.json({ data: rejected });
  } catch (error) { return next(error); }
});

adminRouter.post('/maintenance/retention', authenticate, requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.body?.retentionDays || process.env.PDPA_RETENTION_DAYS || 30)));
    const result = await runRetentionCleanup({ retentionDays: days });
    await recordAudit(prisma, {
      actorId: req.user.id,
      action: 'PDPA_RETENTION_CLEANUP',
      resourceType: 'SystemMaintenance',
      after: result,
    });
    return res.json({ data: result });
  } catch (error) { return next(error); }
});

module.exports = { adminRouter };
