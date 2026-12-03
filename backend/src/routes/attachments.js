const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { Router } = express;
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, buildRequestScope } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const attachmentsRouter = Router();
attachmentsRouter.use(authenticate);

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const STORAGE_DIR = path.resolve(process.env.OBJECT_STORAGE_DIR || path.join(process.cwd(), 'storage'));
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const EXT_BY_MIME = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const createAttachmentSchema = z.object({
  serviceRequestId: z.string().uuid(),
  originalName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().refine((val) => ALLOWED_MIME_TYPES.has(val), {
    message: 'รองรับเฉพาะไฟล์ PDF, JPEG, PNG และ WebP เท่านั้น',
  }),
  sizeBytes: z.number().int().positive().max(MAX_FILE_BYTES),
});

attachmentsRouter.post('/', validateBody(createAttachmentSchema), async (req, res, next) => {
  try {
    const { serviceRequestId, originalName, contentType, sizeBytes } = req.validatedBody;
    const request = await prisma.serviceRequest.findFirst({
      where: { AND: [{ id: serviceRequestId }, buildRequestScope(req.user)] },
      select: { id: true },
    });

    if (!request) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'ไม่พบคำขอหรือไม่มีสิทธิ์แนบไฟล์ในคำขอนี้' },
      });
    }

    const safeExt = EXT_BY_MIME[contentType] || path.extname(originalName).slice(0, 10) || '';
    const objectKey = `requests/${serviceRequestId}/${crypto.randomUUID()}${safeExt}`;

    const created = await prisma.$transaction(async (tx) => {
      const attachment = await tx.attachment.create({
        data: {
          serviceRequestId,
          objectKey,
          originalName,
          contentType,
          sizeBytes: BigInt(sizeBytes),
          scanStatus: 'PENDING',
        },
      });

      await tx.serviceEvent.create({
        data: {
          serviceRequestId,
          actorId: req.user.id,
          type: 'EVIDENCE_ADDED',
          note: `เพิ่มหลักฐาน: ${originalName}`,
          metadata: { attachmentId: attachment.id, contentType },
        },
      });

      await recordAudit(tx, {
        actorId: req.user.id,
        action: 'ATTACHMENT_REGISTERED',
        resourceType: 'Attachment',
        resourceId: attachment.id,
        requestId: serviceRequestId,
        after: { originalName, contentType, sizeBytes },
      });

      return attachment;
    });

    return res.status(201).json({
      data: {
        ...created,
        sizeBytes: Number(created.sizeBytes),
        storageMode: 'LOCAL_DISK',
        uploadUrl: `/api/v1/attachments/${created.id}/content`,
      },
    });
  } catch (error) {
    return next(error);
  }
});

attachmentsRouter.put(
  '/:attachmentId/content',
  express.raw({ type: [...ALLOWED_MIME_TYPES], limit: MAX_FILE_BYTES }),
  async (req, res, next) => {
    try {
      const idCheck = z.string().uuid().safeParse(req.params.attachmentId);
      if (!idCheck.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ attachmentId ไม่ถูกต้อง' } });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: { code: 'EMPTY_FILE', message: 'ไม่พบข้อมูลไฟล์ที่ส่งมา' } });
      }

      const attachment = await prisma.attachment.findFirst({
        where: { AND: [{ id: idCheck.data }, { request: buildRequestScope(req.user) }] },
      });
      if (!attachment) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบรายการไฟล์ในขอบเขตสิทธิ์ของคุณ' } });
      if (req.body.length !== Number(attachment.sizeBytes) || req.body.length > MAX_FILE_BYTES) {
        return res.status(422).json({ error: { code: 'FILE_SIZE_MISMATCH', message: 'ขนาดไฟล์ไม่ตรงกับข้อมูลที่ลงทะเบียนไว้' } });
      }
      if (req.headers['content-type'] !== attachment.contentType || !matchesFileSignature(req.body, attachment.contentType)) {
        return res.status(415).json({ error: { code: 'FILE_TYPE_MISMATCH', message: 'ชนิดไฟล์ไม่ตรงกับข้อมูลหรือเนื้อหาไฟล์' } });
      }

      const filePath = resolveStoredPath(attachment.objectKey);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(temporaryPath, req.body, { flag: 'wx', mode: 0o600 });
      await fs.rename(temporaryPath, filePath);
      return res.status(201).json({ data: { id: attachment.id, uploaded: true, storageMode: 'LOCAL_DISK' } });
    } catch (error) {
      return next(error);
    }
  }
);

function resolveStoredPath(objectKey) {
  const filePath = path.resolve(STORAGE_DIR, objectKey);
  if (!filePath.startsWith(`${STORAGE_DIR}${path.sep}`)) throw new Error('Invalid object key');
  return filePath;
}

function matchesFileSignature(buffer, contentType) {
  if (contentType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (contentType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

attachmentsRouter.get('/:attachmentId/content', async (req, res, next) => {
  try {
    const idCheck = z.string().uuid().safeParse(req.params.attachmentId);
    if (!idCheck.success) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ attachmentId ไม่ถูกต้อง' } });
    const attachment = await prisma.attachment.findFirst({
      where: { AND: [{ id: idCheck.data }, { request: buildRequestScope(req.user) }] },
    });
    if (!attachment) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบไฟล์ในขอบเขตสิทธิ์ของคุณ' } });
    const filePath = resolveStoredPath(attachment.objectKey);
    try { await fs.access(filePath); } catch {
      return res.status(404).json({ error: { code: 'CONTENT_NOT_UPLOADED', message: 'ยังไม่มีไฟล์เนื้อหาสำหรับรายการนี้' } });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(filePath, path.basename(attachment.originalName));
  } catch (error) {
    return next(error);
  }
});

attachmentsRouter.get('/:attachmentId', async (req, res, next) => {
  try {
    const idCheck = z.string().uuid().safeParse(req.params.attachmentId);
    if (!idCheck.success) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ attachmentId ไม่ถูกต้อง' } });
    }

    const attachment = await prisma.attachment.findFirst({
      where: {
        AND: [{ id: idCheck.data }, { request: buildRequestScope(req.user) }],
      },
    });

    if (!attachment) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบไฟล์แนบในขอบเขตสิทธิ์ของคุณ' } });
    }

    return res.json({ data: { ...attachment, sizeBytes: Number(attachment.sizeBytes) } });
  } catch (error) {
    return next(error);
  }
});

module.exports = { attachmentsRouter };
