import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PURSUIT_STAGES, STAGE_LABELS, PRIORITIES } from "@/lib/constants";
import { Card, FlashMessages, Notice, PageHeader } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { createPursuit } from "../../../actions/pipeline";

export const metadata = { title: "New pursuit" };

export default async function NewPursuitPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const [orgs, users, services] = await Promise.all([
    prisma.organisation.findMany({ where: { OR: [{ saved: true }, { id: sp.organisationId ?? "" }] }, orderBy: { name: "asc" }, select: { id: true, name: true, sector: true, restricted: true, relationshipStatus: true } }),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.serviceOffering.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const signal = sp.signalId ? await prisma.signal.findUnique({ where: { id: sp.signalId }, include: { matches: { include: { service: true }, orderBy: { matchScore: "desc" }, take: 1 } } }) : null;
  const org = orgs.find((o) => o.id === sp.organisationId);
  const practice = signal?.matches[0]?.service.practice;
  const back = `/pipeline/new?${new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["notice", "error"].includes(k)) as [string, string][]).toString()}`;
  return (
    <>
      <PageHeader title="New pursuit" description="Create a persistent pursuit record. Estimated value is optional and must be entered by a person — it is never generated." />
      <FlashMessages searchParams={sp as Record<string, string>} />
      {org && (org.restricted || org.relationshipStatus === "RESTRICTED") && <div className="mb-4"><Notice tone="error">This account is restricted. Only partners or administrators can create pursuits on it.</Notice></div>}
      <Card>
        <form action={createPursuit} className="grid gap-3 md:grid-cols-2">
          <input type="hidden" name="back" value={back} />
          {sp.leadId && <input type="hidden" name="leadId" value={sp.leadId} />}
          <div><label className="label" htmlFor="organisationId">Company *</label>
            <select id="organisationId" name="organisationId" required defaultValue={sp.organisationId ?? ""} className="input"><option value="">Choose…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          </div>
          <div><label className="label" htmlFor="title">Opportunity title *</label><input id="title" name="title" required className="input" defaultValue={signal ? `${signal.title.slice(0, 120)}` : ""} /></div>
          <div><label className="label" htmlFor="practice">Practice</label><input id="practice" name="practice" list="practices" className="input" defaultValue={practice ?? ""} /><datalist id="practices">{[...new Set(services.map((s) => s.practice))].map((p) => <option key={p} value={p} />)}</datalist></div>
          <div><label className="label" htmlFor="sector">Sector</label><input id="sector" name="sector" className="input" defaultValue={org?.sector ?? ""} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="description">Opportunity description</label><textarea id="description" name="description" rows={3} className="input" defaultValue={signal?.description ?? ""} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="evidence">Evidence</label><textarea id="evidence" name="evidence" rows={2} className="input" defaultValue={signal ? `${signal.title} — ${signal.sourcePublisher ?? ""} ${signal.sourceUrl ?? ""}`.trim() : ""} /></div>
          <div><label className="label" htmlFor="ownerId">Owner</label><select id="ownerId" name="ownerId" defaultValue={user.id} className="input" disabled={!can(user.role, "pursuit:assign")}>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>{!can(user.role, "pursuit:assign") && <input type="hidden" name="ownerId" value={user.id} />}</div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label" htmlFor="stage">Stage</label><select id="stage" name="stage" className="input" defaultValue={signal ? "RESEARCHING" : "DISCOVERED"}>{PURSUIT_STAGES.filter((s) => s !== "WON" && s !== "LOST").map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select></div>
            <div><label className="label" htmlFor="priority">Priority</label><select id="priority" name="priority" className="input" defaultValue="MEDIUM">{PRIORITIES.map((p) => <option key={p} value={p}>{p.toLowerCase()}</option>)}</select></div>
          </div>
          <div><label className="label" htmlFor="nextAction">Next action</label><input id="nextAction" name="nextAction" className="input" defaultValue={signal?.suggestedNextAction ?? ""} /></div>
          <div><label className="label" htmlFor="dueDate">Due date</label><input id="dueDate" name="dueDate" type="date" className="input" /></div>
          <div><label className="label" htmlFor="estimatedValue">Estimated value (£, optional, user-entered)</label><input id="estimatedValue" name="estimatedValue" inputMode="decimal" className="input" placeholder="Leave blank if unknown" /></div>
          <div className="md:col-span-2"><PendingButton>Create pursuit</PendingButton></div>
        </form>
      </Card>
    </>
  );
}
