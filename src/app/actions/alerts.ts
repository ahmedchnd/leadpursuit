"use server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { runAction } from "@/lib/action-utils";
import { generateDueDateAlerts } from "@/lib/jobs";

export async function markAllRead() {
  return runAction("/alerts", async () => {
    const user = await requireUser();
    await prisma.alert.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
    return "All alerts marked as read.";
  });
}

export async function checkDueDates() {
  return runAction("/alerts", async () => {
    await requireUser();
    const r = await generateDueDateAlerts();
    return `${r.created} new due-date reminder(s).`;
  });
}
