import "server-only";
import { prisma } from "./db";
import { CompaniesHouseClient, officerAppointmentSignals, CH_KEY } from "./providers/companies-house";
import { providerRuntime, recordProviderStatus } from "./providers/config";
import { ProviderError } from "./providers/http";
import { upsertOrganisation } from "./companies";
import { storeSignals } from "./signals/ingest";
import { SECTOR_SIC_CODES, type Sector } from "./constants";
import type { NormalizedCompany } from "./providers/types";

export async function companiesHouseClient(): Promise<CompaniesHouseClient> {
  const rt = await providerRuntime(CH_KEY);
  if (!rt.enabled || !rt.credential) {
    throw new ProviderError("Companies House is not configured. An administrator can add an API key in Settings → Integrations.", "NOT_CONFIGURED");
  }
  return new CompaniesHouseClient(rt.credential);
}

export type DiscoveryResult =
  | { ok: true; total: number; items: NormalizedCompany[] }
  | { ok: false; error: string; kind: string };

/** Live discovery against Companies House. Never substitutes other data when unavailable. */
export async function discoverCompanies(params: { sector?: string; location?: string; name?: string; status?: string; size?: number }): Promise<DiscoveryResult> {
  try {
    const client = await companiesHouseClient();
    if (params.name && !params.sector) {
      const items = await client.searchByName(params.name, params.size ?? 30);
      await recordProviderStatus(CH_KEY, true);
      return { ok: true, total: items.length, items };
    }
    const sic = params.sector ? SECTOR_SIC_CODES[params.sector as Sector] : undefined;
    const r = await client.advancedSearch({ sicCodes: sic, location: params.location, nameIncludes: params.name, status: params.status ?? "active", size: params.size ?? 50 });
    await recordProviderStatus(CH_KEY, true);
    return { ok: true, total: r.total, items: r.items };
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError((e as Error).message, "NETWORK");
    if (pe.kind !== "NOT_CONFIGURED") await recordProviderStatus(CH_KEY, false, pe.message, pe.kind === "RATE_LIMITED");
    return { ok: false, error: pe.message, kind: pe.kind };
  }
}

/** Refreshes the company profile, current officers and recent appointment signals from Companies House. */
export async function refreshFromCompaniesHouse(organisationId: string, userId: string | null) {
  const ident = await prisma.organisationIdentifier.findFirst({ where: { organisationId, scheme: "COMPANIES_HOUSE" } });
  if (!ident) throw new ProviderError("This company has no Companies House number. Add one on the company profile first.", "HTTP");
  const client = await companiesHouseClient();
  const profile = await client.profile(ident.value);
  await upsertOrganisation(profile);
  const officers = await client.officers(ident.value);
  const org = await prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } });
  for (const o of officers) {
    const existing = await prisma.stakeholder.findFirst({ where: { organisationId, name: o.name, verificationSource: "Companies House officers register" } });
    const data = {
      roleTitle: o.occupation ? `${o.occupation} (${o.role})` : o.role,
      verified: true,
      sourceUrl: o.sourceUrl,
      lawfulBasis: "Legitimate interests – B2B research using a public register",
    };
    if (existing) await prisma.stakeholder.update({ where: { id: existing.id }, data });
    else await prisma.stakeholder.create({ data: { ...data, organisationId, name: o.name, verificationSource: "Companies House officers register" } });
  }
  const sigs = officerAppointmentSignals(org.name, ident.value, officers);
  const stored = await storeSignals(sigs, { organisationId });
  await prisma.researchNote.create({
    data: { organisationId, userId, action: "Companies House refresh", detail: `Profile updated; ${officers.length} current officers; ${stored.created} new appointment signal(s).` },
  });
  await recordProviderStatus(CH_KEY, true);
  return { officers: officers.length, signalsCreated: stored.created, signalsDuplicate: stored.duplicates };
}
