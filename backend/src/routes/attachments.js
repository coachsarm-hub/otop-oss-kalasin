const crypto = require('crypto');
const path = require('path');
const express = require('express');
const { Router } = express;
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { getStorageConfig, putObject, getObjectBuffer, scanBufferForMalware } = require('../lib/object-storage');
const { authenticate, buildRequestScope } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const attachmentsRouter = Router();
attachmentsRouter.use(authenticate);

const MAX_FILE_BYTES = 10 * 1024 * 1024;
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
        storageMode: getStorageConfig().storageMode,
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

      const scan = await scanBufferForMalware(req.body, {
        contentType: attachment.contentType,
        originalName: attachment.originalName,
      });
      if (scan.status === 'INFECTED') {
        await prisma.attachment.update({ where: { id: attachment.id }, data: { scanStatus: 'INFECTED' } });
        return res.status(422).json({ error: { code: 'INFECTED_FILE', message: 'ตรวจพบความเสี่ยงในไฟล์แนบ ระบบปฏิเสธการบันทึกไฟล์' } });
      }

      const stored = await putObject({
        objectKey: attachment.objectKey,
        buffer: req.body,
        contentType: attachment.contentType,
      });
      await prisma.attachment.update({ where: { id: attachment.id }, data: { scanStatus: scan.status } });
      return res.status(201).json({ data: { id: attachment.id, uploaded: true, storageMode: stored.storageMode, scanStatus: scan.status } });
    } catch (error) {
      return next(error);
    }
  }
);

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
    if (attachment.scanStatus === 'INFECTED') {
      return res.status(403).json({ error: { code: 'INFECTED_FILE', message: 'ไฟล์นี้ถูกระงับเนื่องจากตรวจพบความเสี่ยง' } });
    }
    const buffer = await getObjectBuffer({ objectKey: attachment.objectKey });
    if (!buffer) {
      return res.status(404).json({ error: { code: 'CONTENT_NOT_UPLOADED', message: 'ยังไม่มีไฟล์เนื้อหาสำหรับรายการนี้' } });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', attachment.contentType);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(attachment.originalName))}`);
    return res.send(buffer);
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
