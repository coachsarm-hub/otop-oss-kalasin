const crypto = require('crypto');
const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const adminRouter = Router();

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

module.exports = { adminRouter };
