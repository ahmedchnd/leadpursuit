import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getAllowInternalAi, getRetention } from "@/lib/settings";
import { Badge, Card, EmptyState, FlashMessages, Notice, fmtDate } from "@/components/ui";
import { ConfirmButton, PendingButton } from "@/components/client";
import { addSuppression, createDsr, deleteSuppression, eraseSubject, saveRetention, updateDsr } from "../../../actions/settings";

export const metadata = { title: "Privacy & compliance" };

const RETENTION_LABELS: Record<string, string> = {
  signalsDays: "Signals (days)",
  stakeholdersInactiveDays: "Unverified stakeholders with no activity (days)",
  outreachDraftsDays: "Unsent outreach drafts (days)",
  auditLogDays: "Audit log (days)",
  ingestionRunsDays: "Ingestion run logs (days)",
};
const REASONS = ["OPT_OUT", "CLIENT_RESTRICTION", "LEGAL_HOLD", "TPS_CTPS", "ERASURE_REQUEST", "OTHER"];

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const admin = can(user.role, "privacy:manage");
  const canSuppress = can(user.role, "suppression:manage");
  const [suppressions, retention, allowAi, dsrs] = await Promise.all([
    prisma.suppressionRecord.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { organisation: { select: { name: true } } } }),
    getRetention(),
    getAllowInternalAi(),
    admin ? prisma.dataSubjectRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }) : Promise.resolve([]),
  ]);
  const dsr = admin && sp.dsr ? await prisma.dataSubjectRequest.findUnique({ where: { id: sp.dsr } }) : null;
  const matches = dsr
    ? await prisma.stakeholder.findMany({
        where: { OR: [{ name: { contains: dsr.subject, mode: "insensitive" } }, { businessEmail: { equals: dsr.subject, mode: "insensitive" } }] },
        include: { organisation: { select: { name: true } } },
        take: 50,
      })
    : [];

  return (
    <>
      <FlashMessages searchParams={sp} />
      <div className="mb-4"><Notice tone="info" title="UK GDPR & PECR">OpportunityIQ processes business-contact data under legitimate interests. Record the lawful basis on each stakeholder, honour objections via the suppression list, and never send unsolicited bulk electronic marketing. Outreach drafts are always individually reviewed and sent by a person outside the app.</Notice></div>

      {dsr && (
        <Card title={`Data subject request: ${dsr.type} — “${dsr.subject}”`} className="mb-6">
          <p className="text-sm">Status <Badge tone={dsr.status === "COMPLETED" ? "green" : "amber"}>{dsr.status}</Badge> · due {fmtDate(dsr.dueAt)}{dsr.details && <> · {dsr.details}</>}</p>
          {dsr.resolution && <p className="mt-1 text-sm text-slate-600">Resolution: {dsr.resolution}</p>}
          <h3 className="mt-4 text-sm font-semibold">Matching stakeholder records ({matches.length})</h3>
          {matches.length ? (
            <form action={eraseSubject} className="mt-2 space-y-2">
              <input type="hidden" name="dsrId" value={dsr.id} />
              <ul className="space-y-1 text-sm">{matches.map((m) => <li key={m.id}><label className="flex items-center gap-2"><input type="checkbox" name="stakeholderIds" value={m.id} /> {m.name ?? "(unnamed)"} — {m.roleTitle} at {m.organisation.name}{m.businessEmail && ` · ${m.businessEmail}`}</label></li>)}</ul>
              {dsr.type === "ACCESS" && <p className="text-xs text-slate-500">For an access request, export the records above (company profile → stakeholders) and provide them to the data subject.</p>}
              <ConfirmButton message="Permanently erase the selected records and add them to the suppression list?" className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white">Erase selected & suppress</ConfirmButton>
            </form>
          ) : <p className="text-sm text-slate-500">No stakeholder records match this name or email.</p>}
          <form action={updateDsr} className="mt-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={dsr.id} />
            <div><label className="label" htmlFor="status">Status</label><select id="status" name="status" defaultValue={dsr.status} className="input w-auto">{["OPEN", "IN_PROGRESS", "COMPLETED", "REJECTED"].map((s) => <option key={s}>{s}</option>)}</select></div>
            <div className="flex-1"><label className="label" htmlFor="resolution">Resolution note</label><input id="resolution" name="resolution" defaultValue={dsr.resolution ?? ""} className="input" /></div>
            <PendingButton>Update</PendingButton>
          </form>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Suppression list (${suppressions.length})`}>
          {suppressions.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {suppressions.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-2 py-2">
                  <div>
                    <div className="font-medium">{[s.personName, s.email, s.domain && `@${s.domain}`, s.organisation?.name].filter(Boolean).join(" · ")}</div>
                    <div className="text-xs text-slate-500">{s.reason} · {s.source} · added {fmtDate(s.createdAt)}{s.expiresAt && ` · expires ${fmtDate(s.expiresAt)}`}</div>
                  </div>
                  {admin && <form action={deleteSuppression}><input type="hidden" name="id" value={s.id} /><ConfirmButton message="Remove this suppression record?" className="text-xs text-red-600 hover:underline">Remove</ConfirmButton></form>}
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No suppression records" />}
          {canSuppress && (
            <form action={addSuppression} className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
              <input name="personName" placeholder="Person's name" className="input" aria-label="Person's name" />
              <input name="email" type="email" placeholder="Email" className="input" aria-label="Email" />
              <input name="domain" placeholder="Domain (e.g. example.com)" className="input" aria-label="Domain" />
              <select name="reason" className="input" aria-label="Reason">{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
              <input name="source" placeholder="Source (e.g. email reply)" className="input" aria-label="Source" />
              <input name="expiresDays" type="number" min={1} placeholder="Expires in days (blank = never)" className="input" aria-label="Expires in days" />
              <div className="col-span-2"><PendingButton>Add suppression</PendingButton></div>
            </form>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Retention & AI data policy">
            <form action={saveRetention} className="space-y-2">
              {Object.entries(RETENTION_LABELS).map(([k, l]) => (
                <div key={k} className="flex items-center justify-between gap-3"><label htmlFor={k} className="text-sm">{l}</label><input id={k} name={k} type="number" min={30} defaultValue={(retention as Record<string, number>)[k]} disabled={!admin} className="input w-28 text-right" /></div>
              ))}
              <label className="flex items-start gap-2 pt-2 text-sm"><input type="checkbox" name="allowInternalDataToAi" defaultChecked={allowAi} disabled={!admin} className="mt-1" /> <span>Allow documents classified <strong>INTERNAL</strong> to be sent to the external AI provider for briefings. CONFIDENTIAL and RESTRICTED documents are never sent.</span></label>
              {admin && <PendingButton>Save policy</PendingButton>}
            </form>
            <p className="mt-2 text-xs text-slate-500">Retention is applied daily by the background worker (job <code>retention.apply</code>).</p>
          </Card>

          {admin && (
            <Card title="Data subject requests">
              {dsrs.length ? (
                <ul className="mb-4 divide-y divide-slate-100 text-sm">{dsrs.map((d) => <li key={d.id} className="flex justify-between py-1.5"><a className="link" href={`/settings/privacy?dsr=${d.id}`}>{d.type}: {d.subject}</a><span className="text-xs text-slate-500">{d.status} · due {fmtDate(d.dueAt)}</span></li>)}</ul>
              ) : <p className="mb-4 text-sm text-slate-500">No requests logged.</p>}
              <form action={createDsr} className="grid grid-cols-2 gap-2">
                <select name="type" className="input" aria-label="Request type">{["ACCESS", "CORRECTION", "DELETION", "OBJECTION"].map((t) => <option key={t}>{t}</option>)}</select>
                <input name="subject" required placeholder="Name or email of the data subject" className="input" aria-label="Data subject" />
                <input name="details" placeholder="Details (optional)" className="input col-span-2" aria-label="Details" />
                <div className="col-span-2"><PendingButton>Log request</PendingButton></div>
              </form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
