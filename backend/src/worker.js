const { processPersistentNext } = require('./lib/queue');
const POLL_INTERVAL_MS = Math.max(250, Number(process.env.WORKER_POLL_MS || 2000));
let stopping = false;

async function runWorkerLoop() {
  console.log(`OTOP OSS Notification Worker started (poll=${POLL_INTERVAL_MS}ms)`);
  while (!stopping) {
    try {
      const result = await processPersistentNext();
      if (!result) await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    } catch (error) {
      console.error('Notification worker iteration failed:', error.message);
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
}

if (require.main === module) {
  process.once('SIGINT', () => { stopping = true; });
  process.once('SIGTERM', () => { stopping = true; });
  runWorkerLoop().catch((error) => { console.error(error); process.exitCode = 1; });
}

module.exports = { runWorkerLoop };
