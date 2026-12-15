"use server";
import type { OutreachType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runAction, str, optStr } from "@/lib/action-utils";
import { checkSuppression, createDraft } from "@/lib/outreach";
import { OUTREACH_TYPE_LABELS } from "@/lib/constants";

export async function generateDraft(fd: FormData) {
  const organisationId = str(fd, "organisationId");
  return runAction(`/outreach?organisationId=${organisationId}`, async () => {
    const user = await requirePermission("outreach:draft");
    const type = str(fd, "type") as OutreachType;
    if (!OUTREACH_TYPE_LABELS[type]) throw new Error("Choose a draft type.");
    if (!organisationId) throw new Error("Choose a company.");
    const d = await createDraft(
      { organisationId, type, pursuitId: optStr(fd, "pursuitId"), stakeholderId: optStr(fd, "stakeholderId"), serviceId: optStr(fd, "serviceId"), senderName: user.name, userContext: optStr(fd, "context") ?? undefined },
      user.id,
    );
    await audit(user.id, "outreach.generate", "OutreachDraft", d.id, { type, generatedBy: d.generatedBy });
    if (d.pursuitId) await prisma.pipelineActivity.create({ data: { pursuitId: d.pursuitId, userId: user.id, type: "OUTREACH", message: `${OUTREACH_TYPE_LABELS[type]} drafted (awaiting review)` } });
    return { redirectTo: `/outreach/${d.id}`, notice: d.suppressionResult !== "Clear" ? "Draft created — WARNING: suppression or restriction applies; it cannot be approved." : "Draft created. Edit, then submit for approval." };
  });
}

export async function saveDraft(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/outreach/${id}`, async () => {
    const user = await requirePermission("outreach:draft");
    const d = await prisma.outreachDraft.findUniqueOrThrow({ where: { id } });
    if (["APPROVED", "SENT_MANUALLY"].includes(d.status)) throw new Error("Approved drafts are locked. Duplicate it to make changes.");
    const body = str(fd, "body");
    if (!body) throw new Error("Body cannot be empty.");
    await prisma.outreachDraft.update({ where: { id }, data: { subject: optStr(fd, "subject"), body, status: "DRAFT", approvedById: null, approvedAt: null } });
    await audit(user.id, "outreach.edit", "OutreachDraft", id);
    return "Draft saved.";
  });
}

export async function submitForApproval(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/outreach/${id}`, async () => {
    const user = await requirePermission("outreach:draft");
    const d = await prisma.outreachDraft.findUniqueOrThrow({ where: { id } });
    if (/\[[^\]]+\]/.test(d.body)) throw new Error("Replace all [placeholders] before submitting for approval.");
    await prisma.outreachDraft.update({ where: { id }, data: { status: "PENDING_APPROVAL" } });
    const approvers = await prisma.user.findMany({ where: { active: true, role: { in: ["ADMIN", "PARTNER", "BD_MANAGER"] }, id: { not: user.id } } });
    for (const a of approvers) await prisma.alert.create({ data: { userId: a.id, type: "APPROVAL", title: "Outreach awaiting approval", message: OUTREACH_TYPE_LABELS[d.type], link: `/outreach/${id}` } });
    await audit(user.id, "outreach.submit", "OutreachDraft", id);
    return "Submitted for approval.";
  });
}

export async function decideDraft(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/outreach/${id}`, async () => {
    const user = await requirePermission("outreach:approve");
    const d = await prisma.outreachDraft.findUniqueOrThrow({ where: { id } });
    const decision = str(fd, "decision");
    if (decision !== "APPROVED" && decision !== "REJECTED") throw new Error("Choose Approve or Reject.");
    if (d.status !== "PENDING_APPROVAL") throw new Error("Only drafts awaiting approval can be approved or rejected.");
    if (decision === "APPROVED") {
      if (d.createdById === user.id && user.role !== "ADMIN") throw new Error("Four-eyes rule: a different approver must review drafts you created.");
      const sup = await checkSuppression(d.organisationId, d.stakeholderId);
      if (sup.suppressed) {
        await prisma.outreachDraft.update({ where: { id }, data: { suppressionResult: sup.reasons.join(" ") } });
        throw new Error(`Cannot approve: ${sup.reasons.join(" ")}`);
      }
    }
    await prisma.outreachDraft.update({
      where: { id },
      data: decision === "APPROVED"
        ? { status: "APPROVED", approvedById: user.id, approvedAt: new Date(), reviewComment: optStr(fd, "comment"), suppressionResult: "Clear", suppressionChecked: true }
        : { status: "REJECTED", reviewComment: optStr(fd, "comment") },
    });
    if (d.createdById && d.createdById !== user.id) await prisma.alert.create({ data: { userId: d.createdById, type: "APPROVAL", title: `Outreach ${decision === "APPROVED" ? "approved" : "rejected"}`, message: optStr(fd, "comment") ?? OUTREACH_TYPE_LABELS[d.type], link: `/outreach/${id}` } });
    await audit(user.id, decision === "APPROVED" ? "outreach.approve" : "outreach.reject", "OutreachDraft", id, { comment: optStr(fd, "comment") });
    return decision === "APPROVED" ? "Approved. The draft can now be sent manually by the relationship owner." : "Draft rejected.";
  });
}

export async function markSent(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/outreach/${id}`, async () => {
    const user = await requirePermission("outreach:draft");
    const d = await prisma.outreachDraft.findUniqueOrThrow({ where: { id } });
    if (d.status !== "APPROVED") throw new Error("Only approved drafts can be marked as sent.");
    const sup = await checkSuppression(d.organisationId, d.stakeholderId);
    if (sup.suppressed) throw new Error(`Suppression now applies: ${sup.reasons.join(" ")}`);
    await prisma.outreachDraft.update({ where: { id }, data: { status: "SENT_MANUALLY" } });
    if (d.pursuitId) await prisma.pipelineActivity.create({ data: { pursuitId: d.pursuitId, userId: user.id, type: "OUTREACH", message: `${OUTREACH_TYPE_LABELS[d.type]} sent manually by ${user.name}` } });
    await audit(user.id, "outreach.sent_manually", "OutreachDraft", id);
    return "Recorded as sent.";
  });
}
