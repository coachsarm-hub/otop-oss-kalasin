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
