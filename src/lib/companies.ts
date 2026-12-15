import "server-only";
import { prisma } from "./db";
import type { NormalizedCompany } from "./providers/types";
import { extractDomain, matchIdentity, normalizeCompanyName, normalizeCompanyNumber } from "./normalize";
import type { Prisma, RelationshipStatus } from "@prisma/client";

export type UpsertResult = { id: string; created: boolean; matchedBy: string | null };

/** Finds an existing organisation for an incoming company using identifiers first, then names. */
export async function findExistingOrganisation(q: { name: string; companyNumber?: string | null; domain?: string | null }) {
  const num = q.companyNumber ? normalizeCompanyNumber(q.companyNumber) : null;
  if (num) {
    const id = await prisma.organisationIdentifier.findUnique({ where: { scheme_value: { scheme: "COMPANIES_HOUSE", value: num } } });
    if (id) return { id: id.organisationId, method: "company_number" };
  }
  const dom = extractDomain(q.domain);
  if (dom) {
    const o = await prisma.organisation.findFirst({ where: { domain: dom }, select: { id: true } });
    if (o) return { id: o.id, method: "domain" };
  }
  const norm = normalizeCompanyName(q.name);
  if (!norm) return null;
  const firstToken = norm.split(" ")[0];
  const candidates = await prisma.organisation.findMany({
    where: { normalizedName: { startsWith: firstToken } },
    select: { id: true, name: true, domain: true, identifiers: { where: { scheme: "COMPANIES_HOUSE" }, select: { value: true } } },
    take: 200,
  });
  const m = matchIdentity(
    { name: q.name, companyNumber: num, domain: dom },
    candidates.map((c) => ({ id: c.id, name: c.name, domain: c.domain, companyNumber: c.identifiers[0]?.value ?? null })),
  );
  return m ? { id: m.id, method: m.method } : null;
}

/** Creates or enriches an organisation from a provider record, recording identifiers and provenance. */
export async function upsertOrganisation(
  c: NormalizedCompany,
  opts: { saved?: boolean; ownerId?: string | null; relationshipStatus?: RelationshipStatus; isDemo?: boolean } = {},
): Promise<UpsertResult> {
  const existing = await findExistingOrganisation({ name: c.name, companyNumber: c.companyNumber, domain: c.website });
  const num = c.companyNumber ? normalizeCompanyNumber(c.companyNumber) : null;
  const domain = extractDomain(c.website);
  const data: Prisma.OrganisationUncheckedUpdateInput = {
    ...(c.status ? { companyStatus: c.status } : {}),
    ...(c.type ? { companyType: c.type } : {}),
    ...(c.incorporationDate ? { incorporationDate: new Date(c.incorporationDate) } : {}),
    ...(c.sicCodes.length ? { sicCodes: c.sicCodes } : {}),
    ...(c.locality ? { locality: c.locality } : {}),
    ...(c.region ? { region: c.region } : {}),
    ...(c.postcode ? { postcode: c.postcode } : {}),
    ...(c.country ? { country: c.country } : {}),
    ...(c.description ? { description: c.description } : {}),
    ...(c.employeeCount != null ? { employeeCount: c.employeeCount, employeeCountSource: c.providerKey } : {}),
  };
  let id: string;
  let created = false;
  if (existing) {
    id = existing.id;
    const current = await prisma.organisation.findUniqueOrThrow({ where: { id } });
    await prisma.organisation.update({
      where: { id },
      data: {
        ...data,
        ...(c.sector && !current.sector ? { sector: c.sector } : {}),
        ...(domain && !current.domain ? { domain, website: c.website } : {}),
        ...(opts.saved ? { saved: true } : {}),
        ...(opts.ownerId && !current.ownerId ? { ownerId: opts.ownerId } : {}),
      },
    });
  } else {
    const org = await prisma.organisation.create({
      data: {
        ...(data as Prisma.OrganisationUncheckedCreateInput),
        name: c.name,
        normalizedName: normalizeCompanyName(c.name),
        sector: c.sector ?? null,
        website: c.website ?? null,
        domain,
        saved: opts.saved ?? false,
        ownerId: opts.ownerId ?? null,
        relationshipStatus: opts.relationshipStatus ?? "NEW_PROSPECT",
        isDemo: opts.isDemo ?? false,
      },
    });
    id = org.id;
    created = true;
  }
  if (num) {
    await prisma.organisationIdentifier.upsert({
      where: { scheme_value: { scheme: "COMPANIES_HOUSE", value: num } },
      create: { organisationId: id, scheme: "COMPANIES_HOUSE", value: num },
      update: {},
    });
  }
  if (domain) {
    await prisma.organisationIdentifier.upsert({
      where: { scheme_value: { scheme: "DOMAIN", value: domain } },
      create: { organisationId: id, scheme: "DOMAIN", value: domain },
      update: {},
    });
  }
  if (c.sourceUrl || c.providerKey !== "user") {
    await prisma.companySource.create({
      data: {
        organisationId: id,
        providerKey: c.providerKey,
        label: c.providerKey === "companies-house" ? "Companies House register" : c.providerKey,
        sourceUrl: c.sourceUrl,
        snapshot: (c.raw ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
  return { id, created, matchedBy: existing?.method ?? null };
}
