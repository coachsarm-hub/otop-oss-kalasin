const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { prisma } = require('./lib/prisma');
const { getPersistentQueueStats } = require('./lib/queue');
const { createCorsMiddleware } = require('./middleware/cors');
const { authRouter } = require('./routes/auth');
const { areasRouter } = require('./routes/areas');
const { organizationsRouter } = require('./routes/organizations');
const { serviceRequestsRouter } = require('./routes/service-requests');
const { attachmentsRouter } = require('./routes/attachments');
const { dashboardRouter } = require('./routes/dashboard');
const { landingRouter } = require('./routes/landing');
const { usersRouter } = require('./routes/users');
const { auditRouter } = require('./routes/audit');
const { ohkRouter } = require('./routes/ohk');
const { ragRouter } = require('./routes/rag');
const { adminRouter } = require('./routes/admin');
const { serviceChatRouter } = require('./routes/service-chat');
const { importsRouter } = require('./routes/imports');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet());
app.use(createCorsMiddleware());
app.use(express.json({ limit: '1mb' }));
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false }));

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'otop-oss-api' }));
app.get('/ready', async (_req, res) => {
  let dbReady = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbReady = true;
  } catch {
    dbReady = false;
  }
  let queueStats = null;
  let queueReady = false;
  if (dbReady) {
    try {
      queueStats = await getPersistentQueueStats();
      queueReady = true;
    } catch {
      queueStats = { unavailable: true };
    }
  }
  const ready = dbReady && queueReady;
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'degraded',
    database: dbReady ? 'connected' : 'unavailable',
    queue: queueStats,
  });
});
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/areas', areasRouter);
app.use('/api/v1/organizations', organizationsRouter);
app.use('/api/v1/service-requests', serviceRequestsRouter);
app.use('/api/v1/attachments', attachmentsRouter);
app.use('/api/v1/dashboard', dashboardRouter);
app.use('/api/v1/landing', landingRouter);
app.use('/api/v1/users', usersRouter);
app.use('/api/v1/audit', auditRouter);
app.use('/api/v1/ohk', ohkRouter);
app.use('/api/v1/rag', ragRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/service-chat', serviceChatRouter);
app.use('/api/v1/imports', importsRouter);

app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ไม่พบเส้นทาง API' } }));
app.use((error, _req, res, _next) => {
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
  if (status >= 500) console.error(error);
  const code = status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR';
  const message = status === 413 ? 'ไฟล์มีขนาดใหญ่เกินกำหนด' : status === 400 ? 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง' : 'เกิดข้อผิดพลาดในระบบ';
  return res.status(status).json({ error: { code, message } });
});

if (require.main === module) {
  if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
    console.error('Fatal: JWT_SECRET must be at least 32 characters in production.');
    process.exit(1);
  }
  const port = Number(process.env.PORT || 4100);
  app.listen(port, () => console.log(`OTOP OSS API listening on ${port}`));
}

module.exports = { app };
