"use server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runAction, str, optStr, list, optInt } from "@/lib/action-utils";
import { encryptSecret, hint } from "@/lib/crypto";
import { getProvider } from "@/lib/providers/registry";
import { providerRuntime, recordProviderStatus } from "@/lib/providers/config";
import { CompaniesHouseClient } from "@/lib/providers/companies-house";
import { fetchFtsReleases } from "@/lib/providers/find-a-tender";
import { searchGdelt } from "@/lib/providers/news-gdelt";
import { setSetting, DEFAULT_RETENTION } from "@/lib/settings";
import { runStructured } from "@/lib/ai/client";
import { loadDemoData, removeDemoData } from "@/lib/demo";
import { ROLE_LABELS } from "@/lib/constants";

// ───────── Integrations ─────────

export async function saveIntegration(fd: FormData) {
  const key = str(fd, "providerKey");
  return runAction("/settings/integrations", async () => {
    const user = await requirePermission("integration:manage");
    const def = getProvider(key);
    if (!def) throw new Error("Unknown provider.");
    if (!def.implemented) throw new Error(`${def.name} is not available in this release.`);
    const credential = str(fd, "credential");
    const settings: Record<string, unknown> = {};
    if (key === "news-gdelt") await setSetting("approvedPublishers", list(fd, "approvedPublishers"));
    if (key === "anthropic") {
      if (optStr(fd, "model")) settings.model = optStr(fd, "model");
      await setSetting("aiClassifyOnIngest", str(fd, "aiClassifyOnIngest") === "on");
    }
    const data: Prisma.IntegrationConfigUncheckedCreateInput = {
      providerKey: key,
      enabled: str(fd, "enabled") === "on",
      settings: settings as Prisma.InputJsonValue,
      ...(credential ? { credentialEncrypted: encryptSecret(credential), credentialHint: hint(credential), status: "NOT_CHECKED", lastError: null } : {}),
    };
    if (str(fd, "clearCredential") === "on") Object.assign(data, { credentialEncrypted: null, credentialHint: null, status: "NOT_CONFIGURED" });
    await prisma.integrationConfig.upsert({ where: { providerKey: key }, create: data, update: data });
    await audit(user.id, "integration.update", "IntegrationConfig", key, { enabled: data.enabled, credentialChanged: !!credential || str(fd, "clearCredential") === "on" });
    return `${def.name} settings saved.`;
  });
}

export async function testIntegration(fd: FormData) {
  const key = str(fd, "providerKey");
  return runAction("/settings/integrations", async () => {
    const user = await requirePermission("integration:manage");
    const rt = await providerRuntime(key);
    let message = "";
    try {
      if (key === "companies-house") {
        if (!rt.credential) throw new Error("No API key configured.");
        const r = await new CompaniesHouseClient(rt.credential).searchByName("bank", 1);
        message = `Connected — sample search returned ${r.length} result(s).`;
      } else if (key === "find-a-tender") {
        const r = await fetchFtsReleases({ keywords: [], cpvPrefixes: [], lookbackDays: 1 }, { maxPages: 1 });
        message = `Connected — ${r.length} release(s) updated in the last day.`;
      } else if (key === "news-gdelt") {
        const r = await searchGdelt('"digital transformation" sourcecountry:UK', { max: 5, timespan: "1week" });
        message = `Connected — ${r.length} article(s) returned.`;
      } else if (key === "anthropic") {
        const r = await runStructured(z.object({ ok: z.boolean() }), "Return {\"ok\": true}.", {}, 200);
        if (!r.ok) throw new Error(r.message);
        message = `Connected — model ${r.model}.`;
      } else {
        throw new Error("No connection test for this provider.");
      }
      await recordProviderStatus(key, true);
      await audit(user.id, "integration.test", "IntegrationConfig", key, { ok: true });
      return message;
    } catch (e) {
      await recordProviderStatus(key, false, (e as Error).message);
      await audit(user.id, "integration.test", "IntegrationConfig", key, { ok: false });
      throw new Error(`Connection test failed: ${(e as Error).message}`);
    }
  });
}

// ───────── Service catalogue ─────────

const ServiceSchema = z.object({
  name: z.string().min(2).max(120),
  practice: z.string().min(2).max(120),
  description: z.string().min(5).max(2000),
  targetChallenges: z.array(z.string().max(200)).default([]),
  industries: z.array(z.string().max(80)).default([]),
  buyerPersonas: z.array(z.string().max(80)).default([]),
  deliveryCapabilities: z.array(z.string().max(200)).default([]),
  approvedCredentials: z.array(z.string().max(500)).default([]),
  caseStudies: z.array(z.string().max(500)).default([]),
  triggerKeywords: z.array(z.string().max(80)).default([]),
  active: z.boolean().default(true),
});

function serviceFromForm(fd: FormData) {
  return ServiceSchema.parse({
    name: str(fd, "name"),
    practice: str(fd, "practice"),
    description: str(fd, "description"),
    targetChallenges: list(fd, "targetChallenges"),
    industries: list(fd, "industries"),
    buyerPersonas: list(fd, "buyerPersonas"),
    deliveryCapabilities: list(fd, "deliveryCapabilities"),
    approvedCredentials: str(fd, "approvedCredentials").split("\n").map((s) => s.trim()).filter(Boolean),
    caseStudies: str(fd, "caseStudies").split("\n").map((s) => s.trim()).filter(Boolean),
    triggerKeywords: list(fd, "triggerKeywords"),
    active: str(fd, "active") === "on",
  });
}

export async function saveService(fd: FormData) {
  const id = optStr(fd, "id");
  return runAction(id ? `/settings/services?edit=${id}` : "/settings/services", async () => {
    const user = await requirePermission("service:manage");
    let data;
    try {
      data = serviceFromForm(fd);
    } catch (e) {
      throw new Error(e instanceof z.ZodError ? `Invalid service: ${e.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` : "Invalid service.");
    }
    if (str(fd, "credentialsApproved") !== "on" && (data.approvedCredentials.length || data.caseStudies.length)) {
      throw new Error("Confirm that the credentials and case studies are approved for external use.");
    }
    const s = id
      ? await prisma.serviceOffering.update({ where: { id }, data: { ...data, isExample: false } })
      : await prisma.serviceOffering.create({ data });
    await audit(user.id, id ? "service.update" : "service.create", "ServiceOffering", s.id);
    return { redirectTo: "/settings/services", notice: `Service “${s.name}” saved.` };
  });
}

export async function deleteService(fd: FormData) {
  return runAction("/settings/services", async () => {
    const user = await requirePermission("service:manage");
    await prisma.serviceOffering.delete({ where: { id: str(fd, "id") } });
    await audit(user.id, "service.delete", "ServiceOffering", str(fd, "id"));
    return "Service deleted.";
  });
}

export async function importServices(fd: FormData) {
  return runAction("/settings/services", async () => {
    const user = await requirePermission("service:manage");
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) throw new Error("Choose a JSON file.");
    if (file.size > 2 * 1024 * 1024) throw new Error("Catalogue files are limited to 2 MB.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error("File is not valid JSON.");
    }
    const r = z.array(ServiceSchema).safeParse(Array.isArray(parsed) ? parsed : (parsed as { services?: unknown }).services);
    if (!r.success) throw new Error(`Invalid catalogue: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
    if (str(fd, "credentialsApproved") !== "on" && r.data.some((s) => s.approvedCredentials.length || s.caseStudies.length)) {
      throw new Error("Confirm that credentials and case studies in the file are approved for external use.");
    }
    for (const s of r.data) await prisma.serviceOffering.upsert({ where: { name: s.name }, create: s, update: { ...s, isExample: false } });
    await audit(user.id, "service.import", "ServiceOffering", null, { count: r.data.length, file: file.name });
    return `Imported ${r.data.length} service(s).`;
  });
}

// ───────── Users & teams ─────────

const ROLES = Object.keys(ROLE_LABELS) as Role[];

export async function createUser(fd: FormData) {
  return runAction("/settings/users", async () => {
    const admin = await requirePermission("user:manage");
    const email = str(fd, "email").toLowerCase();
    const password = str(fd, "password");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email.");
    if (password.length < 12) throw new Error("Initial password must be at least 12 characters.");
    const role = str(fd, "role") as Role;
    if (!ROLES.includes(role)) throw new Error("Choose a role.");
    const u = await prisma.user.create({ data: { email, name: str(fd, "name") || email, role, teamId: optStr(fd, "teamId"), passwordHash: await bcrypt.hash(password, 12) } });
    await audit(admin.id, "user.create", "User", u.id, { role });
    return "User created. Share the initial password securely and ask them to change it.";
  });
}

export async function updateUser(fd: FormData) {
  return runAction("/settings/users", async () => {
    const admin = await requirePermission("user:manage");
    const id = str(fd, "id");
    const role = str(fd, "role") as Role;
    if (!ROLES.includes(role)) throw new Error("Choose a role.");
    const active = str(fd, "active") === "on";
    if (id === admin.id && (role !== "ADMIN" || !active)) throw new Error("You cannot remove your own administrator access.");
    const before = await prisma.user.findUniqueOrThrow({ where: { id } });
    const revoke = before.role !== role || before.active !== active;
    await prisma.user.update({ where: { id }, data: { role, active, teamId: optStr(fd, "teamId"), ...(revoke ? { sessionVersion: { increment: 1 } } : {}) } });
    await audit(admin.id, "user.update", "User", id, { role, active });
    return revoke ? "User updated; their existing sessions were revoked." : "User updated.";
  });
}

export async function resetPassword(fd: FormData) {
  return runAction("/settings/users", async () => {
    const admin = await requirePermission("user:manage");
    const password = str(fd, "password");
    if (password.length < 12) throw new Error("Password must be at least 12 characters.");
    await prisma.user.update({ where: { id: str(fd, "id") }, data: { passwordHash: await bcrypt.hash(password, 12), sessionVersion: { increment: 1 } } });
    await audit(admin.id, "user.reset_password", "User", str(fd, "id"));
    return "Password reset and sessions revoked.";
  });
}

export async function createTeam(fd: FormData) {
  return runAction("/settings/users", async () => {
    const admin = await requirePermission("user:manage");
    const name = str(fd, "name");
    if (!name) throw new Error("Team name is required.");
    const t = await prisma.team.create({ data: { name, practice: optStr(fd, "practice") } });
    await audit(admin.id, "team.create", "Team", t.id);
    return "Team created.";
  });
}

// ───────── Suppression & privacy ─────────

export async function addSuppression(fd: FormData) {
  return runAction("/settings/privacy", async () => {
    const user = await requirePermission("suppression:manage");
    const email = optStr(fd, "email")?.toLowerCase() ?? null;
    const domain = optStr(fd, "domain")?.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? null;
    const personName = optStr(fd, "personName");
    if (!email && !domain && !personName) throw new Error("Provide an email, a domain or a person's name.");
    const expires = optInt(fd, "expiresDays");
    await prisma.suppressionRecord.create({
      data: { email, domain, personName, reason: str(fd, "reason") || "OPT_OUT", source: optStr(fd, "source") ?? "Manual entry", createdById: user.id, expiresAt: expires ? new Date(Date.now() + expires * 86400000) : null },
    });
    await audit(user.id, "suppression.create", "SuppressionRecord", null, { reason: str(fd, "reason") });
    return "Suppression record added.";
  });
}

export async function deleteSuppression(fd: FormData) {
  return runAction("/settings/privacy", async () => {
    const user = await requirePermission("privacy:manage");
    await prisma.suppressionRecord.delete({ where: { id: str(fd, "id") } });
    await audit(user.id, "suppression.delete", "SuppressionRecord", str(fd, "id"));
    return "Suppression record removed.";
  });
}

export async function saveRetention(fd: FormData) {
  return runAction("/settings/privacy", async () => {
    const user = await requirePermission("privacy:manage");
    const r = Object.fromEntries(Object.keys(DEFAULT_RETENTION).map((k) => [k, Math.max(30, optInt(fd, k) ?? DEFAULT_RETENTION[k as keyof typeof DEFAULT_RETENTION])]));
    await setSetting("retention", r);
    await setSetting("allowInternalDataToAi", str(fd, "allowInternalDataToAi") === "on");
    await audit(user.id, "privacy.retention_update", "AppSetting", "retention", r);
    return "Data protection settings saved.";
  });
}

export async function createDsr(fd: FormData) {
  return runAction("/settings/privacy", async () => {
    const user = await requirePermission("privacy:manage");
    const subject = str(fd, "subject");
    if (!subject) throw new Error("Identify the data subject (name or email).");
    const type = str(fd, "type");
    if (!["ACCESS", "CORRECTION", "DELETION", "OBJECTION"].includes(type)) throw new Error("Choose a request type.");
    const d = await prisma.dataSubjectRequest.create({ data: { type, subject, details: optStr(fd, "details"), createdById: user.id, dueAt: new Date(Date.now() + 30 * 86400000) } });
    await audit(user.id, "dsr.create", "DataSubjectRequest", d.id, { type });
    return { redirectTo: `/settings/privacy?dsr=${d.id}`, notice: "Request logged. Statutory deadline: one calendar month." };
  });
}

export async function eraseSubject(fd: FormData) {
  const dsrId = str(fd, "dsrId");
  return runAction(`/settings/privacy?dsr=${dsrId}`, async () => {
    const user = await requirePermission("privacy:manage");
    const ids = fd.getAll("stakeholderIds").map(String);
    if (!ids.length) throw new Error("Select the records to erase.");
    const stakeholders = await prisma.stakeholder.findMany({ where: { id: { in: ids } } });
    await prisma.stakeholder.deleteMany({ where: { id: { in: ids } } });
    // Suppress future processing so the person is not re-ingested or contacted.
    for (const s of stakeholders) {
      await prisma.suppressionRecord.create({ data: { email: s.businessEmail, personName: s.name, organisationId: s.organisationId, reason: "ERASURE_REQUEST", source: `Data subject request ${dsrId}`, createdById: user.id } });
    }
    await prisma.dataSubjectRequest.update({ where: { id: dsrId }, data: { status: "COMPLETED", completedAt: new Date(), resolution: `Erased ${ids.length} stakeholder record(s); suppression records created.` } });
    await audit(user.id, "dsr.erase", "DataSubjectRequest", dsrId, { erased: ids.length });
    return `Erased ${ids.length} record(s) and added suppression.`;
  });
}

export async function updateDsr(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/settings/privacy?dsr=${id}`, async () => {
    const user = await requirePermission("privacy:manage");
    const status = str(fd, "status");
    await prisma.dataSubjectRequest.update({ where: { id }, data: { status, resolution: optStr(fd, "resolution"), completedAt: ["COMPLETED", "REJECTED"].includes(status) ? new Date() : null } });
    await audit(user.id, "dsr.update", "DataSubjectRequest", id, { status });
    return "Request updated.";
  });
}

// ───────── Demo data ─────────

export async function toggleDemo(fd: FormData) {
  return runAction("/settings/demo", async () => {
    const user = await requirePermission("integration:manage");
    const show = str(fd, "show") === "true";
    await setSetting("showDemo", show);
    await audit(user.id, "demo.toggle", "AppSetting", "showDemo", { show });
    return show ? "Demo records are visible." : "Demo records are hidden.";
  });
}

export async function loadDemo() {
  return runAction("/settings/demo", async () => {
    const user = await requirePermission("integration:manage");
    const r = await loadDemoData();
    await setSetting("showDemo", true);
    await audit(user.id, "demo.load", "AppSetting", "demo", r);
    return `Fictional demo dataset loaded: ${r.companies} companies, ${r.signals} new signals, ${r.pursuits} new pursuits.`;
  });
}

export async function removeDemo() {
  return runAction("/settings/demo", async () => {
    const user = await requirePermission("integration:manage");
    const r = await removeDemoData();
    await audit(user.id, "demo.remove", "AppSetting", "demo", r);
    return `Removed demo data: ${r.organisations} companies, ${r.pursuits} pursuits, ${r.users} demo users.`;
  });
}
