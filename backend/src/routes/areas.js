const { Router } = require('express');
const { prisma } = require('../lib/prisma');
const { kalasinAmphoes } = require('../services/areas');

const areasRouter = Router();

areasRouter.get('/', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  try {
    const rows = await prisma.amphoe.findMany({
      where: { active: true },
      orderBy: { code: 'asc' },
      select: { code: true, nameTh: true, provinceCode: true, active: true },
    });
    if (rows.length > 0) {
      return res.json({ data: rows, count: rows.length, province: 'กาฬสินธุ์', source: 'database' });
    }
  } catch (error) {
    console.warn('Areas DB lookup unavailable, falling back to reference list:', error.message);
  }

  return res.json({
    data: kalasinAmphoes.map((item) => ({ ...item, active: true })),
    count: kalasinAmphoes.length,
    province: 'กาฬสินธุ์',
    source: 'reference',
  });
});

module.exports = { areasRouter };
