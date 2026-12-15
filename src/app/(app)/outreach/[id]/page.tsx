import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { OUTREACH_TYPE_LABELS } from "@/lib/constants";
import { Badge, Card, FlashMessages, GeneratedBadge, Notice, PageHeader } from "@/components/ui";
import { CopyButton, PendingButton, DecisionButton } from "@/components/client";
import { decideDraft, markSent, saveDraft, submitForApproval } from "../../../actions/outreach";

export const metadata = { title: "Outreach draft" };

export default async function DraftPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const d = await prisma.outreachDraft.findUnique({ where: { id }, include: { organisation: true, stakeholder: true, createdBy: true, approvedBy: true, pursuit: true } });
  if (!d) notFound();
  const locked = d.status === "APPROVED" || d.status === "SENT_MANUALLY";
  const inputs = d.inputs as { verifiedDevelopments?: Array<{ title: string; url: string | null; source: string | null }>; approvedCapability?: { name: string } | null; userContext?: string | null } | null;
  const suppressed = d.suppressionResult && d.suppressionResult !== "Clear";
  const text = `${d.subject ? `Subject: ${d.subject}\n\n` : ""}${d.body}`;
  return (
    <>
      <PageHeader
        title={OUTREACH_TYPE_LABELS[d.type]}
        description={<span className="flex flex-wrap items-center gap-2"><Badge tone={d.status === "APPROVED" ? "green" : d.status === "PENDING_APPROVAL" ? "amber" : d.status === "REJECTED" ? "red" : "slate"}>{d.status.replace(/_/g, " ").toLowerCase()}</Badge><GeneratedBadge by={d.generatedBy} /><Link className="link" href={`/companies/${d.organisationId}`}>{d.organisation.name}</Link>{d.pursuit && <>· <Link className="link" href={`/pipeline/${d.pursuit.id}`}>{d.pursuit.title}</Link></>}</span>}
      />
      <FlashMessages searchParams={sp} />
      {suppressed && <div className="mb-4"><Notice tone="error" title="Do not send">{d.suppressionResult}</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Draft" className="lg:col-span-2">
          <form action={saveDraft} className="space-y-3">
            <input type="hidden" name="id" value={d.id} />
            {d.type !== "LINKEDIN_CONNECTION" && <div><label className="label" htmlFor="subject">Subject</label><input id="subject" name="subject" defaultValue={d.subject ?? ""} className="input" disabled={locked} /></div>}
            <div><label className="label" htmlFor="body">Body</label><textarea id="body" name="body" defaultValue={d.body} rows={16} className="input font-mono text-[13px]" disabled={locked} />
              {d.type === "LINKEDIN_CONNECTION" && <p className="mt-1 text-xs text-slate-500">LinkedIn connection notes are limited to 300 characters ({d.body.length} used). Send it yourself from your own LinkedIn account — OpportunityIQ never automates LinkedIn.</p>}
            </div>
            {!locked && <div className="flex gap-2"><PendingButton>Save edits</PendingButton></div>}
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            {d.status === "DRAFT" || d.status === "REJECTED" ? (
              <form action={submitForApproval}><input type="hidden" name="id" value={d.id} /><PendingButton>Submit for approval</PendingButton></form>
            ) : null}
            {d.status === "APPROVED" && (
              <>
                <CopyButton text={text} label="Copy approved text" />
                {d.stakeholder?.businessEmail && d.type !== "LINKEDIN_CONNECTION" && (
                  <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm" href={`mailto:${d.stakeholder.businessEmail}?subject=${encodeURIComponent(d.subject ?? "")}&body=${encodeURIComponent(d.body)}`}>Open in my email client</a>
                )}
                <form action={markSent}><input type="hidden" name="id" value={d.id} /><PendingButton>Record as sent</PendingButton></form>
              </>
            )}
            {d.status !== "APPROVED" && d.status !== "SENT_MANUALLY" && <span className="text-xs text-slate-500">Copy and send become available after approval.</span>}
          </div>
        </Card>

        <div className="space-y-6">
          {d.status === "PENDING_APPROVAL" && can(user.role, "outreach:approve") && (
            <Card title="Approval">
              <form action={decideDraft} className="space-y-2">
                <input type="hidden" name="decision" defaultValue="" />
                <input type="hidden" name="id" value={d.id} />
                <label className="label" htmlFor="comment">Reviewer comment</label>
                <textarea id="comment" name="comment" rows={2} className="input" />
                <ul className="list-disc pl-5 text-xs text-slate-600">
                  <li>Every claim is supported by the listed inputs.</li>
                  <li>No confidential client information or unapproved credentials.</li>
                  <li>Lawful basis and opt-out are appropriate (UK GDPR / PECR).</li>
                </ul>
                <div className="flex gap-2">
                  <DecisionButton value="APPROVED" className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">Approve</DecisionButton>
                  <DecisionButton value="REJECTED" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium">Reject</DecisionButton>
                </div>
                {d.createdById === user.id && user.role !== "ADMIN" && <p className="text-xs text-amber-700">You created this draft — another approver must approve it.</p>}
              </form>
            </Card>
          )}
          <Card title="Inputs used (provenance)">
            <p className="text-xs font-semibold uppercase text-slate-500">Verified developments</p>
            <ul className="mb-2 list-disc pl-5 text-xs">{inputs?.verifiedDevelopments?.length ? inputs.verifiedDevelopments.map((v, i) => <li key={i}>{v.title} {v.url && <a className="link" href={v.url} target="_blank" rel="noopener noreferrer">({v.source ?? "source"})</a>}</li>) : <li>None</li>}</ul>
            <p className="text-xs font-semibold uppercase text-slate-500">Approved capability</p>
            <p className="mb-2 text-xs">{inputs?.approvedCapability?.name ?? "None"}</p>
            <p className="text-xs font-semibold uppercase text-slate-500">Recipient</p>
            <p className="mb-2 text-xs">{d.stakeholder ? `${d.stakeholder.name ?? ""} ${d.stakeholder.roleTitle} ${d.stakeholder.verified ? "(verified)" : "(unverified)"}` : "Role-based"}</p>
            <p className="text-xs font-semibold uppercase text-slate-500">User context</p>
            <p className="text-xs">{inputs?.userContext ?? "None"}</p>
          </Card>
          <Card title="Audit">
            <ul className="space-y-1 text-xs">
              <li>Created by {d.createdBy?.name ?? "—"} · {d.createdAt.toLocaleString("en-GB")}</li>
              <li>Suppression check: {d.suppressionChecked ? d.suppressionResult : "not run"}</li>
              {d.approvedBy && <li>Approved by {d.approvedBy.name} · {d.approvedAt?.toLocaleString("en-GB")}</li>}
              {d.reviewComment && <li>Reviewer comment: {d.reviewComment}</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
