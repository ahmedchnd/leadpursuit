import { prisma } from "./db";
import type { Prisma } from "@prisma/client";

export async function audit(
  userId: string | null | undefined,
  action: string,
  entityType: string,
  entityId?: string | null,
  details?: Prisma.InputJsonValue,
) {
  await prisma.auditLog.create({
    data: { userId: userId ?? null, action, entityType, entityId: entityId ?? null, details },
  });
}
