import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { demoFilter } from "@/lib/settings";
import { discoverCompanies } from "@/lib/research";
import { normalizeCompanyNumber } from "@/lib/normalize";
import { BUYER_PERSONAS, EMPLOYEE_BANDS, RELATIONSHIP_LABELS, REVENUE_BANDS, SECTORS, STRATEGIC_CHALLENGES, UK_REGIONS, humanize } from "@/lib/constants";
import { Badge, Card, DemoBadge, EmptyState, FlashMessages, Notice, PageHeader, ScoreBar, SignalStatusBadge, fmtDate } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { createCompanyManually, deleteSavedSearch, importCsv, saveFromCompaniesHouse, saveSearch } from "../../actions/companies";

export const metadata = { title: "Prospect Discovery" };

type SP = Record<string, string | string[] | undefined>;
const get = (sp: SP, k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

/** Strategic challenge → signal categories that evidence it. */
const CHALLENGE_CATEGORIES: Record<string, string[]> = {
  "Legacy technology modernisation": ["CLOUD_MODERNISATION", "DIGITAL_TRANSFORMATION"],
  "Cost reduction": ["RESTRUCTURING_COST"],
  "Regulatory compliance": ["REGULATORY_CHANGE"],
  "Cyber and operational resilience": ["CYBER_RESILIENCE"],
  "Data and AI adoption": ["AI_ADOPTION"],
  "Post-merger integration": ["MERGERS_ACQUISITIONS"],
  "Business separation": ["SEPARATION_DIVESTMENT"],
  "Growth and expansion": ["ORGANISATIONAL_EXPANSION", "STRATEGIC_INVESTMENT"],
  "Customer experience": ["DIGITAL_TRANSFORMATION"],
  "Finance function transformation": ["ERP_TRANSFORMATION"],
  "Operating model redesign": ["OPERATIONAL_CHANGE", "RESTRUCTURING_COST"],
  "ERP replacement": ["ERP_TRANSFORMATION"],
};

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const source = get(sp, "source") || "saved";
  const f = {
    sector: get(sp, "sector"),
    subSector: get(sp, "subSector"),
    location: get(sp, "location"),
    q: get(sp, "q"),
    employees: get(sp, "employees"),
    revenue: get(sp, "revenue"),
    status: get(sp, "status"),
    service: get(sp, "service"),
    challenge: get(sp, "challenge"),
    persona: get(sp, "persona"),
    relationship: get(sp, "relationship"),
    sort: get(sp, "sort") || "score",
  };
  const services = await prisma.serviceOffering.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const savedSearches = await prisma.savedSearch.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ ...f, source, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/prospects?${p.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Prospect Discovery"
        description="Find and qualify companies that match your ideal client profile. Search saved records, or discover real companies live from Companies House."
      />
      <FlashMessages searchParams={sp} />

      <form method="get" className="card mb-4 p-4" aria-label="Prospect search filters">
        <div className="mb-3 flex gap-4 text-sm" role="radiogroup" aria-label="Data source">
          <label className="flex items-center gap-2"><input type="radio" name="source" value="saved" defaultChecked={source === "saved"} /> Saved &amp; known companies</label>
          <label className="flex items-center gap-2"><input type="radio" name="source" value="ch" defaultChecked={source === "ch"} /> Live: Companies House register</label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Sel id="sector" label="Industry" value={f.sector} options={SECTORS.map((s) => [s, s])} />
          <div><label className="label" htmlFor="subSector">Sub-sector</label><input id="subSector" name="subSector" defaultValue={f.subSector} className="input" placeholder="e.g. Insurance" /></div>
          <Sel id="location" label="Geography" value={f.location} options={UK_REGIONS.map((s) => [s, s])} />
          <div><label className="label" htmlFor="q">Company name / keyword</label><input id="q" name="q" defaultValue={f.q} className="input" placeholder="Name or keyword" /></div>
          <Sel id="employees" label="Employees" value={f.employees} options={EMPLOYEE_BANDS.map((b) => [b.label, b.label])} />
          <Sel id="revenue" label="Revenue (where reliable)" value={f.revenue} options={REVENUE_BANDS.map((b) => [b, b])} />
          <Sel id="status" label="Company status" value={f.status} options={[["active", "Active"], ["dissolved", "Dissolved"], ["liquidation", "Liquidation"], ["administration", "Administration"]]} />
          <Sel id="service" label="Consulting service" value={f.service} options={services.map((s) => [s.id, s.name])} />
          <Sel id="challenge" label="Strategic challenge" value={f.challenge} options={STRATEGIC_CHALLENGES.map((s) => [s, s])} />
          <Sel id="persona" label="Buyer persona" value={f.persona} options={BUYER_PERSONAS.map((s) => [s, s])} />
          <Sel id="relationship" label="Client status" value={f.relationship} options={Object.entries(RELATIONSHIP_LABELS)} />
          <Sel id="sort" label="Sort by" value={f.sort} options={[["score", "Strategic fit score"], ["name", "Name"], ["updated", "Recently updated"], ["signal", "Latest signal"]]} noAny />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PendingButton pendingLabel="Searching…">Search</PendingButton>
          <Link href="/prospects" className="text-sm text-slate-600 underline">Clear</Link>
        </div>
      </form>

      {source === "ch" ? <LiveResults f={f} /> : <SavedResults f={f} qs={qs} />}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Saved searches">
          {savedSearches.length === 0 ? <p className="text-sm text-slate-500">No saved searches.</p> : (
            <ul className="mb-3 space-y-1 text-sm">
              {savedSearches.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2">
                  <Link className="link" href={`/prospects?${new URLSearchParams(s.criteria as Record<string, string>).toString()}`}>{s.name}</Link>
                  <form action={deleteSavedSearch}><input type="hidden" name="id" value={s.id} /><button className="text-xs text-red-600 hover:underline">Delete</button></form>
                </li>
              ))}
            </ul>
          )}
          <form action={saveSearch} className="flex gap-2">
            <input type="hidden" name="criteria" value={JSON.stringify(Object.fromEntries(Object.entries({ ...f, source }).filter(([, v]) => v)))} />
            <label htmlFor="ssname" className="sr-only">Search name</label>
            <input id="ssname" name="name" className="input" placeholder="Name this search" required />
            <PendingButton>Save</PendingButton>
          </form>
        </Card>

        <Card title="Import a company list (CSV)">
          <form action={importCsv} className="space-y-3" encType="multipart/form-data">
            <label htmlFor="file" className="label">CSV file</label>
            <input id="file" name="file" type="file" accept=".csv,text/csv" required className="block w-full text-sm" />
            <p className="text-xs text-slate-500">Columns: <code>name</code> (required), company_number, website, sector, country, region, locality, employee_count, relationship_status. Rows are matched to existing records by company number, domain and name.</p>
            <PendingButton pendingLabel="Importing…">Import</PendingButton>
          </form>
        </Card>

        <Card title="Add a company manually">
          <form action={createCompanyManually} className="grid grid-cols-2 gap-2">
            <div className="col-span-2"><label className="label" htmlFor="m-name">Name</label><input id="m-name" name="name" required className="input" /></div>
            <div><label className="label" htmlFor="m-num">Company no.</label><input id="m-num" name="companyNumber" className="input" /></div>
            <div><label className="label" htmlFor="m-web">Website</label><input id="m-web" name="website" className="input" /></div>
            <div><label className="label" htmlFor="m-sector">Sector</label><select id="m-sector" name="sector" className="input"><option value="">—</option>{SECTORS.map((s) => <option key={s}>{s}</option>)}</select></div>
            <div><label className="label" htmlFor="m-emp">Employees</label><input id="m-emp" name="employeeCount" inputMode="numeric" className="input" /></div>
            <div className="col-span-2"><label className="label" htmlFor="m-rel">Client status</label><select id="m-rel" name="relationshipStatus" className="input">{Object.entries(RELATIONSHIP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="col-span-2"><PendingButton>Add company</PendingButton></div>
          </form>
        </Card>
      </div>
    </>
  );
}

function Sel({ id, label, value, options, noAny }: { id: string; label: string; value: string; options: [string, string][] | (readonly [string, string])[]; noAny?: boolean }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={value} className="input">
        {!noAny && <option value="">Any</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

type Filters = Record<"sector" | "subSector" | "location" | "q" | "employees" | "revenue" | "status" | "service" | "challenge" | "persona" | "relationship" | "sort", string>;

async function SavedResults({ f, qs }: { f: Filters; qs: (e: Record<string, string>) => string }) {
  const demo = await demoFilter();
  const AND: Prisma.OrganisationWhereInput[] = [{ saved: true }, demo];
  if (f.sector) AND.push({ sector: f.sector });
  if (f.subSector) AND.push({ subSector: { contains: f.subSector, mode: "insensitive" } });
  if (f.location && f.location !== "United Kingdom") AND.push({ OR: [{ region: { contains: f.location, mode: "insensitive" } }, { locality: { contains: f.location, mode: "insensitive" } }] });
  if (f.location === "United Kingdom") AND.push({ country: "United Kingdom" });
  if (f.q) AND.push({ OR: [{ name: { contains: f.q, mode: "insensitive" } }, { description: { contains: f.q, mode: "insensitive" } }, { signals: { some: { title: { contains: f.q, mode: "insensitive" } } } }] });
  const band = EMPLOYEE_BANDS.find((b) => b.label === f.employees);
  if (band) AND.push({ employeeCount: { gte: band.min, ...(band.max ? { lte: band.max } : {}) } });
  if (f.revenue) AND.push({ revenueBand: f.revenue });
  if (f.status) AND.push({ companyStatus: { equals: f.status, mode: "insensitive" } });
  if (f.relationship) AND.push({ relationshipStatus: f.relationship as Prisma.EnumRelationshipStatusFilter["equals"] });
  if (f.service) AND.push({ signals: { some: { review: { not: "DISMISSED" }, matches: { some: { serviceId: f.service, decision: { not: "DISMISSED" } } } } } });
  if (f.challenge) AND.push({ signals: { some: { review: { not: "DISMISSED" }, category: { in: (CHALLENGE_CATEGORIES[f.challenge] ?? []) as Prisma.EnumSignalCategoryFilter["in"] } } } });
  if (f.persona) AND.push({ OR: [{ signals: { some: { suggestedPersonas: { has: f.persona } } } }, { stakeholders: { some: { OR: [{ persona: f.persona }, { roleTitle: { contains: f.persona, mode: "insensitive" } }] } } }] });

  const orgs = await prisma.organisation.findMany({
    where: { AND },
    include: {
      owner: { select: { name: true } },
      identifiers: { where: { scheme: "COMPANIES_HOUSE" } },
      signals: { where: { review: { not: "DISMISSED" } }, orderBy: { detectedAt: "desc" }, take: 1 },
      leads: { where: { signalId: null }, include: { scores: { orderBy: { createdAt: "desc" }, take: 1 } } },
    },
    take: 500,
  });
  const rows = orgs.map((o) => ({ o, score: o.leads[0]?.scores[0] ?? null }));
  rows.sort((a, b) => {
    if (f.sort === "name") return a.o.name.localeCompare(b.o.name);
    if (f.sort === "updated") return b.o.updatedAt.getTime() - a.o.updatedAt.getTime();
    if (f.sort === "signal") return (b.o.signals[0]?.detectedAt.getTime() ?? 0) - (a.o.signals[0]?.detectedAt.getTime() ?? 0);
    return (b.score?.total ?? -1) - (a.score?.total ?? -1);
  });
  const notes: string[] = [];
  if (f.employees) notes.push("Employee filter excludes companies whose size is unknown.");
  if (f.revenue) notes.push("Revenue filter only matches companies with a recorded revenue band from a cited source.");

  return (
    <Card title={`${rows.length} saved compan${rows.length === 1 ? "y" : "ies"}`} actions={<a className="link text-xs" href="/api/export/companies">Export CSV</a>}>
      {notes.length > 0 && <div className="mb-3"><Notice tone="info">{notes.join(" ")}</Notice></div>}
      {rows.length === 0 ? (
        <EmptyState title="No saved companies match these filters">Try the live Companies House source, import a CSV, or relax filters.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th><Link href={qs({ sort: "name" })} className="hover:underline">Company</Link></th>
                <th>Sector</th>
                <th>Location</th>
                <th>Size</th>
                <th>Public-source metadata</th>
                <th><Link href={qs({ sort: "score" })} className="hover:underline">Fit score</Link></th>
                <th><Link href={qs({ sort: "signal" })} className="hover:underline">Latest signal</Link></th>
                <th>Research</th>
                <th>Owner</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ o, score }) => (
                <tr key={o.id}>
                  <td className="font-medium">
                    {o.name}
                    <div className="mt-1 flex flex-wrap gap-1">
                      <DemoBadge show={o.isDemo} />
                      {o.relationshipStatus !== "NEW_PROSPECT" && <Badge tone={o.relationshipStatus === "RESTRICTED" ? "red" : "blue"}>{RELATIONSHIP_LABELS[o.relationshipStatus]}</Badge>}
                      {o.restricted && <Badge tone="red">Restricted</Badge>}
                    </div>
                  </td>
                  <td>{o.sector ?? <span className="text-slate-400">Unknown</span>}{o.subSector && <div className="text-xs text-slate-500">{o.subSector}</div>}</td>
                  <td className="text-xs">{[o.locality, o.region].filter(Boolean).join(", ") || o.country || "—"}</td>
                  <td className="text-xs">{o.employeeCount != null ? o.employeeCount.toLocaleString("en-GB") : <span className="text-slate-400">Unknown</span>}</td>
                  <td className="text-xs">
                    {o.identifiers[0] ? <>CH {o.identifiers[0].value}</> : <span className="text-slate-400">No CH number</span>}
                    {o.companyStatus && <div>Status: {o.companyStatus}</div>}
                    {o.sicCodes.length > 0 && <div>SIC {o.sicCodes.slice(0, 2).join(", ")}</div>}
                  </td>
                  <td><ScoreBar value={score?.total ?? null} />{score && <div className="text-[11px] text-slate-500">confidence {score.confidence}%</div>}</td>
                  <td className="max-w-[16rem] text-xs">{o.signals[0] ? <><Link className="link" href={`/radar/${o.signals[0].id}`}>{o.signals[0].title}</Link><div className="mt-1"><SignalStatusBadge status={o.signals[0].status} /></div></> : <span className="text-slate-400">None</span>}</td>
                  <td className="text-xs">{humanize(o.researchStatus)}</td>
                  <td className="text-xs">{o.owner?.name ?? "Unassigned"}</td>
                  <td><Link href={`/companies/${o.id}`} className="link text-sm">Open profile</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

async function LiveResults({ f }: { f: Filters }) {
  if (!f.sector && !f.q && !f.location) {
    return <Notice tone="info">Choose at least an industry, geography or company name to search the Companies House register.</Notice>;
  }
  const r = await discoverCompanies({ sector: f.sector || undefined, location: f.location || undefined, name: f.q || undefined, status: f.status || "active", size: 50 });
  if (!r.ok) {
    return (
      <Notice tone={r.kind === "NOT_CONFIGURED" ? "warn" : "error"} title="Companies House is unavailable — no results shown">
        {r.error} OpportunityIQ does not substitute other data for unavailable sources.{" "}
        {r.kind === "NOT_CONFIGURED" && <Link className="underline" href="/settings/integrations">Configure Companies House</Link>}
      </Notice>
    );
  }
  const unsupported = [f.employees && "employee count", f.revenue && "revenue", f.service && "service", f.challenge && "challenge", f.persona && "persona", f.relationship && "client status"].filter(Boolean);
  const numbers = r.items.map((i) => normalizeCompanyNumber(i.companyNumber ?? "")).filter((n): n is string => !!n);
  const existing = await prisma.organisationIdentifier.findMany({ where: { scheme: "COMPANIES_HOUSE", value: { in: numbers } }, include: { organisation: { select: { id: true, saved: true } } } });
  return (
    <Card title={`Companies House: showing ${r.items.length} of ${r.total.toLocaleString("en-GB")} matching companies`}>
      <div className="mb-3 space-y-2">
        <Notice tone="info">
          Live results from the official Companies House register{f.sector ? `, filtered by SIC codes mapped to “${f.sector}”` : ""}. Companies House does not publish employee numbers or revenue.
          {unsupported.length > 0 && <> Filters not applied to live results: {unsupported.join(", ")} — they apply once companies are saved.</>}
        </Notice>
      </div>
      {r.items.length === 0 ? <EmptyState title="No matching companies found on the register" /> : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Company</th><th>Number</th><th>Status</th><th>Incorporated</th><th>Registered office</th><th>SIC codes</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {r.items.map((c) => {
                const ex = existing.find((e) => e.value === normalizeCompanyNumber(c.companyNumber ?? ""));
                return (
                  <tr key={c.companyNumber}>
                    <td className="font-medium"><a className="link" href={c.sourceUrl ?? "#"} target="_blank" rel="noopener noreferrer">{c.name} ↗</a></td>
                    <td className="text-xs">{c.companyNumber}</td>
                    <td className="text-xs">{c.status ?? "—"}</td>
                    <td className="text-xs">{fmtDate(c.incorporationDate)}</td>
                    <td className="text-xs">{[c.locality, c.postcode].filter(Boolean).join(", ") || "—"}</td>
                    <td className="text-xs">{c.sicCodes.join(", ") || "—"}</td>
                    <td>
                      {ex?.organisation.saved ? (
                        <Link className="link text-sm" href={`/companies/${ex.organisation.id}`}>Saved – open</Link>
                      ) : (
                        <form action={saveFromCompaniesHouse}>
                          <input type="hidden" name="companyNumber" value={c.companyNumber ?? ""} />
                          <input type="hidden" name="sector" value={f.sector} />
                          <input type="hidden" name="back" value={`/prospects?source=ch&sector=${encodeURIComponent(f.sector)}&location=${encodeURIComponent(f.location)}&q=${encodeURIComponent(f.q)}`} />
                          <PendingButton pendingLabel="Saving…">Save</PendingButton>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
