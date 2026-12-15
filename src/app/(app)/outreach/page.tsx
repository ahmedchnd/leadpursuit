import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { demoFilter } from "@/lib/settings";
import { OUTREACH_TYPE_LABELS } from "@/lib/constants";
import { Badge, Card, EmptyState, FlashMessages, GeneratedBadge, Notice, PageHeader, fmtDate } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { generateDraft } from "../../actions/outreach";

export const metadata = { title: "Outreach Studio" };

const STATUS_TONE: Record<string, "slate" | "amber" | "green" | "red" | "blue"> = { DRAFT: "slate", PENDING_APPROVAL: "amber", APPROVED: "green", REJECTED: "red", SENT_MANUALLY: "blue" };

export default async function OutreachPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  await requireUser();
  const demo = await demoFilter();
  const where: Prisma.OutreachDraftWhereInput = { organisation: demo };
  if (sp.status) where.status = sp.status as Prisma.OutreachDraftWhereInput["status"];
  const [orgs, drafts, services] = await Promise.all([
    prisma.organisation.findMany({ where: { saved: true, ...demo }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.outreachDraft.findMany({ where, orderBy: { updatedAt: "desc" }, take: 100, include: { organisation: { select: { name: true } }, createdBy: { select: { name: true } } } }),
    prisma.serviceOffering.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const orgId = sp.organisationId;
  const [stakeholders, pursuits] = orgId
    ? await Promise.all([
        prisma.stakeholder.findMany({ where: { organisationId: orgId }, orderBy: { verified: "desc" } }),
        prisma.pursuit.findMany({ where: { organisationId: orgId }, select: { id: true, title: true } }),
      ])
    : [[], []];

  return (
    <>
      <PageHeader title="Outreach Studio" description="Research-informed drafts that use only verified company data, approved capability statements and your context. Every external communication requires review and approval. No bulk or automated sending." />
      <FlashMessages searchParams={sp as Record<string, string>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Generate a draft" className="lg:col-span-1">
          <form method="get" className="mb-3 flex gap-2">
            <label htmlFor="org-pick" className="sr-only">Company</label>
            <select id="org-pick" name="organisationId" defaultValue={orgId ?? ""} className="input"><option value="">Choose company…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            <button className="rounded-md border border-slate-300 bg-white px-3 text-sm">Select</button>
          </form>
          {!orgId ? <Notice tone="info">Select a company to load its verified stakeholders and pursuits.</Notice> : (
            <form action={generateDraft} className="space-y-3">
              <input type="hidden" name="organisationId" value={orgId} />
              <div><label className="label" htmlFor="type">Draft type</label><select id="type" name="type" className="input">{Object.entries(OUTREACH_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div><label className="label" htmlFor="serviceId">Approved capability</label><select id="serviceId" name="serviceId" className="input"><option value="">None</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div><label className="label" htmlFor="stakeholderId">Recipient (stakeholder)</label><select id="stakeholderId" name="stakeholderId" className="input"><option value="">Role-based / none</option>{stakeholders.map((s) => <option key={s.id} value={s.id}>{s.name ? `${s.name} – ` : ""}{s.roleTitle}{s.verified ? " (verified)" : " (unverified)"}</option>)}</select></div>
              <div><label className="label" htmlFor="pursuitId">Pursuit</label><select id="pursuitId" name="pursuitId" defaultValue={sp.pursuitId ?? ""} className="input"><option value="">None</option>{pursuits.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
              <div><label className="label" htmlFor="context">Your context (optional)</label><textarea id="context" name="context" rows={3} className="input" placeholder="e.g. We met at the FS Tech Forum in May. Do not include confidential client information." /></div>
              <PendingButton pendingLabel="Drafting…">Generate draft</PendingButton>
              <p className="text-xs text-slate-500">Drafts are checked against suppression records and account restrictions.</p>
            </form>
          )}
        </Card>

        <Card title="Drafts" className="lg:col-span-2" actions={
          <form method="get" className="flex items-center gap-2 text-xs">
            {orgId && <input type="hidden" name="organisationId" value={orgId} />}
            <label htmlFor="status" className="sr-only">Status</label>
            <select id="status" name="status" defaultValue={sp.status ?? ""} className="rounded border border-slate-300 px-2 py-1"><option value="">All statuses</option>{Object.keys(STATUS_TONE).map((s) => <option key={s} value={s}>{s.replace(/_/g, " ").toLowerCase()}</option>)}</select>
            <button className="underline">Filter</button>
          </form>
        }>
          {drafts.length === 0 ? <EmptyState title="No drafts yet" /> : (
            <table className="table">
              <thead><tr><th>Draft</th><th>Company</th><th>Status</th><th>Source</th><th>Author</th><th>Updated</th></tr></thead>
              <tbody>
                {drafts.map((d) => (
                  <tr key={d.id}>
                    <td><Link className="link" href={`/outreach/${d.id}`}>{OUTREACH_TYPE_LABELS[d.type]}</Link>{d.subject && <div className="text-xs text-slate-500">{d.subject}</div>}</td>
                    <td className="text-xs">{d.organisation.name}</td>
                    <td><Badge tone={STATUS_TONE[d.status]}>{d.status.replace(/_/g, " ").toLowerCase()}</Badge>{d.suppressionResult && d.suppressionResult !== "Clear" && <div className="mt-1"><Badge tone="red">Suppressed</Badge></div>}</td>
                    <td><GeneratedBadge by={d.generatedBy} /></td>
                    <td className="text-xs">{d.createdBy?.name ?? "—"}</td>
                    <td className="text-xs">{fmtDate(d.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
