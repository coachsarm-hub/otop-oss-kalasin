/**
 * Record an append-only audit event inside an existing Prisma transaction or client.
 */
async function recordAudit(db, { actorId = null, action, resourceType, resourceId = null, requestId = null, before = null, after = null }) {
  return db.auditLog.create({
    data: {
      actorId,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      requestId: requestId ? String(requestId) : null,
      before: before ?? undefined,
      after: after ?? undefined,
    },
  });
}

module.exports = { recordAudit };
