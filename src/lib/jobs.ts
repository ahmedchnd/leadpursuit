import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { runMonitoredSource } from "./signals/ingest";
import { getRetention } from "./settings";

/** Postgres-backed job queue. Workers claim jobs with SKIP LOCKED so several can run safely. */
export async function enqueue(type: string, payload: Prisma.InputJsonValue, runAt = new Date(), maxAttempts = 3) {
  return prisma.job.create({ data: { type, payload, runAt, maxAttempts } });
}

async function claimJob() {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE "Job" SET status = 'RUNNING', "lockedAt" = now(), attempts = attempts + 1, "updatedAt" = now()
    WHERE id = (
      SELECT id FROM "Job" WHERE status = 'QUEUED' AND "runAt" <= now()
      ORDER BY "runAt" ASC FOR UPDATE SKIP LOCKED LIMIT 1
    ) RETURNING id`;
  return rows[0] ? prisma.job.findUnique({ where: { id: rows[0].id } }) : null;
}

const HANDLERS: Record<string, (payload: Record<string, unknown>) => Promise<unknown>> = {
  "monitor.run": async (p) => {
    const r = await runMonitoredSource(String(p.sourceId), "SCHEDULE");
    if (r.status === "FAILED") throw new Error(r.error ?? "Monitored source failed");
    return r;
  },
  "alerts.due": async () => generateDueDateAlerts(),
  "retention.apply": async () => applyRetention(),
};

export async function processJobs(limit = 10): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;
  // Recover jobs left RUNNING by a crashed worker (> 15 minutes).
  await prisma.job.updateMany({ where: { status: "RUNNING", lockedAt: { lt: new Date(Date.now() - 15 * 60000) } }, data: { status: "QUEUED", lockedAt: null } });
  for (let i = 0; i < limit; i++) {
    const job = await claimJob();
    if (!job) break;
    processed++;
    const handler = HANDLERS[job.type];
    try {
      if (!handler) throw new Error(`No handler for job type ${job.type}`);
      await handler((job.payload as Record<string, unknown>) ?? {});
      await prisma.job.update({ where: { id: job.id }, data: { status: "SUCCEEDED", lockedAt: null, lastError: null } });
    } catch (e) {
      failed++;
      const dead = job.attempts >= job.maxAttempts;
      const backoffMs = 60000 * 2 ** (job.attempts - 1);
      await prisma.job.update({
        where: { id: job.id },
        data: { status: dead ? "DEAD" : "QUEUED", lockedAt: null, lastError: (e as Error).message.slice(0, 1000), runAt: new Date(Date.now() + backoffMs) },
      });
    }
  }
  return { processed, failed };
}

/** Enqueues runs for monitored sources that are due, plus housekeeping jobs. */
export async function scheduleDueWork(): Promise<{ enqueued: number }> {
  const now = new Date();
  const due = await prisma.monitoredSource.findMany({ where: { enabled: true, OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] } });
  let enqueued = 0;
  for (const s of due) {
    const pending = await prisma.job.findFirst({ where: { type: "monitor.run", status: { in: ["QUEUED", "RUNNING"] }, payload: { path: ["sourceId"], equals: s.id } } });
    if (pending) continue;
    await enqueue("monitor.run", { sourceId: s.id });
    // Push nextRunAt forward immediately so the scheduler does not enqueue twice.
    await prisma.monitoredSource.update({ where: { id: s.id }, data: { nextRunAt: new Date(now.getTime() + s.intervalMinutes * 60000) } });
    enqueued++;
  }
  for (const [type, everyMin] of [["alerts.due", 60], ["retention.apply", 1440]] as const) {
    const recent = await prisma.job.findFirst({ where: { type, createdAt: { gt: new Date(now.getTime() - everyMin * 60000) } } });
    if (!recent) {
      await enqueue(type, {});
      enqueued++;
    }
  }
  return { enqueued };
}

/** Creates one alert per pursuit owner for actions due within 2 days or overdue. Idempotent per day. */
export async function generateDueDateAlerts(now = new Date()) {
  const soon = new Date(now.getTime() + 2 * 86400000);
  const pursuits = await prisma.pursuit.findMany({ where: { dueDate: { lte: soon }, ownerId: { not: null }, stage: { notIn: ["WON", "LOST"] } } });
  const day = now.toISOString().slice(0, 10);
  let created = 0;
  for (const p of pursuits) {
    const overdue = p.dueDate! < now;
    const key = `due:${p.id}:${day}`;
    const exists = await prisma.alert.findUnique({ where: { dedupeKey: key } });
    if (exists) continue;
    await prisma.alert.create({
      data: {
        userId: p.ownerId!,
        type: overdue ? "OVERDUE" : "DUE_DATE",
        title: overdue ? `Overdue: ${p.title}` : `Due soon: ${p.title}`,
        message: `${p.nextAction ?? "Next action"} — due ${p.dueDate!.toISOString().slice(0, 10)}`,
        link: `/pipeline/${p.id}`,
        dedupeKey: key,
      },
    });
    created++;
  }
  return { created };
}

/** Applies configured retention periods (data minimisation). */
export async function applyRetention(now = new Date()) {
  const r = await getRetention();
  const before = (days: number) => new Date(now.getTime() - days * 86400000);
  const signals = await prisma.signal.deleteMany({ where: { detectedAt: { lt: before(r.signalsDays) }, leads: { none: {} }, isDemo: false } });
  const drafts = await prisma.outreachDraft.deleteMany({ where: { updatedAt: { lt: before(r.outreachDraftsDays) }, status: { in: ["DRAFT", "REJECTED"] } } });
  const runs = await prisma.ingestionRun.deleteMany({ where: { startedAt: { lt: before(r.ingestionRunsDays) } } });
  const audit = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: before(r.auditLogDays) } } });
  const stakeholders = await prisma.stakeholder.deleteMany({
    where: { updatedAt: { lt: before(r.stakeholdersInactiveDays) }, organisation: { pursuits: { none: { stage: { notIn: ["WON", "LOST"] } } } } },
  });
  const jobs = await prisma.job.deleteMany({ where: { status: { in: ["SUCCEEDED", "DEAD"] }, updatedAt: { lt: before(30) } } });
  return { signals: signals.count, drafts: drafts.count, runs: runs.count, audit: audit.count, stakeholders: stakeholders.count, jobs: jobs.count };
}
