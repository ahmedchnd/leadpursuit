import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { latestScoreFor } from "@/lib/scoring-service";
import { RELATIONSHIP_LABELS, SECTORS, SIGNAL_CATEGORY_LABELS, REVENUE_BANDS, BUYER_PERSONAS, humanize } from "@/lib/constants";
import { Badge, Card, DemoBadge, EmptyState, EvidenceBadge, FlashMessages, GeneratedBadge, LinkButton, Notice, PageHeader, ScoreBar, SignalStatusBadge, SourceLink, fmtDate } from "@/components/ui";
import { PendingButton, ConfirmButton } from "@/components/client";
import { ScoreBreakdown } from "@/components/score";
import type { BriefingAnalysis } from "@/lib/ai/schemas";
import {
  addDocument, addManualSignal, addRelationship, addStakeholder, createBriefing, deleteStakeholder, mergeCompanies,
  refreshCompaniesHouse, rescoreCompany, setRestriction, toggleSaved, updateCompany,
} from "../../../actions/companies";
import { addMonitoredSource } from "../../../actions/radar";

export const metadata = { title: "Company profile" };

export default async function CompanyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const canConfidential = can(user.role, "document:confidential");
  const org = await prisma.organisation.findUnique({
    where: { id },
    include: {
      owner: true,
      identifiers: true,
      sources: { orderBy: { retrievedAt: "desc" }, take: 10 },
      signals: { orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }], include: { matches: { include: { service: true }, orderBy: { matchScore: "desc" } } } },
      stakeholders: { orderBy: [{ verified: "desc" }, { createdAt: "asc" }] },
      relationships: { include: { user: true, stakeholder: true } },
      documents: { where: canConfidential ? {} : { classification: { in: ["PUBLIC", "INTERNAL"] } }, orderBy: { createdAt: "desc" } },
      research: { orderBy: { createdAt: "desc" }, take: 15 },
      pursuits: { include: { owner: true } },
      monitored: true,
      briefings: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!org) notFound();
  const [score, users] = await Promise.all([latestScoreFor(id), prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } })]);
  const hiddenDocs = canConfidential ? 0 : await prisma.researchDocument.count({ where: { organisationId: id, classification: { in: ["CONFIDENTIAL", "RESTRICTED"] } } });
  const ch = org.identifiers.find((i) => i.scheme === "COMPANIES_HOUSE");
  const briefing = org.briefings[0];
  const analysis = briefing?.analysis as (BriefingAnalysis & { aiNote?: string | null }) | undefined;
  const liveSignals = org.signals.filter((s) => s.review !== "DISMISSED");
  const restricted = org.restricted || org.relationshipStatus === "RESTRICTED";

  return (
    <>
      <PageHeader
        title={org.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <DemoBadge show={org.isDemo} />
            <Badge tone={org.relationshipStatus === "EXISTING_CLIENT" ? "blue" : org.relationshipStatus === "RESTRICTED" ? "red" : "slate"}>{RELATIONSHIP_LABELS[org.relationshipStatus]}</Badge>
            {org.restricted && <Badge tone="red">Restricted account</Badge>}
            {!org.saved && <Badge tone="amber">Not saved</Badge>}
            <span>{[org.sector, org.subSector].filter(Boolean).join(" · ") || "Sector unknown"}</span>
            <span>· Research: {humanize(org.researchStatus)}</span>
            <span>· Owner: {org.owner?.name ?? "Unassigned"}</span>
          </span>
        }
        actions={
          <>
            <form action={toggleSaved}><input type="hidden" name="id" value={id} /><PendingButton className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">{org.saved ? "Unsave" : "Save company"}</PendingButton></form>
            {ch && <form action={refreshCompaniesHouse}><input type="hidden" name="id" value={id} /><PendingButton pendingLabel="Refreshing…" className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Refresh from Companies House</PendingButton></form>}
            <form action={createBriefing}><input type="hidden" name="id" value={id} /><PendingButton pendingLabel="Generating…">Generate briefing</PendingButton></form>
            {briefing && <LinkButton href={`/companies/${id}/briefing`}>View / export briefing</LinkButton>}
            <LinkButton href={`/pipeline/new?organisationId=${id}`}>New pursuit</LinkButton>
            <LinkButton href={`/outreach?organisationId=${id}`}>Draft outreach</LinkButton>
          </>
        }
      />
      <FlashMessages searchParams={sp} />
      {restricted && <div className="mb-4"><Notice tone="error" title="Restricted account">{org.restrictionNote ?? "Do not approach without clearance from the account owner or risk team."} Outreach approvals are blocked.</Notice></div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={<>Verified facts <Badge tone="green">Sourced</Badge></>}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Fact label="Companies House number" value={ch?.value} source={ch ? `https://find-and-update.company-information.service.gov.uk/company/${ch.value}` : null} />
              <Fact label="Company status" value={org.companyStatus} />
              <Fact label="Company type" value={org.companyType} />
              <Fact label="Incorporated" value={org.incorporationDate ? fmtDate(org.incorporationDate) : null} />
              <Fact label="Registered office" value={[org.locality, org.region, org.postcode].filter(Boolean).join(", ") || null} />
              <Fact label="Country" value={org.country} />
              <Fact label="SIC codes" value={org.sicCodes.join(", ") || null} />
              <Fact label="Website" value={org.website} source={org.website} />
              <Fact label="Employees" value={org.employeeCount != null ? `${org.employeeCount.toLocaleString("en-GB")} (source: ${org.employeeCountSource ?? "unknown"})` : null} />
              <Fact label="Revenue band" value={org.revenueBand ? `${org.revenueBand} (source: ${org.revenueSource ?? "unknown"})` : null} />
            </dl>
            {org.description && <p className="mt-3 text-sm text-slate-700">{org.description}</p>}
            {!ch && <p className="mt-3 text-xs text-slate-500">No Companies House number recorded — add one below to enable register refreshes and officer data.</p>}
          </Card>

          <Card title="Business strategy & public priorities" actions={<span className="text-xs text-slate-500">User-recorded research — cite sources in the text</span>}>
            {org.strategyNotes ? <p className="whitespace-pre-wrap text-sm">{org.strategyNotes}</p> : <p className="text-sm text-slate-500">Not yet researched. Record stated priorities from annual reports or investor materials (with links) using “Edit company”.</p>}
          </Card>

          <Card title={`Recent developments & opportunity signals (${liveSignals.length})`} actions={<Link href={`/radar?organisationId=${id}`} className="link text-xs">View in Radar</Link>}>
            {org.signals.length === 0 ? (
              <EmptyState title="No signals detected">Absence of signals is not evidence of no need. Add a news monitor below, or record a development manually.</EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100">
                {org.signals.map((s) => (
                  <li key={s.id} className={`py-3 ${s.review === "DISMISSED" ? "opacity-50" : ""}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <Link href={`/radar/${s.id}`} className="link text-sm font-medium">{s.title}</Link>
                      <span className="text-xs text-slate-500">{fmtDate(s.publishedAt ?? s.detectedAt)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <SignalStatusBadge status={s.status} /><EvidenceBadge strength={s.evidenceStrength} /><Badge>{SIGNAL_CATEGORY_LABELS[s.category]}</Badge>
                      {s.review === "DISMISSED" && <Badge tone="red">Dismissed</Badge>}{s.review === "CONFIRMED" && <Badge tone="green">Confirmed by user</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">Source: <SourceLink url={s.sourceUrl} label={s.sourcePublisher ?? s.sourceUrl} /></p>
                    {s.matches.length > 0 && <p className="mt-1 text-xs text-slate-600">Service alignment: {s.matches.filter((m) => m.decision !== "DISMISSED").map((m) => `${m.service.name} (${m.matchScore})`).join(", ") || "all dismissed"}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={<>Analysis {briefing ? <GeneratedBadge by={briefing.generatedBy} /> : null}</>} actions={briefing && <span className="text-xs text-slate-500">Generated {fmtDate(briefing.createdAt)}</span>}>
            {!analysis ? (
              <p className="text-sm text-slate-500">Generate a briefing to produce potential challenges, service alignment, stakeholder roles and an engagement strategy. Analysis is separated from verified facts.</p>
            ) : (
              <div className="space-y-4 text-sm">
                {analysis.aiNote && <Notice tone="warn">AI was unavailable ({analysis.aiNote}); rule-based analysis shown.</Notice>}
                <Section title="Potential consulting challenges (inferred)">
                  {analysis.potentialChallenges.length ? <ul className="list-disc pl-5">{analysis.potentialChallenges.map((c, i) => <li key={i}>{c.challenge} <span className="text-slate-500">— {c.basis}</span></li>)}</ul> : <p className="text-slate-500">None identified from current evidence.</p>}
                </Section>
                <Section title="Service alignment">
                  {analysis.serviceAlignment.length ? <ul className="list-disc pl-5">{analysis.serviceAlignment.map((c, i) => <li key={i}><strong>{c.service}</strong>: {c.rationale}</li>)}</ul> : <p className="text-slate-500">No services aligned.</p>}
                </Section>
                <Section title="Relevant stakeholder roles">{analysis.stakeholderRoles.join(", ") || "—"}</Section>
                <Section title="Why now">{analysis.whyNow}</Section>
                <Section title="Suggested engagement strategy">{analysis.engagementStrategy}</Section>
                {analysis.openQuestions.length > 0 && <Section title="Open questions"><ul className="list-disc pl-5">{analysis.openQuestions.map((q, i) => <li key={i}>{q}</li>)}</ul></Section>}
              </div>
            )}
          </Card>

          <Card title="Stakeholders & verified contacts" className="scroll-mt-4">
            <div id="stakeholders" />
            {org.stakeholders.length === 0 ? <p className="text-sm text-slate-500">No stakeholders recorded. Refresh from Companies House for registered officers, or add role-based targets.</p> : (
              <table className="table">
                <thead><tr><th>Role</th><th>Name</th><th>Verification</th><th>Lawful basis</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {org.stakeholders.map((s) => (
                    <tr key={s.id}>
                      <td>{s.roleTitle}{s.persona && <div className="text-xs text-slate-500">{s.persona}</div>}</td>
                      <td>{s.name ?? <span className="text-slate-400">Role only</span>}{s.businessEmail && <div className="text-xs">{s.businessEmail}</div>}</td>
                      <td className="text-xs">{s.verified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Unverified</Badge>}<div className="mt-1">{s.verificationSource ?? "—"} {s.sourceUrl && <SourceLink url={s.sourceUrl} label="source" />}</div></td>
                      <td className="text-xs">{s.lawfulBasis ?? "—"}</td>
                      <td><form action={deleteStakeholder}><input type="hidden" name="organisationId" value={id} /><input type="hidden" name="stakeholderId" value={s.id} /><ConfirmButton message="Delete this stakeholder record?" className="text-xs text-red-600 hover:underline">Delete</ConfirmButton></form></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Add stakeholder</summary>
              <form action={addStakeholder} className="mt-3 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="organisationId" value={id} />
                <div><label className="label" htmlFor="st-role">Role title *</label><input id="st-role" name="roleTitle" required className="input" /></div>
                <div><label className="label" htmlFor="st-persona">Persona</label><select id="st-persona" name="persona" className="input"><option value="">—</option>{BUYER_PERSONAS.map((p) => <option key={p}>{p}</option>)}</select></div>
                <div><label className="label" htmlFor="st-name">Name (optional)</label><input id="st-name" name="name" className="input" /></div>
                <div><label className="label" htmlFor="st-email">Business email (optional)</label><input id="st-email" name="businessEmail" type="email" className="input" /></div>
                <div><label className="label" htmlFor="st-src">Verification source</label><input id="st-src" name="verificationSource" className="input" placeholder="e.g. Company website leadership page" /></div>
                <div><label className="label" htmlFor="st-url">Source URL</label><input id="st-url" name="sourceUrl" type="url" className="input" /></div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="verified" /> Verified from the cited source</label>
                <div className="sm:col-span-2 text-xs text-slate-500">Data minimisation: record only business contact details needed for B2B development. Personal data is subject to retention and deletion requests.</div>
                <div><PendingButton>Add stakeholder</PendingButton></div>
              </form>
            </details>
          </Card>

          <Card title="Source references">
            <div id="documents" />
            <ul className="space-y-1 text-sm">
              {org.sources.map((s) => <li key={s.id}><Badge>{s.providerKey}</Badge> {s.label} · retrieved {fmtDate(s.retrievedAt)} {s.sourceUrl && <SourceLink url={s.sourceUrl} label="link" />}</li>)}
              {org.documents.map((d) => (
                <li key={d.id}>
                  <Badge tone={d.classification === "PUBLIC" ? "green" : d.classification === "INTERNAL" ? "blue" : "red"}>{d.classification.toLowerCase()}</Badge> {d.title} {d.publisher && `· ${d.publisher}`} {d.publishedAt && `· ${fmtDate(d.publishedAt)}`} {d.url && <SourceLink url={d.url} label="link" />}
                </li>
              ))}
              {org.sources.length + org.documents.length === 0 && <li className="text-slate-500">No sources recorded.</li>}
            </ul>
            {hiddenDocs > 0 && <p className="mt-2 text-xs text-slate-500">{hiddenDocs} confidential document(s) hidden — your role does not permit access.</p>}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Add research document / reference</summary>
              <form action={addDocument} className="mt-3 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="organisationId" value={id} />
                <div className="sm:col-span-2"><label className="label" htmlFor="d-title">Title *</label><input id="d-title" name="title" required className="input" /></div>
                <div><label className="label" htmlFor="d-url">URL</label><input id="d-url" name="url" type="url" className="input" /></div>
                <div><label className="label" htmlFor="d-pub">Publisher</label><input id="d-pub" name="publisher" className="input" /></div>
                <div><label className="label" htmlFor="d-date">Published</label><input id="d-date" name="publishedAt" type="date" className="input" /></div>
                <div><label className="label" htmlFor="d-class">Classification</label><select id="d-class" name="classification" className="input"><option>PUBLIC</option><option>INTERNAL</option>{canConfidential && <><option>CONFIDENTIAL</option><option>RESTRICTED</option></>}</select></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="d-ex">Excerpt / summary</label><textarea id="d-ex" name="excerpt" rows={2} className="input" /></div>
                {canConfidential && <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" name="authorised" /> Ingestion of this confidential information is authorised by my organisation. (Confidential and restricted documents are never sent to external AI services.)</label>}
                <div><PendingButton>Add</PendingButton></div>
              </form>
            </details>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Lead score & rationale" actions={<form action={rescoreCompany}><input type="hidden" name="id" value={id} /><PendingButton className="text-xs text-brand-600 hover:underline">Rescore</PendingButton></form>}>
            {score ? <ScoreBreakdown score={score} /> : <p className="text-sm text-slate-500">Not yet scored.</p>}
            <Link href="/qualification" className="link mt-3 inline-block text-xs">Review in Opportunity Qualification →</Link>
          </Card>

          <Card title="Relationships & CRM status">
            <div id="relationships" />
            <p className="mb-2 text-sm">Status: <strong>{RELATIONSHIP_LABELS[org.relationshipStatus]}</strong></p>
            <p className="mb-2 text-xs text-slate-500">CRM integration is not connected; relationships below are user-entered.</p>
            {org.relationships.length === 0 ? <p className="text-sm text-slate-500">No relationships recorded.</p> : (
              <ul className="space-y-1 text-sm">{org.relationships.map((r) => <li key={r.id}>{r.user?.name ?? "Unknown"} · {humanize(r.type)} · <Badge tone={r.strength === "STRONG" ? "green" : r.strength === "MODERATE" ? "blue" : "slate"}>{r.strength.toLowerCase()}</Badge>{r.stakeholder && ` with ${r.stakeholder.name ?? r.stakeholder.roleTitle}`}{r.notes && <div className="text-xs text-slate-500">{r.notes}</div>}</li>)}</ul>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-600">Record a relationship</summary>
              <form action={addRelationship} className="mt-2 space-y-2">
                <input type="hidden" name="organisationId" value={id} />
                <div><label className="label" htmlFor="r-user">Colleague</label><select id="r-user" name="userId" className="input" defaultValue={user.id}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
                <div><label className="label" htmlFor="r-st">With stakeholder</label><select id="r-st" name="stakeholderId" className="input"><option value="">—</option>{org.stakeholders.map((s) => <option key={s.id} value={s.id}>{s.name ?? s.roleTitle}</option>)}</select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div><label className="label" htmlFor="r-type">Type</label><select id="r-type" name="type" className="input"><option value="PERSONAL">Personal</option><option value="CLIENT_ACCOUNT">Client account</option><option value="ALUMNI">Alumni</option></select></div>
                  <div><label className="label" htmlFor="r-str">Strength</label><select id="r-str" name="strength" className="input"><option>WEAK</option><option>MODERATE</option><option>STRONG</option></select></div>
                </div>
                <div><label className="label" htmlFor="r-notes">Notes</label><input id="r-notes" name="notes" className="input" /></div>
                <PendingButton>Save</PendingButton>
              </form>
            </details>
          </Card>

          <Card title="Pursuits">
            {org.pursuits.length === 0 ? <p className="text-sm text-slate-500">No pursuits.</p> : <ul className="space-y-1 text-sm">{org.pursuits.map((p) => <li key={p.id}><Link className="link" href={`/pipeline/${p.id}`}>{p.title}</Link> <span className="text-xs text-slate-500">· {humanize(p.stage)} · {p.owner?.name ?? "Unassigned"}</span></li>)}</ul>}
          </Card>

          <Card title="Monitoring">
            {org.monitored.length > 0 && <ul className="mb-3 space-y-1 text-xs">{org.monitored.map((m) => <li key={m.id}>{m.label} · {m.enabled ? "active" : "paused"} · last run {fmtDate(m.lastRunAt)} {m.lastStatus && `(${m.lastStatus.toLowerCase()})`}</li>)}</ul>}
            <form action={addMonitoredSource} className="space-y-2">
              <input type="hidden" name="organisationId" value={id} />
              <input type="hidden" name="back" value={`/companies/${id}`} />
              <div><label className="label" htmlFor="mon-p">Source</label>
                <select id="mon-p" name="providerKey" className="input">
                  <option value="news-gdelt">Public news search</option>
                  <option value="rss-feed">Company RSS / press-release feed</option>
                  {ch && <option value="companies-house">Companies House (officers & profile)</option>}
                </select>
              </div>
              <div><label className="label" htmlFor="mon-q">Extra keywords or feed URL</label><input id="mon-q" name="query" className="input" placeholder='e.g. (transformation OR acquisition) — or https://…/feed' /></div>
              <PendingButton>Start monitoring</PendingButton>
            </form>
          </Card>

          <Card title="Record a development">
            <form action={addManualSignal} className="space-y-2">
              <input type="hidden" name="organisationId" value={id} />
              <div><label className="label" htmlFor="ms-t">Headline *</label><input id="ms-t" name="title" required className="input" /></div>
              <div><label className="label" htmlFor="ms-u">Source URL</label><input id="ms-u" name="sourceUrl" type="url" className="input" placeholder="Leave blank for an unverified hypothesis" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label" htmlFor="ms-p">Publisher</label><input id="ms-p" name="publisher" className="input" /></div>
                <div><label className="label" htmlFor="ms-d">Published</label><input id="ms-d" name="publishedAt" type="date" className="input" /></div>
              </div>
              <div><label className="label" htmlFor="ms-r">Source reliability</label><select id="ms-r" name="reliability" className="input"><option value="aggregated">News / aggregated</option><option value="reputable">Reputable publisher</option><option value="official">Official (regulator, register, company filing)</option></select></div>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="companyAnnouncement" /> Announced by the company itself</label>
              <div><label className="label" htmlFor="ms-desc">Notes</label><textarea id="ms-desc" name="description" rows={2} className="input" /></div>
              <PendingButton>Record</PendingButton>
            </form>
          </Card>

          <Card title="Edit company">
            <form action={updateCompany} className="space-y-2">
              <input type="hidden" name="id" value={id} />
              <div><label className="label" htmlFor="e-num">Companies House number</label><input id="e-num" name="companyNumber" defaultValue={ch?.value ?? ""} className="input" /></div>
              <div><label className="label" htmlFor="e-sector">Sector</label><select id="e-sector" name="sector" defaultValue={org.sector ?? ""} className="input"><option value="">Unknown</option>{SECTORS.map((s) => <option key={s}>{s}</option>)}</select></div>
              <div><label className="label" htmlFor="e-sub">Sub-sector</label><input id="e-sub" name="subSector" defaultValue={org.subSector ?? ""} className="input" /></div>
              <div><label className="label" htmlFor="e-web">Website</label><input id="e-web" name="website" defaultValue={org.website ?? ""} className="input" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label" htmlFor="e-emp">Employees</label><input id="e-emp" name="employeeCount" defaultValue={org.employeeCount ?? ""} className="input" /></div>
                <div><label className="label" htmlFor="e-rev">Revenue band</label><select id="e-rev" name="revenueBand" defaultValue={org.revenueBand ?? ""} className="input"><option value="">Unknown</option>{REVENUE_BANDS.map((r) => <option key={r}>{r}</option>)}</select></div>
              </div>
              <div><label className="label" htmlFor="e-revs">Revenue source (required for revenue)</label><input id="e-revs" name="revenueSource" defaultValue={org.revenueSource ?? ""} className="input" placeholder="e.g. Annual report 2025, p.12" /></div>
              <div><label className="label" htmlFor="e-rel">Client status</label><select id="e-rel" name="relationshipStatus" defaultValue={org.relationshipStatus} className="input">{Object.entries(RELATIONSHIP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className="label" htmlFor="e-rs">Research status</label><select id="e-rs" name="researchStatus" defaultValue={org.researchStatus} className="input"><option value="NOT_STARTED">Not started</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETE">Complete</option></select></div>
              <div><label className="label" htmlFor="e-owner">Account owner</label><select id="e-owner" name="ownerId" defaultValue={org.ownerId ?? ""} className="input"><option value="">Unassigned</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
              <div><label className="label" htmlFor="e-desc">Overview</label><textarea id="e-desc" name="description" defaultValue={org.description ?? ""} rows={3} className="input" /></div>
              <div><label className="label" htmlFor="e-strat">Strategy & public priorities (cite sources)</label><textarea id="e-strat" name="strategyNotes" defaultValue={org.strategyNotes ?? ""} rows={4} className="input" /></div>
              <PendingButton>Save changes</PendingButton>
            </form>
          </Card>

          {can(user.role, "company:restrict") && (
            <Card title="Account restriction & data quality">
              <form action={setRestriction} className="space-y-2">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="restricted" value={org.restricted ? "false" : "true"} />
                {!org.restricted && <div><label className="label" htmlFor="rn">Restriction note</label><input id="rn" name="note" className="input" placeholder="e.g. Audit client – independence rules apply" /></div>}
                <PendingButton className="inline-flex items-center rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50">{org.restricted ? "Remove restriction" : "Restrict account"}</PendingButton>
              </form>
              <form action={mergeCompanies} className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <input type="hidden" name="keepId" value={id} />
                <label className="label" htmlFor="merge">Merge a duplicate into this record (record ID)</label>
                <input id="merge" name="dropId" className="input" placeholder="Duplicate record ID" />
                <ConfirmButton message="Merge the duplicate into this company? This cannot be undone." className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50">Merge duplicate</ConfirmButton>
              </form>
              <p className="mt-2 text-xs text-slate-500">Record ID: <code>{id}</code></p>
            </Card>
          )}

          <Card title="Research history">
            {org.research.length === 0 ? <p className="text-sm text-slate-500">No research activity yet.</p> : <ul className="space-y-1 text-xs">{org.research.map((r) => <li key={r.id}><strong>{r.action}</strong> · {r.createdAt.toLocaleString("en-GB")}{r.detail && <div className="text-slate-500">{r.detail}</div>}</li>)}</ul>}
          </Card>
        </div>
      </div>
    </>
  );
}

function Fact({ label, value, source }: { label: string; value: string | null | undefined; source?: string | null }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd>{value ? <>{value} {source && <SourceLink url={source} label="source" />}</> : <span className="text-slate-400">Unknown</span>}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <div>{children}</div>
    </div>
  );
}

