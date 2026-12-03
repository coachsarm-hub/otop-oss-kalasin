const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { verifyPassword } = require('../lib/password');
const { recordAudit } = require('../lib/audit');
const { authenticate, signHs256Jwt, verifyHs256Jwt, parseCookies } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');

const authRouter = Router();

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(200),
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

authRouter.post('/login', validateBody(loginSchema), async (req, res, next) => {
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

module.exports = { authRouter };
