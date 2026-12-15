import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { demoFilter } from "@/lib/settings";
import { PURSUIT_STAGES, STAGE_LABELS, PRIORITIES } from "@/lib/constants";
import { Badge, Card, EmptyState, FlashMessages, LinkButton, PageHeader, StageBadge, fmtDate, DemoBadge } from "@/components/ui";
import { Kanban } from "@/components/kanban";

export const metadata = { title: "Pursuit Pipeline" };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const demo = await demoFilter();
  const view = sp.view === "table" ? "table" : "kanban";
  const where: Prisma.PursuitWhereInput = { ...demo };
  if (sp.owner === "me") where.OR = [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }];
  else if (sp.owner) where.ownerId = sp.owner;
  if (sp.practice) where.practice = sp.practice;
  if (sp.priority) where.priority = sp.priority as Prisma.PursuitWhereInput["priority"];
  if (sp.stage) where.stage = sp.stage as Prisma.PursuitWhereInput["stage"];
  if (sp.q) where.AND = [{ OR: [{ title: { contains: sp.q, mode: "insensitive" } }, { organisation: { name: { contains: sp.q, mode: "insensitive" } } }] }];
  if (sp.due === "overdue") where.dueDate = { lt: new Date() };
  const sortKey = sp.sort ?? "due";
  const orderBy: Prisma.PursuitOrderByWithRelationInput =
    sortKey === "score" ? { qualificationScore: { sort: "desc", nulls: "last" } } : sortKey === "updated" ? { updatedAt: "desc" } : sortKey === "title" ? { title: "asc" } : { dueDate: { sort: "asc", nulls: "last" } };
  const [pursuits, users, practices] = await Promise.all([
    prisma.pursuit.findMany({ where, orderBy, include: { organisation: { select: { name: true } }, owner: { select: { name: true } }, collaborators: { include: { user: { select: { name: true } } } } } }),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.pursuit.findMany({ distinct: ["practice"], select: { practice: true }, where: { practice: { not: null } } }),
  ]);
  const now = new Date();
  const qs = (extra: Record<string, string>) => `/pipeline?${new URLSearchParams(Object.entries({ ...sp, ...extra }).filter(([k, v]) => v && !["notice", "error"].includes(k)) as [string, string][]).toString()}`;
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["view", "notice", "error"].includes(k)) as [string, string][]).toString();

  return (
    <>
      <PageHeader
        title="Pursuit Pipeline"
        description="Discovered → Researching → Qualified → Contact Strategy → Outreach → Meeting → Active Opportunity → Proposal → Won/Lost. Values are only ever user-entered."
        actions={<><LinkButton href="/pipeline/new" variant="primary">New pursuit</LinkButton><LinkButton href={`/api/export/pursuits?${exportQs}`}>Export CSV</LinkButton></>}
      />
      <FlashMessages searchParams={sp as Record<string, string>} />
      <form method="get" className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-4 lg:grid-cols-7">
        <input type="hidden" name="view" value={view} />
        <div className="col-span-2"><label className="label" htmlFor="q">Search</label><input id="q" name="q" defaultValue={sp.q} className="input" /></div>
        <div><label className="label" htmlFor="owner">Owner</label><select id="owner" name="owner" defaultValue={sp.owner ?? ""} className="input"><option value="">Anyone</option><option value="me">Me (owner/collaborator)</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div><label className="label" htmlFor="practice">Practice</label><select id="practice" name="practice" defaultValue={sp.practice ?? ""} className="input"><option value="">Any</option>{practices.map((p) => <option key={p.practice} value={p.practice!}>{p.practice}</option>)}</select></div>
        <div><label className="label" htmlFor="priority">Priority</label><select id="priority" name="priority" defaultValue={sp.priority ?? ""} className="input"><option value="">Any</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p.toLowerCase()}</option>)}</select></div>
        <div><label className="label" htmlFor="due">Due</label><select id="due" name="due" defaultValue={sp.due ?? ""} className="input"><option value="">Any</option><option value="overdue">Overdue</option></select></div>
        <div className="flex items-end gap-2"><button className="rounded-md bg-brand-600 px-3 py-2 text-sm font-medium text-white">Filter</button><Link href={`/pipeline?view=${view}`} className="text-sm underline">Clear</Link></div>
      </form>
      <div className="mb-3 flex gap-2 text-sm" role="tablist">
        <Link role="tab" aria-selected={view === "kanban"} href={qs({ view: "kanban" })} className={`rounded-md px-3 py-1 ${view === "kanban" ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>Kanban</Link>
        <Link role="tab" aria-selected={view === "table"} href={qs({ view: "table" })} className={`rounded-md px-3 py-1 ${view === "table" ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>Table</Link>
      </div>
      {pursuits.length === 0 ? <EmptyState title="No pursuits">Create one from a company profile, a signal, or a qualified lead.</EmptyState> : view === "kanban" ? (
        <Kanban
          stages={[...PURSUIT_STAGES]}
          labels={STAGE_LABELS}
          cards={pursuits.map((p) => ({ id: p.id, title: p.title, company: p.organisation.name, owner: p.owner?.name ?? null, priority: p.priority, dueDate: p.dueDate ? fmtDate(p.dueDate) : null, stage: p.stage, score: p.qualificationScore, isDemo: p.isDemo, overdue: !!p.dueDate && p.dueDate < now && !["WON", "LOST"].includes(p.stage) }))}
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr>
                <th><Link href={qs({ sort: "title" })}>Opportunity</Link></th><th>Company</th><th>Stage</th><th>Practice</th><th>Priority</th>
                <th><Link href={qs({ sort: "score" })}>Score</Link></th><th>Owner / collaborators</th><th>Next action</th><th><Link href={qs({ sort: "due" })}>Due</Link></th><th>Est. value</th>
              </tr></thead>
              <tbody>
                {pursuits.map((p) => (
                  <tr key={p.id}>
                    <td><Link className="link font-medium" href={`/pipeline/${p.id}`}>{p.title}</Link><div><DemoBadge show={p.isDemo} /></div></td>
                    <td className="text-xs">{p.organisation.name}</td>
                    <td><StageBadge stage={p.stage} /></td>
                    <td className="text-xs">{p.practice ?? "—"}</td>
                    <td><Badge tone={p.priority === "CRITICAL" || p.priority === "HIGH" ? "red" : "slate"}>{p.priority.toLowerCase()}</Badge></td>
                    <td className="tabular-nums">{p.qualificationScore ?? "—"}</td>
                    <td className="text-xs">{p.owner?.name ?? "Unassigned"}{p.collaborators.length > 0 && <div className="text-slate-500">+ {p.collaborators.map((c) => c.user.name).join(", ")}</div>}</td>
                    <td className="max-w-xs text-xs">{p.nextAction ?? "—"}</td>
                    <td className={`whitespace-nowrap text-xs ${p.dueDate && p.dueDate < now && !["WON", "LOST"].includes(p.stage) ? "font-semibold text-red-600" : ""}`}>{fmtDate(p.dueDate)}</td>
                    <td className="text-xs">{p.estimatedValue ? `£${Number(p.estimatedValue).toLocaleString("en-GB")}` : <span className="text-slate-400">Not entered</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
