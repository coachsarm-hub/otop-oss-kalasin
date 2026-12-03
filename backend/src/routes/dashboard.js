const { Router } = require('express');
const { prisma } = require('../lib/prisma');
const { authenticate, buildOrganizationScope, buildRequestScope } = require('../middleware/auth');

const dashboardRouter = Router();
dashboardRouter.use(authenticate);

dashboardRouter.get('/summary', async (req, res, next) => {
  try {
    const orgScope = buildOrganizationScope(req.user);
    const reqScope = buildRequestScope(req.user);

    const [organizationCount, byStatus, byServiceType] = await Promise.all([
      prisma.organization.count({ where: orgScope }),
      prisma.serviceRequest.groupBy({
        by: ['status'],
        where: reqScope,
        _count: { _all: true },
      }),
      prisma.serviceRequest.groupBy({
        by: ['serviceType'],
        where: reqScope,
        _count: { _all: true },
      }),
    ]);

    const statusCounts = Object.fromEntries(byStatus.map((row) => [row.status, row._count._all]));
    const serviceTypeCounts = Object.fromEntries(byServiceType.map((row) => [row.serviceType, row._count._all]));
    const totalRequests = byStatus.reduce((sum, row) => sum + row._count._all, 0);

    return res.json({
      data: {
        organizationCount,
        totalRequests,
        byStatus: statusCounts,
        byServiceType: serviceTypeCounts,
      },
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = { dashboardRouter };
