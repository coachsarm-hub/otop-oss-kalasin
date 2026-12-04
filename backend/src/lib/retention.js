const { prisma } = require('./prisma');

async function runRetentionCleanup({ db = prisma, now = new Date(), retentionDays = 30 } = {}) {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

  const [expiredChatSessions, purgedInvitations, purgedJobs] = await Promise.all([
    db.serviceChatSession.deleteMany({
      where: { expiresAt: { lte: now } },
    }),
    db.userInvitation.deleteMany({
      where: {
        OR: [
          { expiresAt: { lte: cutoff } },
          { usedAt: { lte: cutoff } },
        ],
      },
    }),
    db.backgroundJob.deleteMany({
      where: {
        status: { in: ['SUCCEEDED', 'FAILED'] },
        updatedAt: { lte: cutoff },
      },
    }),
  ]);

  return {
    retentionDays,
    cutoff: cutoff.toISOString(),
    deleted: {
      expiredChatSessions: expiredChatSessions.count,
      purgedInvitations: purgedInvitations.count,
      purgedJobs: purgedJobs.count,
    },
  };
}

module.exports = { runRetentionCleanup };
