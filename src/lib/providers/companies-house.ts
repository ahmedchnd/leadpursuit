// Companies House Public Data API adapter.
// Docs: https://developer.company-information.service.gov.uk/ (API key via HTTP Basic auth, key as username).
// Rate limit published by Companies House: 600 requests per 5 minutes per key.
import { providerFetch, ProviderError } from "./http";
import type { NormalizedCompany, NormalizedOfficer, NormalizedSignal } from "./types";
import { sectorForSic } from "../constants";

export const CH_KEY = "companies-house";
const BASE = "https://api.company-information.service.gov.uk";
export const CH_WEB = "https://find-and-update.company-information.service.gov.uk";
const PER_MINUTE = 100;

type Addr = { address_line_1?: string; locality?: string; region?: string; postal_code?: string; country?: string };

export type ChSearchItem = {
  company_number: string;
  title?: string;
  company_name?: string;
  company_status?: string;
  company_type?: string;
  date_of_creation?: string;
  address?: Addr;
  registered_office_address?: Addr;
  sic_codes?: string[];
  description?: string;
};

export type ChProfile = {
  company_name: string;
  company_number: string;
  company_status?: string;
  type?: string;
  date_of_creation?: string;
  sic_codes?: string[];
  registered_office_address?: Addr;
};

export type ChOfficer = {
  name: string;
  officer_role: string;
  occupation?: string;
  appointed_on?: string;
  resigned_on?: string;
};

function authHeader(apiKey: string) {
  return { Authorization: "Basic " + Buffer.from(`${apiKey}:`).toString("base64") };
}

const UK_COUNTRIES = ["England", "Wales", "Scotland", "Northern Ireland", "England and Wales", "United Kingdom"];

export function normalizeCountry(c?: string | null): string | null {
  if (!c) return null;
  const v = c.trim();
  if (/^(england|wales|scotland|northern ireland|england and wales|united kingdom|uk|great britain)$/i.test(v)) return "United Kingdom";
  return v;
}

export function mapChCompany(item: ChSearchItem | ChProfile): NormalizedCompany {
  const a: Addr = ("registered_office_address" in item && item.registered_office_address) || ("address" in item && item.address) || {};
  const name = ("company_name" in item && item.company_name) || ("title" in item && item.title) || "Unknown";
  const sic = item.sic_codes ?? [];
  const companyType = "type" in item ? item.type : "company_type" in item ? item.company_type : undefined;
  return {
    providerKey: CH_KEY,
    name,
    companyNumber: item.company_number,
    status: item.company_status ?? null,
    type: companyType ?? null,
    incorporationDate: item.date_of_creation ?? null,
    sicCodes: sic,
    sector: sectorForSic(sic),
    locality: a.locality ?? null,
    region: a.region ?? (a.country && UK_COUNTRIES.includes(a.country) ? a.country : null),
    postcode: a.postal_code ?? null,
    country: normalizeCountry(a.country) ?? (a.postal_code ? "United Kingdom" : null),
    sourceUrl: `${CH_WEB}/company/${item.company_number}`,
    raw: item,
  };
}

export class CompaniesHouseClient {
  constructor(private apiKey: string | null, private fetchImpl?: typeof fetch) {}

  private async get<T>(path: string): Promise<T> {
    if (!this.apiKey) throw new ProviderError("Companies House API key is not configured. Add it in Settings → Integrations.", "NOT_CONFIGURED");
    const res = await providerFetch(BASE + path, { provider: CH_KEY, perMinute: PER_MINUTE, headers: authHeader(this.apiKey), fetchImpl: this.fetchImpl });
    try {
      return (await res.json()) as T;
    } catch {
      throw new ProviderError("Companies House returned an unreadable response.", "PARSE");
    }
  }

  async searchByName(q: string, limit = 20): Promise<NormalizedCompany[]> {
    const data = await this.get<{ items?: ChSearchItem[] }>(`/search/companies?q=${encodeURIComponent(q)}&items_per_page=${limit}`);
    return (data.items ?? []).map(mapChCompany);
  }

  /** Advanced search: filter by SIC codes, location and status. */
  async advancedSearch(params: { sicCodes?: string[]; location?: string; status?: string; nameIncludes?: string; size?: number; startIndex?: number }): Promise<{ total: number; items: NormalizedCompany[] }> {
    const sp = new URLSearchParams();
    if (params.nameIncludes) sp.set("company_name_includes", params.nameIncludes);
    if (params.sicCodes?.length) sp.set("sic_codes", params.sicCodes.join(","));
    if (params.location && params.location !== "United Kingdom") sp.set("location", params.location);
    sp.set("company_status", params.status ?? "active");
    sp.set("size", String(Math.min(params.size ?? 50, 5000)));
    if (params.startIndex) sp.set("start_index", String(params.startIndex));
    const data = await this.get<{ hits?: number; items?: ChSearchItem[] }>(`/advanced-search/companies?${sp.toString()}`);
    return { total: data.hits ?? 0, items: (data.items ?? []).map(mapChCompany) };
  }

  async profile(companyNumber: string): Promise<NormalizedCompany> {
    return mapChCompany(await this.get<ChProfile>(`/company/${encodeURIComponent(companyNumber)}`));
  }

  async officers(companyNumber: string): Promise<NormalizedOfficer[]> {
    const data = await this.get<{ items?: ChOfficer[] }>(`/company/${encodeURIComponent(companyNumber)}/officers?items_per_page=50`);
    return mapOfficers(companyNumber, data.items ?? []);
  }
}

/** Data minimisation: only name, role, occupation and appointment dates are retained (no DOB, address or nationality). */
export function mapOfficers(companyNumber: string, items: ChOfficer[]): NormalizedOfficer[] {
  return items
    .filter((o) => !o.resigned_on)
    .map((o) => ({
      name: o.name,
      role: o.officer_role.replace(/-/g, " "),
      occupation: o.occupation ?? null,
      appointedOn: o.appointed_on ?? null,
      resignedOn: o.resigned_on ?? null,
      sourceUrl: `${CH_WEB}/company/${companyNumber}/officers`,
    }));
}

/** Recent board appointments are register facts; any consulting need they imply is a hypothesis. */
export function officerAppointmentSignals(companyName: string, companyNumber: string, officers: NormalizedOfficer[], now = new Date(), withinDays = 180): NormalizedSignal[] {
  return officers
    .filter((o) => o.appointedOn && now.getTime() - new Date(o.appointedOn).getTime() <= withinDays * 86400000)
    .filter((o) => /director|member/i.test(o.role))
    .map((o) => ({
      providerKey: CH_KEY,
      externalId: `${companyNumber}:appointment:${o.name}:${o.appointedOn}`,
      companyName,
      companyNumber,
      title: `${o.occupation ? o.occupation + " " : ""}appointed as ${o.role} at ${companyName}`,
      description: `Companies House officers register records the appointment of ${o.name} as ${o.role} on ${o.appointedOn}.`,
      sourceUrl: o.sourceUrl,
      sourcePublisher: "Companies House",
      publishedAt: o.appointedOn ? new Date(o.appointedOn) : null,
      eventDate: o.appointedOn ? new Date(o.appointedOn) : null,
      categoryHint: "LEADERSHIP_APPOINTMENT",
      sourceReliability: "official" as const,
    }));
}
