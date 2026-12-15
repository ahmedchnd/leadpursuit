"use server";
import { revalidatePath } from "next/cache";
import type { PursuitStage, Priority } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { runAction, str, optStr, optDate } from "@/lib/action-utils";
import { PURSUIT_STAGES, PRIORITIES, STAGE_LABELS } from "@/lib/constants";
import { latestScoreFor } from "@/lib/scoring-service";

function parseValue(raw: string): string | null {
  const v = raw.replace(/[£,\s]/g, "");
  if (!v) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(v)) throw new Error("Estimated value must be a number (user-entered, in GBP).");
  return v;
}

async function notify(userId: string, title: string, message: string, link: string) {
  await prisma.alert.create({ data: { userId, type: "ASSIGNMENT", title, message, link } });
}

export async function createPursuit(fd: FormData) {
  const organisationId = str(fd, "organisationId");
  return runAction(str(fd, "back") || "/pipeline/new", async () => {
    const user = await requirePermission("pursuit:write");
    const org = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
    if (org.restricted || org.relationshipStatus === "RESTRICTED") {
      if (!can(user.role, "company:restrict")) throw new Error("This account is restricted. A partner or administrator must approve pursuits on it.");
    }
    const title = str(fd, "title");
    if (!title) throw new Error("Opportunity title is required.");
    const ownerId = optStr(fd, "ownerId") ?? user.id;
    if (ownerId !== user.id) await requirePermission("pursuit:assign");
    const score = await latestScoreFor(organisationId);
    const value = parseValue(str(fd, "estimatedValue"));
    const leadId = optStr(fd, "leadId");
    const p = await prisma.pursuit.create({
      data: {
        organisationId,
        leadId,
        title,
        practice: optStr(fd, "practice"),
        sector: optStr(fd, "sector") ?? org.sector,
        description: optStr(fd, "description"),
        evidence: optStr(fd, "evidence"),
        qualificationScore: score?.total ?? null,
        ownerId,
        priority: (PRIORITIES as readonly string[]).includes(str(fd, "priority")) ? (str(fd, "priority") as Priority) : "MEDIUM",
        stage: (PURSUIT_STAGES as readonly string[]).includes(str(fd, "stage")) ? (str(fd, "stage") as PursuitStage) : "DISCOVERED",
        estimatedValue: value,
        valueEnteredById: value ? user.id : null,
        nextAction: optStr(fd, "nextAction"),
        dueDate: optDate(fd, "dueDate"),
        isDemo: org.isDemo,
        activities: { create: [{ type: "CREATED", message: `Pursuit created by ${user.name}`, userId: user.id }] },
      },
    });
    await prisma.organisation.update({ where: { id: organisationId }, data: { saved: true } });
    if (ownerId !== user.id) await notify(ownerId, "Pursuit assigned to you", title, `/pipeline/${p.id}`);
    await audit(user.id, "pursuit.create", "Pursuit", p.id);
    revalidatePath("/pipeline");
    return { redirectTo: `/pipeline/${p.id}`, notice: "Pursuit created." };
  });
}

export async function updatePursuit(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/pipeline/${id}`, async () => {
    const user = await requirePermission("pursuit:write");
    const before = await prisma.pursuit.findUniqueOrThrow({ where: { id } });
    const stage = str(fd, "stage") as PursuitStage;
    const ownerId = optStr(fd, "ownerId");
    if (ownerId !== before.ownerId) await requirePermission("pursuit:assign");
    const value = parseValue(str(fd, "estimatedValue"));
    const changes: string[] = [];
    const dueDate = optDate(fd, "dueDate");
    if (stage && stage !== before.stage) changes.push(`Stage: ${STAGE_LABELS[before.stage]} → ${STAGE_LABELS[stage]}`);
    if (ownerId !== before.ownerId) changes.push("Owner changed");
    if ((dueDate?.getTime() ?? null) !== (before.dueDate?.getTime() ?? null)) changes.push(`Due date: ${dueDate ? dueDate.toISOString().slice(0, 10) : "cleared"}`);
    if ((optStr(fd, "nextAction") ?? null) !== before.nextAction) changes.push(`Next action: ${optStr(fd, "nextAction") ?? "cleared"}`);
    if ((value ?? null) !== (before.estimatedValue?.toString() ?? null)) changes.push("Estimated value updated (user-entered)");
    if (["WON", "LOST"].includes(stage) && !optStr(fd, "outcomeReason")) throw new Error("Record a reason when closing a pursuit as Won or Lost.");
    await prisma.pursuit.update({
      where: { id },
      data: {
        title: str(fd, "title") || before.title,
        practice: optStr(fd, "practice"),
        sector: optStr(fd, "sector"),
        description: optStr(fd, "description"),
        evidence: optStr(fd, "evidence"),
        notes: optStr(fd, "notes"),
        priority: (PRIORITIES as readonly string[]).includes(str(fd, "priority")) ? (str(fd, "priority") as Priority) : before.priority,
        stage: (PURSUIT_STAGES as readonly string[]).includes(stage) ? stage : before.stage,
        ownerId,
        estimatedValue: value,
        valueEnteredById: value && value !== before.estimatedValue?.toString() ? user.id : before.valueEnteredById,
        nextAction: optStr(fd, "nextAction"),
        dueDate,
        outcomeReason: optStr(fd, "outcomeReason"),
        activities: changes.length ? { create: [{ type: changes.some((c) => c.startsWith("Stage")) ? "STAGE_CHANGE" : "UPDATE", message: changes.join("; "), userId: user.id }] } : undefined,
      },
    });
    if (ownerId && ownerId !== before.ownerId && ownerId !== user.id) await notify(ownerId, "Pursuit assigned to you", before.title, `/pipeline/${id}`);
    await audit(user.id, "pursuit.update", "Pursuit", id, { changes });
    return "Pursuit updated.";
  });
}

/** Used by the Kanban board. */
export async function movePursuit(id: string, stage: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const user = await requirePermission("pursuit:write");
    if (!(PURSUIT_STAGES as readonly string[]).includes(stage)) return { ok: false, error: "Invalid stage" };
    if (stage === "WON" || stage === "LOST") return { ok: false, error: "Open the pursuit to close it as Won/Lost with a reason." };
    const before = await prisma.pursuit.findUniqueOrThrow({ where: { id } });
    if (before.stage === stage) return { ok: true };
    await prisma.pursuit.update({
      where: { id },
      data: { stage: stage as PursuitStage, activities: { create: [{ type: "STAGE_CHANGE", message: `Stage: ${STAGE_LABELS[before.stage]} → ${STAGE_LABELS[stage]}`, userId: user.id }] } },
    });
    await audit(user.id, "pursuit.move", "Pursuit", id, { from: before.stage, to: stage });
    revalidatePath("/pipeline");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function addComment(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/pipeline/${id}#activity`, async () => {
    const user = await requirePermission("pursuit:write");
    const message = str(fd, "message");
    if (!message) throw new Error("Comment cannot be empty.");
    await prisma.pipelineActivity.create({ data: { pursuitId: id, userId: user.id, type: "COMMENT", message: message.slice(0, 4000) } });
    const p = await prisma.pursuit.findUniqueOrThrow({ where: { id }, include: { collaborators: true } });
    const recipients = new Set([p.ownerId, ...p.collaborators.map((c) => c.userId)].filter((u): u is string => !!u && u !== user.id));
    for (const r of recipients) await prisma.alert.create({ data: { userId: r, type: "COMMENT", title: `New comment on ${p.title}`, message: message.slice(0, 200), link: `/pipeline/${id}` } });
    return "Comment added.";
  });
}

export async function addCollaborator(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/pipeline/${id}`, async () => {
    const user = await requirePermission("pursuit:assign");
    const userId = str(fd, "userId");
    if (!userId) throw new Error("Choose a team member.");
    await prisma.pursuitCollaborator.upsert({ where: { pursuitId_userId: { pursuitId: id, userId } }, create: { pursuitId: id, userId }, update: {} });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.pipelineActivity.create({ data: { pursuitId: id, userId: user.id, type: "ASSIGNMENT", message: `${u.name} added as collaborator` } });
    if (userId !== user.id) await notify(userId, "Added to a pursuit", `You were added as a collaborator`, `/pipeline/${id}`);
    await audit(user.id, "pursuit.add_collaborator", "Pursuit", id, { userId });
    return "Collaborator added.";
  });
}

export async function removeCollaborator(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/pipeline/${id}`, async () => {
    const user = await requirePermission("pursuit:assign");
    await prisma.pursuitCollaborator.delete({ where: { pursuitId_userId: { pursuitId: id, userId: str(fd, "userId") } } });
    await audit(user.id, "pursuit.remove_collaborator", "Pursuit", id, { userId: str(fd, "userId") });
    return "Collaborator removed.";
  });
}

export async function deletePursuit(fd: FormData) {
  return runAction("/pipeline", async () => {
    const user = await requirePermission("pursuit:assign");
    await prisma.pursuit.delete({ where: { id: str(fd, "id") } });
    await audit(user.id, "pursuit.delete", "Pursuit", str(fd, "id"));
    return { redirectTo: "/pipeline", notice: "Pursuit deleted." };
  });
}
