// Background worker: `npm run worker`. Schedules due monitored sources, processes the job queue,
// generates due-date reminders and applies retention. Safe to run as multiple replicas.
import { scheduleDueWork, processJobs } from "../lib/jobs";
import { prisma } from "../lib/db";

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS ?? 60000);
let stopping = false;

async function tick() {
  try {
    const s = await scheduleDueWork();
    const p = await processJobs(20);
    if (s.enqueued || p.processed) console.log(`[worker] ${new Date().toISOString()} enqueued=${s.enqueued} processed=${p.processed} failed=${p.failed}`);
  } catch (e) {
    console.error("[worker] tick failed", e);
  }
}

async function main() {
  console.log(`[worker] started; interval ${INTERVAL_MS}ms`);
  while (!stopping) {
    await tick();
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
  await prisma.$disconnect();
}

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => (stopping = true));
main();
