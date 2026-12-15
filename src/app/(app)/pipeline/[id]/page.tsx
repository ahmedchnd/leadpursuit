import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PURSUIT_STAGES, STAGE_LABELS, PRIORITIES, OUTREACH_TYPE_LABELS } from "@/lib/constants";
import { Badge, Card, DemoBadge, FlashMessages, LinkButton, PageHeader, StageBadge, fmtDate } from "@/components/ui";
import { ConfirmButton, PendingButton } from "@/components/client";
import { addCollaborator, addComment, deletePursuit, removeCollaborator, updatePursuit } from "../../../actions/pipeline";

export const metadata = { title: "Pursuit" };

export default async function PursuitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const p = await prisma.pursuit.findUnique({
    where: { id },
    include: {
      organisation: true,
      owner: true,
      collaborators: { include: { user: true } },
      activities: { include: { user: true }, orderBy: { createdAt: "desc" } },
      outreach: { orderBy: { createdAt: "desc" } },
      lead: { include: { scores: { orderBy: { createdAt: "desc" }, take: 1 } } },
    },
  });
  if (!p) notFound();
  const users = await prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const canAssign = can(user.role, "pursuit:assign");
  const valueBy = p.valueEnteredById ? await prisma.user.findUnique({ where: { id: p.valueEnteredById }, select: { name: true } }) : null;
  const overdue = p.dueDate && p.dueDate < new Date() && !["WON", "LOST"].includes(p.stage);

  return (
    <>
      <PageHeader
        title={p.title}
        description={<span className="flex flex-wrap items-center gap-2"><StageBadge stage={p.stage} /><Badge tone={p.priority === "HIGH" || p.priority === "CRITICAL" ? "red" : "slate"}>{p.priority.toLowerCase()} priority</Badge><DemoBadge show={p.isDemo} /><Link className="link" href={`/companies/${p.organisationId}`}>{p.organisation.name}</Link>{p.qualificationScore != null && <span>· qualification score {p.qualificationScore}</span>}</span>}
        actions={<><LinkButton href={`/outreach?organisationId=${p.organisationId}&pursuitId=${p.id}`} variant="primary">Draft engagement</LinkButton><LinkButton href={`/companies/${p.organisationId}/briefing`}>Briefing</LinkButton></>}
      />
      <FlashMessages searchParams={sp} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Pursuit details" className="lg:col-span-2">
          <form action={updatePursuit} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="id" value={p.id} />
            <div className="md:col-span-2"><label className="label" htmlFor="title">Opportunity title</label><input id="title" name="title" defaultValue={p.title} className="input" /></div>
            <div><label className="label" htmlFor="stage">Stage</label><select id="stage" name="stage" defaultValue={p.stage} className="input">{PURSUIT_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select></div>
            <div><label className="label" htmlFor="priority">Priority</label><select id="priority" name="priority" defaultValue={p.priority} className="input">{PRIORITIES.map((x) => <option key={x} value={x}>{x.toLowerCase()}</option>)}</select></div>
            <div><label className="label" htmlFor="ownerId">Owner</label><select id="ownerId" name="ownerId" defaultValue={p.ownerId ?? ""} className="input" disabled={!canAssign}><option value="">Unassigned</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>{!canAssign && <input type="hidden" name="ownerId" value={p.ownerId ?? ""} />}</div>
            <div><label className="label" htmlFor="practice">Practice</label><input id="practice" name="practice" defaultValue={p.practice ?? ""} className="input" /></div>
            <div><label className="label" htmlFor="sector">Sector</label><input id="sector" name="sector" defaultValue={p.sector ?? ""} className="input" /></div>
            <div><label className="label" htmlFor="estimatedValue">Estimated value (£, user-entered)</label><input id="estimatedValue" name="estimatedValue" defaultValue={p.estimatedValue?.toString() ?? ""} className="input" placeholder="Not entered" />{valueBy && <p className="mt-1 text-xs text-slate-500">Entered by {valueBy.name}</p>}</div>
            <div><label className="label" htmlFor="nextAction">Next action</label><input id="nextAction" name="nextAction" defaultValue={p.nextAction ?? ""} className="input" /></div>
            <div><label className="label" htmlFor="dueDate">Due date</label><input id="dueDate" name="dueDate" type="date" defaultValue={p.dueDate?.toISOString().slice(0, 10) ?? ""} className="input" />{overdue && <p className="mt-1 text-xs font-semibold text-red-600">Overdue</p>}</div>
            <div className="md:col-span-2"><label className="label" htmlFor="description">Opportunity description</label><textarea id="description" name="description" defaultValue={p.description ?? ""} rows={3} className="input" /></div>
            <div className="md:col-span-2"><label className="label" htmlFor="evidence">Evidence</label><textarea id="evidence" name="evidence" defaultValue={p.evidence ?? ""} rows={2} className="input" /></div>
            <div className="md:col-span-2"><label className="label" htmlFor="notes">Notes</label><textarea id="notes" name="notes" defaultValue={p.notes ?? ""} rows={3} className="input" /></div>
            <div className="md:col-span-2"><label className="label" htmlFor="outcomeReason">Outcome reason (required for Won/Lost)</label><input id="outcomeReason" name="outcomeReason" defaultValue={p.outcomeReason ?? ""} className="input" /></div>
            <div className="md:col-span-2 flex items-center justify-between">
              <PendingButton>Save changes</PendingButton>
            </div>
          </form>
          {canAssign && <form action={deletePursuit} className="mt-3 text-right"><input type="hidden" name="id" value={p.id} /><ConfirmButton message="Delete this pursuit and its activity history?" className="text-xs text-red-600 hover:underline">Delete pursuit</ConfirmButton></form>}
        </Card>

        <div className="space-y-6">
          <Card title="Team">
            <p className="text-sm">Owner: <strong>{p.owner?.name ?? "Unassigned"}</strong></p>
            <ul className="mt-2 space-y-1 text-sm">
              {p.collaborators.map((c) => (
                <li key={c.userId} className="flex items-center justify-between">{c.user.name}{canAssign && <form action={removeCollaborator}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="userId" value={c.userId} /><button className="text-xs text-red-600 hover:underline">Remove</button></form>}</li>
              ))}
              {p.collaborators.length === 0 && <li className="text-slate-500">No collaborators.</li>}
            </ul>
            {canAssign && (
              <form action={addCollaborator} className="mt-3 flex gap-2">
                <input type="hidden" name="id" value={p.id} />
                <label htmlFor="collab" className="sr-only">Add collaborator</label>
                <select id="collab" name="userId" className="input"><option value="">Add collaborator…</option>{users.filter((u) => u.id !== p.ownerId && !p.collaborators.some((c) => c.userId === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
                <PendingButton>Add</PendingButton>
              </form>
            )}
          </Card>
          <Card title="Outreach drafts">
            {p.outreach.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : <ul className="space-y-1 text-sm">{p.outreach.map((o) => <li key={o.id}><Link className="link" href={`/outreach/${o.id}`}>{OUTREACH_TYPE_LABELS[o.type]}</Link> · <span className="text-xs">{o.status.replace(/_/g, " ").toLowerCase()}</span></li>)}</ul>}
          </Card>
          <Card title="Activity history">
            <div id="activity" />
            <form action={addComment} className="mb-3 space-y-2">
              <input type="hidden" name="id" value={p.id} />
              <label htmlFor="message" className="sr-only">Comment</label>
              <textarea id="message" name="message" rows={2} className="input" placeholder="Add a comment for the pursuit team…" required />
              <PendingButton>Comment</PendingButton>
            </form>
            <ol className="space-y-2 text-sm">
              {p.activities.map((a) => (
                <li key={a.id} className="border-l-2 border-slate-200 pl-3">
                  <p className={a.type === "COMMENT" ? "" : "text-slate-600"}>{a.message}</p>
                  <p className="text-xs text-slate-500">{a.user?.name ?? "System"} · {a.type.toLowerCase().replace(/_/g, " ")} · {a.createdAt.toLocaleString("en-GB")}</p>
                </li>
              ))}
            </ol>
          </Card>
          <p className="text-xs text-slate-500">Created {fmtDate(p.createdAt)} · updated {fmtDate(p.updatedAt)}</p>
        </div>
      </div>
    </>
  );
}
