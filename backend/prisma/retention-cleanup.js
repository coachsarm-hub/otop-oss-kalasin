const { prisma } = require('../src/lib/prisma');
const { runRetentionCleanup } = require('../src/lib/retention');

async function main() {
  const days = Number(process.env.PDPA_RETENTION_DAYS || 30);
  const result = await runRetentionCleanup({ retentionDays: days });
  console.log('PDPA retention cleanup completed:', JSON.stringify(result));
}

main()
  .catch((error) => {
    console.error('PDPA retention cleanup failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
