const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const importsRouter = Router();
importsRouter.use(authenticate, requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'));

const rowSchema = z.object({
  name: z.string().trim().min(2).max(200),
  amphoeCode: z.string().trim().min(1).max(10),
  otopRegistrationRef: z.string().trim().min(1).max(120),
  contactName: z.string().trim().max(120).optional().nullable(),
  contactPhone: z.string().trim().max(40).optional().nullable(),
});
const importSchema = z.object({
  sourceName: z.string().trim().min(1).max(255),
  rows: z.array(z.unknown()).min(1).max(1000),
});

function normalizeRegistration(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, '').toLocaleUpperCase('th-TH');
}

function resolveScope(user, amphoeCode) {
  if (user.role === 'AMPHOE_OFFICER') return user.amphoeCode === amphoeCode;
  return ['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'].includes(user.role);
}

async function analyzeRows(db, user, inputRows) {
  const parsed = inputRows.map((input, index) => {
    const result = rowSchema.safeParse(input);
    if (!result.success) return { rowNumber: index + 1, status: 'INVALID', issues: result.error.issues.map((issue) => issue.message) };
    const data = { ...result.data, otopRegistrationRef: result.data.otopRegistrationRef.trim() };
    if (!resolveScope(user, data.amphoeCode)) return { rowNumber: index + 1, status: 'OUT_OF_SCOPE', issues: ['อำเภอไม่อยู่ในขอบเขตสิทธิ์ของบัญชีนี้'] };
    return { rowNumber: index + 1, status: 'READY', data };
  });

  const seen = new Set();
  for (const row of parsed) {
    if (row.status !== 'READY') continue;
    const key = normalizeRegistration(row.data.otopRegistrationRef);
    if (seen.has(key)) {
      row.status = 'DUPLICATE_FILE';
      row.issues = ['เลขทะเบียนซ้ำภายในไฟล์'];
    } else seen.add(key);
  }

  const codes = [...new Set(parsed.filter((row) => row.status === 'READY').map((row) => row.data.amphoeCode))];
  const areas = await db.amphoe.findMany({ where: { code: { in: codes }, active: true }, select: { code: true } });
  const activeCodes = new Set(areas.map((area) => area.code));
  for (const row of parsed) {
    if (row.status === 'READY' && !activeCodes.has(row.data.amphoeCode)) {
      row.status = 'INVALID_AMPHOE';
      row.issues = ['ไม่พบอำเภอที่เปิดใช้งาน'];
    }
  }

  const refs = [...new Set(parsed.filter((row) => row.status === 'READY').map((row) => row.data.otopRegistrationRef))];
  const existing = refs.length ? await db.organization.findMany({
    where: { otopRegistrationRef: { in: refs } },
    select: { id: true, name: true, amphoeCode: true, otopRegistrationRef: true },
  }) : [];
  const existingByRef = new Map();
  for (const org of existing) {
    const key = normalizeRegistration(org.otopRegistrationRef);
    existingByRef.set(key, [...(existingByRef.get(key) || []), org]);
  }
  for (const row of parsed) {
    if (row.status !== 'READY') continue;
    const matches = existingByRef.get(normalizeRegistration(row.data.otopRegistrationRef)) || [];
    if (matches.length > 1) {
      row.status = 'AMBIGUOUS_DATABASE';
      row.issues = ['พบเลขทะเบียนนี้มากกว่าหนึ่งรายการในฐานข้อมูล ต้องตรวจสอบข้อมูลเดิมก่อน'];
    } else if (matches.length === 1) {
      const org = matches[0];
      if (user.role === 'AMPHOE_OFFICER' && org.amphoeCode !== user.amphoeCode) {
        row.status = 'OUT_OF_SCOPE';
        row.issues = ['เลขทะเบียนนี้เชื่อมกับกิจการนอกอำเภอที่รับผิดชอบ'];
      } else {
        row.status = 'UPDATE';
        row.organizationId = org.id;
        row.existingName = org.name;
      }
    } else row.status = 'CREATE';
  }
  return parsed;
}

importsRouter.post('/organizations/preview', validateBody(importSchema), async (req, res, next) => {
  try {
    const result = await analyzeRows(prisma, req.user, req.validatedBody.rows);
    const counts = result.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {});
    return res.json({ data: { sourceName: req.validatedBody.sourceName, rows: result, counts, canApply: result.every((row) => ['CREATE', 'UPDATE'].includes(row.status)) } });
  } catch (error) { return next(error); }
});

importsRouter.post('/organizations/apply', validateBody(importSchema), async (req, res, next) => {
  try {
    const { sourceName, rows } = req.validatedBody;
    const result = await prisma.$transaction(async (tx) => {
      const analyzed = await analyzeRows(tx, req.user, rows);
      if (!analyzed.every((row) => ['CREATE', 'UPDATE'].includes(row.status))) {
        return { conflict: true, rows: analyzed };
      }
      let createdCount = 0;
      let updatedCount = 0;
      for (const row of analyzed) {
        const data = row.data;
        if (row.status === 'CREATE') {
          await tx.organization.create({ data });
          createdCount += 1;
        } else {
          await tx.organization.update({ where: { id: row.organizationId }, data: {
            name: data.name, amphoeCode: data.amphoeCode, contactName: data.contactName || null,
            contactPhone: data.contactPhone || null,
          } });
          updatedCount += 1;
        }
      }
      const batch = await tx.dataImportBatch.create({
        data: { kind: 'ORGANIZATIONS', sourceName, createdById: req.user.id, totalRows: analyzed.length, createdCount, updatedCount, status: 'COMPLETED' },
      });
      await recordAudit(tx, {
        actorId: req.user.id, action: 'ORGANIZATION_IMPORT_COMPLETED', resourceType: 'DataImportBatch', resourceId: batch.id,
        after: { totalRows: analyzed.length, createdCount, updatedCount },
      });
      return { batch, createdCount, updatedCount };
    });
    if (result.conflict) return res.status(409).json({ error: { code: 'IMPORT_PREVIEW_CHANGED', message: 'ข้อมูลหรือขอบเขตสิทธิ์เปลี่ยนหลังตรวจตัวอย่าง กรุณาตรวจสอบรายการอีกครั้ง', data: result.rows } });
    return res.status(201).json({ data: result });
  } catch (error) { return next(error); }
});

importsRouter.get('/history', requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'), async (_req, res, next) => {
  try {
    const batches = await prisma.dataImportBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    return res.json({ data: batches });
  } catch (error) { return next(error); }
});

module.exports = { importsRouter };
