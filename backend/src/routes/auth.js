const { Router } = require('express');
const { z } = require('zod');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { prisma } = require('../lib/prisma');
const { hashPassword, verifyPassword } = require('../lib/password');
const { recordAudit } = require('../lib/audit');
const { authenticate, signHs256Jwt, verifyHs256Jwt, parseCookies } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const authRouter = Router();

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
const inviteAcceptLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false });

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(200),
});
const acceptInviteSchema = z.object({
  token: z.string().min(40).max(100),
  password: z.string().min(12).max(200),
});

function setAuthCookies(res, accessToken, refreshToken) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('otop_access_token', accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: ACCESS_TTL_SECONDS * 1000,
    path: '/',
  });
  res.cookie('otop_refresh_token', refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: REFRESH_TTL_SECONDS * 1000,
    path: '/api/v1/auth',
  });
}

authRouter.post('/accept-invite', inviteAcceptLimiter, validateBody(acceptInviteSchema), async (req, res, next) => {
  try {
    const { token, password } = req.validatedBody;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const passwordHash = await hashPassword(password);
    const activated = await prisma.$transaction(async (tx) => {
      const invite = await tx.userInvitation.findUnique({ where: { tokenHash } });
      if (!invite || invite.usedAt || invite.expiresAt <= new Date()) return null;
      const existing = await tx.user.findUnique({ where: { email: invite.email }, select: { id: true } });
      if ((invite.isPasswordReset && !existing) || (!invite.isPasswordReset && existing)) return null;
      const claimed = await tx.userInvitation.updateMany({
        where: { id: invite.id, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return null;
      const user = existing
        ? await tx.user.update({ where: { id: existing.id }, data: { passwordHash, active: true }, select: { id: true, email: true, displayName: true, role: true, amphoeCode: true } })
        : await tx.user.create({ data: {
          email: invite.email, displayName: invite.displayName, role: invite.role,
          amphoeCode: invite.amphoeCode, passwordHash, active: true,
        }, select: { id: true, email: true, displayName: true, role: true, amphoeCode: true } });
      await recordAudit(tx, {
        actorId: user.id, action: existing ? 'USER_PASSWORD_RESET_BY_INVITATION' : 'USER_INVITATION_ACCEPTED', resourceType: 'User', resourceId: user.id,
        after: { role: user.role, amphoeCode: user.amphoeCode },
      });
      return user;
    });
    if (!activated) return res.status(400).json({ error: { code: 'INVITATION_INVALID', message: 'ลิงก์เชิญใช้ไม่ได้ หมดอายุ หรือถูกใช้แล้ว กรุณาติดต่อผู้ดูแลระบบ' } });
    return res.status(201).json({ data: { activated: true, user: activated } });
  } catch (error) { return next(error); }
});

authRouter.post('/login', loginLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(503).json({ error: { code: 'AUTH_NOT_CONFIGURED', message: 'ยังไม่ได้ตั้งค่า JWT_SECRET' } });
    }

    const { email, password } = req.validatedBody;
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true, email: true, displayName: true, passwordHash: true, role: true, amphoeCode: true, active: true },
    });

    if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' } });
    }

    const accessToken = signHs256Jwt({ sub: user.id, type: 'access' }, secret, ACCESS_TTL_SECONDS);
    const refreshToken = signHs256Jwt({ sub: user.id, type: 'refresh' }, secret, REFRESH_TTL_SECONDS);
    setAuthCookies(res, accessToken, refreshToken);

    await recordAudit(prisma, {
      actorId: user.id,
      action: 'AUTH_LOGIN',
      resourceType: 'User',
      resourceId: user.id,
    });

    return res.json({
      data: {
        user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role, amphoeCode: user.amphoeCode },
        expiresIn: ACCESS_TTL_SECONDS,
      },
    });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(503).json({ error: { code: 'AUTH_NOT_CONFIGURED', message: 'ยังไม่ได้ตั้งค่า JWT_SECRET' } });
    }

    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.otop_refresh_token || req.body?.refreshToken;
    const claims = verifyHs256Jwt(token, secret);
    if (!claims?.sub || claims.type !== 'refresh') {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Refresh token ไม่ถูกต้องหรือหมดอายุ' } });
    }

    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true },
    });
    if (!user || !user.active) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'บัญชีผู้ใช้ไม่พร้อมใช้งาน' } });
    }

    const accessToken = signHs256Jwt({ sub: user.id, type: 'access' }, secret, ACCESS_TTL_SECONDS);
    const nextRefreshToken = signHs256Jwt({ sub: user.id, type: 'refresh' }, secret, REFRESH_TTL_SECONDS);
    setAuthCookies(res, accessToken, nextRefreshToken);

    return res.json({ data: { accessToken, expiresIn: ACCESS_TTL_SECONDS } });
  } catch (error) {
    return next(error);
  }
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie('otop_access_token', { path: '/' });
  res.clearCookie('otop_refresh_token', { path: '/api/v1/auth' });
  return res.json({ data: { loggedOut: true } });
});

authRouter.get('/me', authenticate, (req, res) => {
  return res.json({ data: req.user });
});

authRouter.get('/my-data', authenticate, async (req, res, next) => {
  try {
    const [profile, organizations, serviceRequests] = await Promise.all([
      prisma.user.findUnique({
        where: { id: req.user.id },
        select: { id: true, email: true, displayName: true, role: true, amphoeCode: true, active: true, createdAt: true },
      }),
      prisma.organizationUser.findMany({
        where: { userId: req.user.id },
        select: { roleInOrg: true, organization: { select: { id: true, name: true, amphoeCode: true, otopRegistrationRef: true } } },
      }),
      prisma.serviceRequest.findMany({
        where: { createdById: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, serviceType: true, subject: true, status: true, createdAt: true, updatedAt: true },
      }),
    ]);
    await recordAudit(prisma, { actorId: req.user.id, action: 'PDPA_MY_DATA_EXPORTED', resourceType: 'User', resourceId: req.user.id });
    return res.json({ data: { exportedAt: new Date().toISOString(), profile, organizations, serviceRequests } });
  } catch (error) { return next(error); }
});

module.exports = { authRouter };
