const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { enqueuePersistent } = require('../lib/queue');
const { authenticate, requireRoles, buildOrganizationScope, buildRequestScope } = require('../middleware/auth');
const { createIdempotencyMiddleware } = require('../middleware/idempotency');
const { validateBody, validateQuery } = require('../middleware/validate');

const serviceRequestsRouter = Router();
const idempotency = createIdempotencyMiddleware();
serviceRequestsRouter.use(authenticate);

const SERVICE_TYPES = ['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS'];
const REQUEST_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'TRIAGE',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_USER',
  'COMPLETED',
  'CLOSED',
  'REJECTED',
];
const OFFICER_ROLES = ['AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'];

const ALLOWED_TRANSITIONS = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['TRIAGE', 'ASSIGNED', 'REJECTED'],
  TRIAGE: ['ASSIGNED', 'WAITING_FOR_USER', 'REJECTED'],
  ASSIGNED: ['IN_PROGRESS', 'WAITING_FOR_USER', 'REJECTED'],
  IN_PROGRESS: ['WAITING_FOR_USER', 'COMPLETED', 'REJECTED'],
  WAITING_FOR_USER: ['IN_PROGRESS', 'COMPLETED', 'REJECTED'],
  COMPLETED: ['CLOSED'],
  CLOSED: [],
  REJECTED: [],
};

const uuidSchema = z.string().uuid();

const listQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).optional(),
  serviceType: z.enum(SERVICE_TYPES).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createRequestSchema = z.object({
  organizationId: z.string().uuid(),
  serviceType: z.enum(SERVICE_TYPES),
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(5000),
});

const patchRequestSchema = z
  .object({
    status: z.enum(REQUEST_STATUSES).optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .refine((data) => data.status !== undefined || data.note !== undefined, {
    message: 'ต้องระบุ status หรือ note อย่างน้อยหนึ่งรายการ',
  });

const assignSchema = z.object({
  assigneeId: z.string().uuid(),
  note: z.string().trim().max(1000).optional(),
});

serviceRequestsRouter.get('/', validateQuery(listQuerySchema), async (req, res, next) => {
  try {
    const { status, serviceType, cursor, limit } = req.validatedQuery;
    const where = {
      AND: [
        buildRequestScope(req.user),
        status ? { status } : {},
        serviceType ? { serviceType } : {},
      ],
    };

    const items = await prisma.serviceRequest.findMany({
      where,
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: {
        organization: { select: { id: true, name: true, amphoeCode: true } },
      },
    });

    const hasMore = items.length > limit;
    const data = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? data[data.length - 1].id : null;

    return res.json({ data, pagination: { nextCursor, limit } });
  } catch (error) {
    return next(error);
  }
});

serviceRequestsRouter.post(
  '/',
  idempotency,
  requireRoles('ENTREPRENEUR', ...OFFICER_ROLES),
  validateBody(createRequestSchema),
  async (req, res, next) => {
    try {
      const payload = req.validatedBody;
      const org = await prisma.organization.findFirst({
        where: {
          AND: [{ id: payload.organizationId }, buildOrganizationScope(req.user)],
        },
      });

      if (!org) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'ไม่พบกิจการหรือไม่มีสิทธิ์ยื่นคำขอในกิจการนี้' },
        });
      }

      const created = await prisma.$transaction(async (tx) => {
        const request = await tx.serviceRequest.create({
          data: {
            organizationId: payload.organizationId,
            serviceType: payload.serviceType,
            status: 'SUBMITTED',
            subject: payload.subject,
            description: payload.description,
          },
        });

        await tx.serviceEvent.create({
          data: {
            serviceRequestId: request.id,
            actorId: req.user.id,
            type: 'SUBMITTED',
            toStatus: 'SUBMITTED',
            note: 'ยื่นคำขอรับบริการใหม่',
          },
        });

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'SERVICE_REQUEST_CREATED',
          resourceType: 'ServiceRequest',
          resourceId: request.id,
          requestId: request.id,
          after: { status: request.status, serviceType: request.serviceType, organizationId: request.organizationId },
        });
        await enqueuePersistent({
          dedupeKey: `sr-created:${request.id}`,
          channel: 'IN_APP',
          recipientId: req.user.id,
          subject: `รับคำขอใหม่: ${request.subject}`,
          payload: { serviceRequestId: request.id, serviceType: request.serviceType },
        }, tx);
        await enqueuePersistent({
          dedupeKey: `sr-created-email:${request.id}`,
          channel: 'EMAIL',
          recipientId: req.user.id,
          subject: `รับคำขอใหม่: ${request.subject}`,
          payload: {
            templateKey: 'service_request_created',
            fallbackBody: 'ระบบได้รับคำขอบริการ "{{subject}}" (ประเภท {{serviceType}}) เรียบร้อยแล้ว เจ้าหน้าที่จะดำเนินการตรวจสอบและติดตามผลต่อไป',
            variables: { serviceRequestId: request.id, subject: request.subject, serviceType: request.serviceType, status: request.status },
          },
        }, tx);
        return request;
      });

      return res.status(201).json({ data: created });
    } catch (error) {
      return next(error);
    }
  }
);

serviceRequestsRouter.get('/:requestId', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.requestId);
    if (!idCheck.success) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ requestId ไม่ถูกต้อง' } });
    }

    const item = await prisma.serviceRequest.findFirst({
      where: {
        AND: [{ id: idCheck.data }, buildRequestScope(req.user)],
      },
      include: {
        organization: { select: { id: true, name: true, amphoeCode: true } },
        assignments: {
          where: { active: true },
          include: { assignee: { select: { id: true, displayName: true, role: true } } },
        },
        events: { orderBy: { createdAt: 'asc' } },
        attachments: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!item) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบคำขอในขอบเขตสิทธิ์ของคุณ' } });
    }

    return res.json({
      data: {
        ...item,
        attachments: item.attachments.map((attachment) => ({ ...attachment, sizeBytes: Number(attachment.sizeBytes) })),
      },
    });
  } catch (error) {
    return next(error);
  }
});

serviceRequestsRouter.patch('/:requestId', idempotency, validateBody(patchRequestSchema), async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.requestId);
    if (!idCheck.success) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ requestId ไม่ถูกต้อง' } });
    }

    const existing = await prisma.serviceRequest.findFirst({
      where: { AND: [{ id: idCheck.data }, buildRequestScope(req.user)] },
    });
    if (!existing) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบคำขอในขอบเขตสิทธิ์ของคุณ' } });
    }

    const { status: nextStatus, note } = req.validatedBody;
    const isOfficer = OFFICER_ROLES.includes(req.user.role);

    if (nextStatus && nextStatus !== existing.status) {
      const allowed = ALLOWED_TRANSITIONS[existing.status] || [];
      if (!allowed.includes(nextStatus)) {
        return res.status(409).json({
          error: {
            code: 'INVALID_STATE_TRANSITION',
            message: `ไม่สามารถเปลี่ยนสถานะจาก ${existing.status} เป็น ${nextStatus} ได้`,
          },
        });
      }

      const entrepreneurAllowed =
        req.user.role === 'ENTREPRENEUR' &&
        ((existing.status === 'DRAFT' && nextStatus === 'SUBMITTED') ||
          (existing.status === 'WAITING_FOR_USER' && nextStatus === 'IN_PROGRESS'));

      if (!isOfficer && !entrepreneurAllowed) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์เปลี่ยนสถานะคำขอในขั้นตอนนี้' },
        });
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const statusChanged = Boolean(nextStatus && nextStatus !== existing.status);
      const record = await tx.serviceRequest.update({
        where: { id: existing.id },
        data: {
          ...(statusChanged ? { status: nextStatus } : {}),
          ...(nextStatus === 'COMPLETED' ? { completedAt: new Date() } : {}),
        },
      });

      const event = await tx.serviceEvent.create({
        data: {
          serviceRequestId: existing.id,
          actorId: req.user.id,
          type: statusChanged ? 'STATUS_CHANGED' : 'COMMENT',
          fromStatus: statusChanged ? existing.status : null,
          toStatus: statusChanged ? nextStatus : null,
          note: note || null,
        },
      });

      await recordAudit(tx, {
        actorId: req.user.id,
        action: statusChanged ? 'SERVICE_REQUEST_STATUS_CHANGED' : 'SERVICE_REQUEST_COMMENTED',
        resourceType: 'ServiceRequest',
        resourceId: existing.id,
        requestId: existing.id,
        before: { status: existing.status },
        after: { status: record.status, note: note || null },
      });
      if (statusChanged) {
        await enqueuePersistent({
          dedupeKey: `sr-status:${event.id}`,
          channel: 'IN_APP',
          subject: `อัปเดตสถานะคำขอเป็น ${record.status}`,
          payload: { serviceRequestId: existing.id, fromStatus: existing.status, toStatus: record.status },
        }, tx);
        if (existing.createdById) {
          await enqueuePersistent({
            dedupeKey: `sr-status-email:${event.id}`,
            channel: 'EMAIL',
            recipientId: existing.createdById,
            subject: `อัปเดตสถานะคำขอ "${existing.subject}" เป็น ${record.status}`,
            payload: {
              templateKey: 'service_request_status_updated',
              fallbackBody: 'คำขอบริการ "{{subject}}" เปลี่ยนสถานะจาก {{fromStatus}} เป็น {{toStatus}}',
              variables: { serviceRequestId: existing.id, subject: existing.subject, fromStatus: existing.status, toStatus: record.status, note: note || '' },
            },
          }, tx);
        }
      }
      return record;
    });

    return res.json({ data: updated });
  } catch (error) {
    return next(error);
  }
});

serviceRequestsRouter.post(
  '/:requestId/assignments',
  requireRoles(...OFFICER_ROLES),
  validateBody(assignSchema),
  async (req, res, next) => {
    try {
      const idCheck = uuidSchema.safeParse(req.params.requestId);
      if (!idCheck.success) {
        return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'รูปแบบ requestId ไม่ถูกต้อง' } });
      }

      const existing = await prisma.serviceRequest.findFirst({
        where: { AND: [{ id: idCheck.data }, buildRequestScope(req.user)] },
      });
      if (!existing) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบคำขอในขอบเขตสิทธิ์ของคุณ' } });
      }

      const { assigneeId, note } = req.validatedBody;
      const assignee = await prisma.user.findUnique({
        where: { id: assigneeId },
        select: { id: true, role: true, active: true, displayName: true },
      });
      if (!assignee || !assignee.active || !OFFICER_ROLES.includes(assignee.role)) {
        return res.status(422).json({
          error: { code: 'VALIDATION_ERROR', message: 'ผู้รับมอบหมายต้องเป็นเจ้าหน้าที่ที่ใช้งานอยู่' },
        });
      }

      const assignment = await prisma.$transaction(async (tx) => {
        await tx.assignment.updateMany({
          where: { serviceRequestId: existing.id, active: true },
          data: { active: false },
        });

        const createdAssignment = await tx.assignment.create({
          data: {
            serviceRequestId: existing.id,
            assigneeId,
            assignedById: req.user.id,
            note: note || null,
          },
        });

        const shouldTransition = ['SUBMITTED', 'TRIAGE'].includes(existing.status);
        if (shouldTransition) {
          await tx.serviceRequest.update({
            where: { id: existing.id },
            data: { status: 'ASSIGNED' },
          });
        }

        await tx.serviceEvent.create({
          data: {
            serviceRequestId: existing.id,
            actorId: req.user.id,
            type: 'ASSIGNED',
            fromStatus: shouldTransition ? existing.status : null,
            toStatus: shouldTransition ? 'ASSIGNED' : null,
            note: note || `มอบหมายให้ ${assignee.displayName}`,
            metadata: { assigneeId },
          },
        });

        await recordAudit(tx, {
          actorId: req.user.id,
          action: 'SERVICE_REQUEST_ASSIGNED',
          resourceType: 'ServiceRequest',
          resourceId: existing.id,
          requestId: existing.id,
          after: { assigneeId, status: shouldTransition ? 'ASSIGNED' : existing.status },
        });
        await enqueuePersistent({
          dedupeKey: `sr-assigned:${createdAssignment.id}`,
          channel: 'IN_APP',
          recipientId: assigneeId,
          subject: `มอบหมายงานคำขอ: ${existing.subject}`,
          payload: { serviceRequestId: existing.id, assigneeId },
        }, tx);
        await enqueuePersistent({
          dedupeKey: `sr-assigned-email:${createdAssignment.id}`,
          channel: 'EMAIL',
          recipientId: assigneeId,
          subject: `มอบหมายงานคำขอ: ${existing.subject}`,
          payload: {
            templateKey: 'service_request_assigned',
            fallbackBody: 'คุณได้รับมอบหมายให้ดูแลคำขอบริการ "{{subject}}" กรุณาเข้าสู่ระบบเพื่อตรวจสอบรายละเอียด',
            variables: { serviceRequestId: existing.id, subject: existing.subject, assigneeId },
          },
        }, tx);
        return createdAssignment;
      });

      return res.status(201).json({ data: assignment });
    } catch (error) {
      return next(error);
    }
  }
);

module.exports = { serviceRequestsRouter };
