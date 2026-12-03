const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { authenticate, requireRoles } = require('../middleware/auth');
const { validateQuery } = require('../middleware/validate');

const auditRouter = Router();
auditRouter.use(authenticate);
auditRouter.use(requireRoles('SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'));

const listQuerySchema = z.object({
  resourceType: z.string().max(100).optional(),
  actorId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

auditRouter.get('/', validateQuery(listQuerySchema), async (req, res, next) => {
  try {
    const { resourceType, actorId, limit } = req.validatedQuery;
    const logs = await prisma.auditLog.findMany({
      where: {
        ...(resourceType ? { resourceType } : {}),
        ...(actorId ? { actorId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return res.json({ data: logs });
  } catch (error) {
    return next(error);
  }
});

module.exports = { auditRouter };
