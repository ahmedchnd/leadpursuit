"use server";
import { revalidatePath } from "next/cache";
import type { Prisma, RelationshipStatus, ResearchStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runAction, str, optStr, optInt, list } from "@/lib/action-utils";
import { upsertOrganisation } from "@/lib/companies";
import { csvToObjects } from "@/lib/providers/csv";
import { normalizeCompanyNumber, extractDomain, contentHash } from "@/lib/normalize";
import { refreshFromCompaniesHouse, companiesHouseClient } from "@/lib/research";
import { scoreOrganisation } from "@/lib/scoring-service";
import { generateBriefing } from "@/lib/briefing";
import { SECTORS } from "@/lib/constants";
import { storeSignals } from "@/lib/signals/ingest";

const REL: RelationshipStatus[] = ["NEW_PROSPECT", "EXISTING_CLIENT", "FORMER_CLIENT", "RESTRICTED"];

export async function saveFromCompaniesHouse(fd: FormData) {
  const back = str(fd, "back") || "/prospects";
  return runAction(back, async () => {
    const user = await requirePermission("company:write");
    const number = normalizeCompanyNumber(str(fd, "companyNumber"));
    if (!number) throw new Error("Invalid company number.");
    const client = await companiesHouseClient();
    const profile = await client.profile(number);
    const sector = optStr(fd, "sector");
    const r = await upsertOrganisation({ ...profile, sector: profile.sector ?? sector }, { saved: true, ownerId: user.id });
    await audit(user.id, r.created ? "company.create" : "company.save", "Organisation", r.id, { source: "companies-house", number });
    await scoreOrganisation(r.id, user.id);
    revalidatePath("/prospects");
    return `${profile.name} saved${r.matchedBy ? ` (matched existing record by ${r.matchedBy.replace("_", " ")})` : ""}.`;
  });
}

export async function createCompanyManually(fd: FormData) {
  return runAction("/prospects", async () => {
    const user = await requirePermission("company:write");
    const name = str(fd, "name");
    if (!name) throw new Error("Company name is required.");
    const rel = str(fd, "relationshipStatus") as RelationshipStatus;
    const r = await upsertOrganisation(
      {
        providerKey: "user",
        name,
        companyNumber: optStr(fd, "companyNumber"),
        website: optStr(fd, "website"),
        sector: optStr(fd, "sector"),
        country: optStr(fd, "country") ?? "United Kingdom",
        employeeCount: optInt(fd, "employeeCount"),
        sicCodes: [],
        sourceUrl: null,
      },
      { saved: true, ownerId: user.id, relationshipStatus: REL.includes(rel) ? rel : "NEW_PROSPECT" },
    );
    if (optInt(fd, "employeeCount") != null) await prisma.organisation.update({ where: { id: r.id }, data: { employeeCountSource: "User-entered" } });
    await audit(user.id, "company.create_manual", "Organisation", r.id);
    await scoreOrganisation(r.id, user.id);
    return { redirectTo: `/companies/${r.id}`, notice: r.created ? "Company created." : `Matched an existing company (${r.matchedBy}).` };
  });
}

export async function importCsv(fd: FormData) {
  return runAction("/prospects", async () => {
    const user = await requirePermission("company:write");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose a CSV file to import.");
    if (file.size > 5 * 1024 * 1024) throw new Error("CSV files are limited to 5 MB.");
    const rows = csvToObjects(await file.text());
    if (!rows.length) throw new Error("The CSV file has no data rows.");
    if (!("name" in rows[0])) throw new Error("The CSV must have a 'name' column.");
    let created = 0;
    let matched = 0;
    let skipped = 0;
    for (const r of rows.slice(0, 2000)) {
      if (!r.name) {
        skipped++;
        continue;
      }
      const rel = (r.relationship_status ?? "").toUpperCase() as RelationshipStatus;
      const emp = r.employee_count ? Number(r.employee_count.replace(/[,\s]/g, "")) : null;
      const res = await upsertOrganisation(
        {
          providerKey: "csv-upload",
          name: r.name,
          companyNumber: r.company_number || null,
          website: r.website || r.domain || null,
          sector: SECTORS.find((s) => s.toLowerCase() === (r.sector ?? "").toLowerCase()) ?? (r.sector || null),
          country: r.country || null,
          region: r.region || null,
          locality: r.locality || null,
          employeeCount: emp != null && Number.isFinite(emp) ? emp : null,
          sicCodes: [],
          sourceUrl: null,
          raw: { importedFile: file.name },
        },
        { saved: true, ownerId: user.id, relationshipStatus: REL.includes(rel) ? rel : undefined },
      );
      if (res.created) created++;
      else matched++;
    }
    await audit(user.id, "company.import_csv", "Organisation", null, { file: file.name, rows: rows.length, created, matched, skipped });
    revalidatePath("/prospects");
    return `Imported ${rows.length} row(s): ${created} new, ${matched} matched to existing records, ${skipped} skipped.`;
  });
}

export async function toggleSaved(fd: FormData) {
  const id = str(fd, "id");
  return runAction(str(fd, "back") || `/companies/${id}`, async () => {
    const user = await requirePermission("company:write");
    const org = await prisma.organisation.findUniqueOrThrow({ where: { id } });
    await prisma.organisation.update({ where: { id }, data: { saved: !org.saved, ownerId: org.ownerId ?? user.id } });
    await audit(user.id, org.saved ? "company.unsave" : "company.save", "Organisation", id);
    return org.saved ? "Removed from saved companies." : "Company saved.";
  });
}

export async function updateCompany(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/companies/${id}`, async () => {
    const user = await requirePermission("company:write");
    const before = await prisma.organisation.findUniqueOrThrow({ where: { id } });
    const rel = str(fd, "relationshipStatus") as RelationshipStatus;
    const rs = str(fd, "researchStatus") as ResearchStatus;
    const emp = optInt(fd, "employeeCount");
    const website = optStr(fd, "website");
    const data: Prisma.OrganisationUncheckedUpdateInput = {
      sector: optStr(fd, "sector"),
      subSector: optStr(fd, "subSector"),
      description: optStr(fd, "description"),
      website,
      domain: extractDomain(website),
      employeeCount: emp,
      employeeCountSource: emp != null && emp !== before.employeeCount ? "User-entered" : before.employeeCountSource,
      revenueBand: optStr(fd, "revenueBand"),
      revenueSource: optStr(fd, "revenueBand") ? optStr(fd, "revenueSource") ?? "User-entered" : null,
      strategyNotes: optStr(fd, "strategyNotes"),
      ownerId: optStr(fd, "ownerId"),
      researchStatus: ["NOT_STARTED", "IN_PROGRESS", "COMPLETE"].includes(rs) ? rs : before.researchStatus,
    };
    if (REL.includes(rel) && rel !== before.relationshipStatus) {
      if (rel === "RESTRICTED" || before.relationshipStatus === "RESTRICTED") await requirePermission("company:restrict");
      data.relationshipStatus = rel;
    }
    const num = optStr(fd, "companyNumber");
    if (num) {
      const n = normalizeCompanyNumber(num);
      if (!n) throw new Error("Invalid Companies House number.");
      const taken = await prisma.organisationIdentifier.findUnique({ where: { scheme_value: { scheme: "COMPANIES_HOUSE", value: n } } });
      if (taken && taken.organisationId !== id) throw new Error("That company number belongs to another record — merge duplicates instead.");
      if (!taken) await prisma.organisationIdentifier.create({ data: { organisationId: id, scheme: "COMPANIES_HOUSE", value: n } });
    }
    await prisma.organisation.update({ where: { id }, data });
    await prisma.researchNote.create({ data: { organisationId: id, userId: user.id, action: "Profile updated" } });
    await audit(user.id, "company.update", "Organisation", id);
    return "Company updated.";
  });
}

export async function setRestriction(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/companies/${id}`, async () => {
    const user = await requirePermission("company:restrict");
    const restricted = str(fd, "restricted") === "true";
    await prisma.organisation.update({ where: { id }, data: { restricted, restrictionNote: restricted ? optStr(fd, "note") : null } });
    await audit(user.id, restricted ? "company.restrict" : "company.unrestrict", "Organisation", id, { note: optStr(fd, "note") });
    return restricted ? "Account restricted. Outreach is blocked." : "Restriction removed.";
  });
}

export async function refreshCompaniesHouse(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/companies/${id}`, async () => {
    const user = await requirePermission("company:write");
    const r = await refreshFromCompaniesHouse(id, user.id);
    await audit(user.id, "company.refresh_ch", "Organisation", id);
    return `Companies House refreshed: ${r.officers} current officers, ${r.signalsCreated} new signal(s).`;
  });
}

export async function rescoreCompany(fd: FormData) {
  const id = str(fd, "id");
  return runAction(str(fd, "back") || `/companies/${id}`, async () => {
    const user = await requirePermission("score:review");
    const s = await scoreOrganisation(id, user.id);
    await audit(user.id, "score.compute", "Organisation", id, { total: s.total });
    return `Rescored: ${s.summary}`;
  });
}

export async function createBriefing(fd: FormData) {
  const id = str(fd, "id");
  return runAction(`/companies/${id}`, async () => {
    const user = await requirePermission("company:write");
    const b = await generateBriefing(id, user.id);
    await audit(user.id, "briefing.generate", "Organisation", id, { generatedBy: b.generatedBy });
    return { redirectTo: `/companies/${id}/briefing`, notice: "Briefing generated." };
  });
}

export async function addStakeholder(fd: FormData) {
  const id = str(fd, "organisationId");
  return runAction(`/companies/${id}#stakeholders`, async () => {
    const user = await requirePermission("company:write");
    const roleTitle = str(fd, "roleTitle");
    if (!roleTitle) throw new Error("Role title is required.");
    const verified = str(fd, "verified") === "on";
    const source = optStr(fd, "verificationSource");
    if (verified && !source) throw new Error("A verification source is required to mark a contact as verified.");
    const s = await prisma.stakeholder.create({
      data: {
        organisationId: id,
        roleTitle,
        persona: optStr(fd, "persona"),
        name: optStr(fd, "name"),
        businessEmail: optStr(fd, "businessEmail")?.toLowerCase() ?? null,
        linkedinUrl: optStr(fd, "linkedinUrl"),
        verified,
        verificationSource: source,
        sourceUrl: optStr(fd, "sourceUrl"),
        lawfulBasis: optStr(fd, "lawfulBasis") ?? "Legitimate interests – B2B business development",
      },
    });
    await audit(user.id, "stakeholder.create", "Stakeholder", s.id);
    return "Stakeholder added.";
  });
}

export async function deleteStakeholder(fd: FormData) {
  const id = str(fd, "organisationId");
  return runAction(`/companies/${id}#stakeholders`, async () => {
    const user = await requirePermission("company:write");
    await prisma.stakeholder.delete({ where: { id: str(fd, "stakeholderId") } });
    await audit(user.id, "stakeholder.delete", "Stakeholder", str(fd, "stakeholderId"));
    return "Stakeholder deleted.";
  });
}

export async function addRelationship(fd: FormData) {
  const id = str(fd, "organisationId");
  return runAction(`/companies/${id}#relationships`, async () => {
    const user = await requirePermission("company:write");
    const strength = str(fd, "strength");
    if (!["WEAK", "MODERATE", "STRONG"].includes(strength)) throw new Error("Choose a relationship strength.");
    await prisma.relationship.create({
      data: { organisationId: id, userId: optStr(fd, "userId") ?? user.id, stakeholderId: optStr(fd, "stakeholderId"), type: str(fd, "type") || "PERSONAL", strength, source: "USER_ENTERED", notes: optStr(fd, "notes") },
    });
    await audit(user.id, "relationship.create", "Organisation", id);
    return "Relationship recorded.";
  });
}

export async function addDocument(fd: FormData) {
  const id = str(fd, "organisationId");
  return runAction(`/companies/${id}#documents`, async () => {
    const user = await requirePermission("company:write");
    const classification = str(fd, "classification") as "PUBLIC" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
    if (!["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"].includes(classification)) throw new Error("Choose a classification.");
    if (classification === "CONFIDENTIAL" || classification === "RESTRICTED") {
      await requirePermission("document:confidential");
      if (str(fd, "authorised") !== "on") throw new Error("Confirm that ingestion of confidential information is authorised by your organisation.");
    }
    const title = str(fd, "title");
    if (!title) throw new Error("Title is required.");
    const url = optStr(fd, "url");
    await prisma.researchDocument.create({
      data: {
        organisationId: id,
        title,
        url,
        publisher: optStr(fd, "publisher"),
        publishedAt: str(fd, "publishedAt") ? new Date(str(fd, "publishedAt")) : null,
        excerpt: optStr(fd, "excerpt"),
        providerKey: "user",
        classification,
        contentHash: contentHash(id, title, url, String(Date.now())),
      },
    });
    await audit(user.id, "document.create", "Organisation", id, { classification });
    return "Research document added.";
  });
}

export async function addManualSignal(fd: FormData) {
  const id = str(fd, "organisationId");
  return runAction(`/companies/${id}`, async () => {
    const user = await requirePermission("signal:ingest");
    const title = str(fd, "title");
    const sourceUrl = optStr(fd, "sourceUrl");
    if (!title) throw new Error("Title is required.");
    const reliability = str(fd, "reliability") as "official" | "reputable" | "aggregated" | "user";
    const r = await storeSignals(
      [
        {
          providerKey: "user",
          title,
          description: optStr(fd, "description"),
          sourceUrl,
          sourcePublisher: optStr(fd, "publisher") ?? (sourceUrl ? extractDomain(sourceUrl) : "User hypothesis"),
          publishedAt: str(fd, "publishedAt") ? new Date(str(fd, "publishedAt")) : null,
          isCompanyAnnouncement: str(fd, "companyAnnouncement") === "on",
          sourceReliability: sourceUrl ? (["official", "reputable", "aggregated"].includes(reliability) ? reliability : "aggregated") : "user",
        },
      ],
      { organisationId: id },
    );
    await audit(user.id, "signal.create_manual", "Organisation", id);
    if (!r.created) throw new Error("This signal already exists (duplicate source URL).");
    await scoreOrganisation(id, user.id);
    return "Signal recorded and company rescored.";
  });
}

export async function saveSearch(fd: FormData) {
  return runAction("/prospects", async () => {
    const user = await requirePermission("company:read");
    const name = str(fd, "name");
    if (!name) throw new Error("Name the search.");
    const criteria = JSON.parse(str(fd, "criteria") || "{}") as Prisma.InputJsonValue;
    await prisma.savedSearch.create({ data: { userId: user.id, name, criteria } });
    return "Search saved.";
  });
}

export async function deleteSavedSearch(fd: FormData) {
  return runAction("/prospects", async () => {
    const user = await requirePermission("company:read");
    await prisma.savedSearch.deleteMany({ where: { id: str(fd, "id"), userId: user.id } });
    return "Saved search deleted.";
  });
}

export async function mergeCompanies(fd: FormData) {
  const keepId = str(fd, "keepId");
  return runAction(`/companies/${keepId}`, async () => {
    const user = await requirePermission("company:restrict");
    const dropId = str(fd, "dropId");
    if (!dropId || dropId === keepId) throw new Error("Choose a different record to merge.");
    await prisma.$transaction(async (tx) => {
      for (const model of ["organisationIdentifier", "companySource", "researchDocument", "researchNote", "signal", "stakeholder", "relationship", "lead", "pursuit", "outreachDraft", "monitoredSource", "companyBriefing", "suppressionRecord"] as const) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (tx[model] as any).updateMany({ where: { organisationId: dropId }, data: { organisationId: keepId } });
      }
      await tx.organisation.delete({ where: { id: dropId } });
    });
    await audit(user.id, "company.merge", "Organisation", keepId, { merged: dropId, tags: list(fd, "tags") });
    return "Duplicate merged into this record.";
  });
}
