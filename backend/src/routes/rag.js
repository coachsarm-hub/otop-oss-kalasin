const { Router } = require('express');
const { z } = require('zod');
const { prisma } = require('../lib/prisma');
const { recordAudit } = require('../lib/audit');
const { verifyHs256Jwt, parseCookies } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { queryKnowledgeBase } = require('../services/rag-retriever');

const ragRouter = Router();

const ragQuerySchema = z.object({
  query: z.string().trim().min(2).max(500),
  audience: z.enum(['PUBLIC', 'STAFF']).default('PUBLIC'),
  amphoeCode: z.string().trim().max(10).optional(),
});

async function resolveOptionalUser(req) {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  const authHeader = req.headers.authorization;
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const token = bearer || parseCookies(req.headers.cookie).otop_access_token;
  if (!token) return null;

  const claims = verifyHs256Jwt(token, secret);
  if (!claims?.sub || claims.type !== "access") return null;
  try {
    return await prisma.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, role: true, amphoeCode: true, active: true },
    });
  } catch {
    return null;
  }
}

ragRouter.post('/query', validateBody(ragQuerySchema), async (req, res, next) => {
  try {
    const { query, audience, amphoeCode } = req.validatedBody;
    const user = await resolveOptionalUser(req);
    const activeUser = user?.active ? user : null;
    let scopedAmphoeCode = amphoeCode;

    // Staff documents must follow the authenticated account scope, never a caller supplied area.
    if (audience === "STAFF" && activeUser?.role === "AMPHOE_OFFICER") {
      if (!activeUser.amphoeCode || (amphoeCode && amphoeCode !== activeUser.amphoeCode)) {
        return res.status(403).json({ error: { code: "FORBIDDEN", message: "ไม่มีสิทธิ์ค้นข้อมูลนอกเขตอำเภอที่รับผิดชอบ" } });
      }
      scopedAmphoeCode = activeUser.amphoeCode;
    }

    const result = await queryKnowledgeBase({
      query,
      requestedAudience: audience,
      amphoeCode: scopedAmphoeCode,
      user: activeUser,
    });

    try {
      await recordAudit(prisma, {
        actorId: user?.id || null,
        action: 'RAG_QUERY',
        resourceType: 'RagDocument',
        after: { audience: result.audience, amphoeCode: scopedAmphoeCode || null, found: result.found },
      });
    } catch {
      // Non-blocking audit when DB is offline in local preview.
    }

    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
});

module.exports = { ragRouter };
