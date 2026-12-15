import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { demoFilter } from "@/lib/settings";
import { SIGNAL_CATEGORY_LABELS, SIGNAL_STATUS_LABELS, SECTORS } from "@/lib/constants";
import { Badge, Card, DemoBadge, EmptyState, EvidenceBadge, FlashMessages, LinkButton, PageHeader, ReviewBadge, SignalStatusBadge, SourceLink, fmtDate } from "@/components/ui";

export const metadata = { title: "Opportunity Radar" };
type SP = Record<string, string | undefined>;

export default async function RadarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const demo = await demoFilter();
  const where: Prisma.SignalWhereInput = { ...demo };
  if (sp.status) where.status = sp.status as Prisma.SignalWhereInput["status"];
  if (sp.category) where.category = sp.category as Prisma.SignalWhereInput["category"];
  if (sp.provider) where.providerKey = sp.provider;
  if (sp.review) where.review = sp.review as Prisma.SignalWhereInput["review"];
  else where.review = { not: "DISMISSED" };
  if (sp.organisationId) where.organisationId = sp.organisationId;
  if (sp.sector) where.organisation = { sector: sp.sector };
  if (sp.q) where.OR = [{ title: { contains: sp.q, mode: "insensitive" } }, { description: { contains: sp.q, mode: "insensitive" } }, { companyNameRaw: { contains: sp.q, mode: "insensitive" } }];
  if (sp.service) where.matches = { some: { serviceId: sp.service, decision: { not: "DISMISSED" } } };
  if (sp.open === "1") where.deadline = { gt: new Date() };
  const sort = sp.sort ?? "detected";
  const orderBy: Prisma.SignalOrderByWithRelationInput[] =
    sort === "published" ? [{ publishedAt: { sort: "desc", nulls: "last" } }] : sort === "relevance" ? [{ relevanceScore: { sort: "desc", nulls: "last" } }] : sort === "deadline" ? [{ deadline: { sort: "asc", nulls: "last" } }] : [{ detectedAt: "desc" }];

  const [signals, total, services, providers] = await Promise.all([
    prisma.signal.findMany({ where, orderBy, take: 200, include: { organisation: { select: { id: true, name: true, sector: true } }, matches: { where: { decision: { not: "DISMISSED" } }, include: { service: { select: { name: true } } }, orderBy: { matchScore: "desc" }, take: 2 } } }),
    prisma.signal.count({ where }),
    prisma.serviceOffering.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.signal.findMany({ distinct: ["providerKey"], select: { providerKey: true } }),
  ]);

  return (
    <>
      <PageHeader
        title="Opportunity Radar"
        description="Credible company developments, procurement notices and transformation signals. Only official procurement notices are treated as confirmed purchasing opportunities."
        actions={<><LinkButton href="/radar/sources" variant="primary">Monitored sources &amp; logs</LinkButton><a className="link text-sm" href="/api/export/signals">Export CSV</a></>}
      />
      <FlashMessages searchParams={sp as Record<string, string>} />
      <form method="get" className="card mb-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <div className="lg:col-span-2"><label className="label" htmlFor="q">Search</label><input id="q" name="q" defaultValue={sp.q} className="input" placeholder="Headline, company…" /></div>
        <Sel id="status" label="Signal status" value={sp.status} options={Object.entries(SIGNAL_STATUS_LABELS)} />
        <Sel id="category" label="Category" value={sp.category} options={Object.entries(SIGNAL_CATEGORY_LABELS)} />
        <Sel id="service" label="Matched service" value={sp.service} options={services.map((s) => [s.id, s.name])} />
        <Sel id="sector" label="Company sector" value={sp.sector} options={SECTORS.map((s) => [s, s])} />
        <Sel id="provider" label="Source" value={sp.provider} options={providers.map((p) => [p.providerKey, p.providerKey])} />
        <Sel id="review" label="Review" value={sp.review} options={[["PENDING", "Pending"], ["CONFIRMED", "Confirmed"], ["DISMISSED", "Dismissed"]]} anyLabel="Not dismissed" />
        <Sel id="sort" label="Sort" value={sp.sort} options={[["detected", "Date detected"], ["published", "Publication date"], ["relevance", "Relevance"], ["deadline", "Deadline"]]} noAny />
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="open" value="1" defaultChecked={sp.open === "1"} /> Open deadlines only</label>
        <div className="flex items-end gap-2"><button className="rounded-md bg-brand-600 px-3 py-2 text-sm font-medium text-white">Filter</button><Link className="text-sm underline" href="/radar">Clear</Link></div>
      </form>

      <Card title={`${total} signal${total === 1 ? "" : "s"}${total > 200 ? " (showing 200)" : ""}`}>
        {signals.length === 0 ? (
          <EmptyState title="No signals match">Add monitored sources (Find a Tender, news, RSS) and run them, or record developments on company profiles.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Company</th><th>Event</th><th>Status &amp; evidence</th><th>Source</th><th>Dates</th><th>Relevance</th><th>Suggested personas / next action</th></tr></thead>
              <tbody>
                {signals.map((s) => (
                  <tr key={s.id}>
                    <td className="text-sm">{s.organisation ? <Link className="link" href={`/companies/${s.organisation.id}`}>{s.organisation.name}</Link> : <span className="text-slate-500">{s.companyNameRaw ?? "Unmatched"}</span>}<div className="mt-1"><DemoBadge show={s.isDemo} /></div></td>
                    <td className="max-w-sm">
                      <Link className="link font-medium" href={`/radar/${s.id}`}>{s.title}</Link>
                      <div className="mt-1 flex flex-wrap gap-1"><Badge>{SIGNAL_CATEGORY_LABELS[s.category]}</Badge><ReviewBadge decision={s.review} /></div>
                      {s.statedValue && <p className="mt-1 text-xs text-slate-600">Value: {s.statedValue}</p>}
                    </td>
                    <td><div className="flex flex-col gap-1"><SignalStatusBadge status={s.status} /><EvidenceBadge strength={s.evidenceStrength} /></div></td>
                    <td className="max-w-[12rem] text-xs"><SourceLink url={s.sourceUrl} label={s.sourcePublisher ?? "source"} /></td>
                    <td className="whitespace-nowrap text-xs">
                      <div>Published {fmtDate(s.publishedAt)}</div>
                      {s.eventDate && <div>Event {fmtDate(s.eventDate)}</div>}
                      <div className="text-slate-500">Detected {fmtDate(s.detectedAt)}</div>
                      {s.deadline && <div className={s.deadline < new Date() ? "text-slate-500" : "font-semibold text-red-700"}>Deadline {fmtDate(s.deadline)}</div>}
                    </td>
                    <td className="max-w-[14rem] text-xs">
                      {s.matches.length ? s.matches.map((m) => <div key={m.id}>{m.service.name} · {m.matchScore}</div>) : <span className="text-slate-500">No service match</span>}
                    </td>
                    <td className="max-w-[16rem] text-xs"><div>{s.suggestedPersonas.join(", ") || "—"}</div><div className="mt-1 text-slate-600">{s.suggestedNextAction}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function Sel({ id, label, value, options, noAny, anyLabel }: { id: string; label: string; value?: string; options: [string, string][]; noAny?: boolean; anyLabel?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={value ?? ""} className="input">
        {!noAny && <option value="">{anyLabel ?? "Any"}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}
