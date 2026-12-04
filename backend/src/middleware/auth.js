const crypto = require('crypto');
const { prisma } = require('../lib/prisma');

function base64UrlDecode(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64').toString('utf8');
}

function signHs256Jwt(payload, secret, expiresInSeconds = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = { ...payload, iat: now, exp: now + expiresInSeconds };
  const encodedHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function verifyHs256Jwt(token, secret) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(encodedHeader));
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    return null;
  }

  if (header?.alg !== 'HS256') return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');

  const actualBuf = Buffer.from(encodedSignature);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  if (typeof payload?.exp === 'number' && payload.exp * 1000 < Date.now()) {
    return null;
  }

  return payload;
}

function parseCookies(cookieHeader) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return {};
  const result = {};
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

function extractAccessToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.otop_access_token || null;
}

async function authenticate(req, res, next) {
  const token = extractAccessToken(req);
  if (!token) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' } });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(503).json({
      error: { code: 'AUTH_NOT_CONFIGURED', message: 'ระบบยืนยันตัวตนยังไม่ได้ตั้งค่า JWT_SECRET' },
    });
  }

  const claims = verifyHs256Jwt(token, secret);
  if (!claims?.sub || (claims.type && claims.type !== 'access')) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'โทเค็นไม่ถูกต้องหรือหมดอายุ' } });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: claims.sub },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        amphoeCode: true,
        active: true,
        organizations: { select: { organizationId: true } },
      },
    });

    if (!user || !user.active) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'บัญชีผู้ใช้ไม่พร้อมใช้งาน' } });
    }

    req.user = {
      ...user,
      organizationIds: user.organizations.map((item) => item.organizationId),
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

function requireRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' } });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์เข้าถึงข้อมูลหรือคำสั่งนี้' } });
    }
    return next();
  };
}

/**
 * Compute server-enforced Prisma filter for Organization records based on role and data scope.
 */
function buildOrganizationScope(user) {
  switch (user.role) {
    case 'PROVINCE_OFFICER':
    case 'CENTRAL_OFFICER':
    case 'SYSTEM_ADMIN':
      return { active: true };
    case 'AMPHOE_OFFICER':
      return user.amphoeCode ? { active: true, amphoeCode: user.amphoeCode } : { id: { in: [] } };
    case 'ENTREPRENEUR':
      return user.organizationIds.length > 0
        ? { active: true, id: { in: user.organizationIds } }
        : { id: { in: [] } };
    case 'CONTENT_EDITOR':
    default:
      return { id: { in: [] } };
  }
}

function buildRequestScope(user) {
  return { organization: buildOrganizationScope(user) };
}

module.exports = {
  authenticate,
  requireRoles,
  buildOrganizationScope,
  buildRequestScope,
  signHs256Jwt,
  verifyHs256Jwt,
  parseCookies,
};
