"use server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { runAction, str } from "@/lib/action-utils";
import { generateBooleanQueries, type BooleanInputs } from "@/lib/boolean";

export async function saveBooleanSearch(fd: FormData) {
  const qs = str(fd, "qs");
  return runAction(`/boolean?${qs}`, async () => {
    const user = await requirePermission("company:read");
    const inputs = JSON.parse(str(fd, "inputs")) as BooleanInputs;
    const outputs = generateBooleanQueries(inputs);
    await prisma.booleanSearch.create({
      data: { userId: user.id, name: str(fd, "name") || `${inputs.service} – ${inputs.industry}`, inputs: inputs as unknown as Prisma.InputJsonValue, outputs: outputs as unknown as Prisma.InputJsonValue },
    });
    return "Boolean search set saved.";
  });
}
