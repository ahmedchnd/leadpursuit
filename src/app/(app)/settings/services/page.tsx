import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { SECTORS, BUYER_PERSONAS } from "@/lib/constants";
import { Badge, Card, FlashMessages, Notice } from "@/components/ui";
import { ConfirmButton, PendingButton } from "@/components/client";
import { deleteService, importServices, saveService } from "../../../actions/settings";

export const metadata = { title: "Service catalogue" };

export default async function ServicesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const admin = can(user.role, "service:manage");
  const services = await prisma.serviceOffering.findMany({ orderBy: [{ practice: "asc" }, { name: "asc" }], include: { _count: { select: { matches: true } } } });
  const editing = sp.edit ? services.find((s) => s.id === sp.edit) : null;
  return (
    <>
      <FlashMessages searchParams={sp} />
      <div className="mb-4"><Notice tone="info">The catalogue drives capability matching and outreach. Credentials and case studies are only ever taken from this approved list — they are never generated. Example services are starting points and must be reviewed by an administrator.</Notice></div>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          {services.map((s) => (
            <Card key={s.id} title={<span className="flex flex-wrap items-center gap-2">{s.name}{s.isExample && <Badge tone="amber">Example – review</Badge>}{!s.active && <Badge>Inactive</Badge>}</span>} actions={<span className="text-xs text-slate-500">{s.practice} · {s._count.matches} matches</span>}>
              <p className="text-sm text-slate-700">Our {s.name} team {s.description}</p>
              <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <Row label="Target challenges" v={s.targetChallenges} />
                <Row label="Industries" v={s.industries} />
                <Row label="Buyer personas" v={s.buyerPersonas} />
                <Row label="Delivery capabilities" v={s.deliveryCapabilities} />
                <Row label="Trigger keywords" v={s.triggerKeywords} />
                <Row label="Approved credentials" v={s.approvedCredentials} empty="None approved — no credentials will be cited" />
                <Row label="Case studies" v={s.caseStudies} empty="None approved" />
              </dl>
              {admin && <div className="mt-3 flex gap-3 text-sm"><a className="link" href={`/settings/services?edit=${s.id}`}>Edit</a><form action={deleteService}><input type="hidden" name="id" value={s.id} /><ConfirmButton message={`Delete ${s.name}? Existing matches will be removed.`} className="text-red-600 hover:underline">Delete</ConfirmButton></form></div>}
            </Card>
          ))}
        </div>
        {admin && (
          <div className="space-y-4 lg:col-span-2">
            <Card title={editing ? `Edit: ${editing.name}` : "Add a service"}>
              <form action={saveService} className="space-y-2" key={editing?.id ?? "new"}>
                {editing && <input type="hidden" name="id" value={editing.id} />}
                <F id="name" label="Service name" d={editing?.name} required />
                <F id="practice" label="Practice" d={editing?.practice} required />
                <T id="description" label="Description (completes “Our … team …”)" d={editing?.description} />
                <T id="targetChallenges" label="Target client challenges (comma/line separated)" d={editing?.targetChallenges.join("\n")} />
                <T id="industries" label={`Relevant industries (${SECTORS.slice(0, 3).join(", ")}…)`} d={editing?.industries.join(", ")} />
                <T id="buyerPersonas" label={`Typical buyer personas (${BUYER_PERSONAS.slice(0, 3).join(", ")}…)`} d={editing?.buyerPersonas.join(", ")} />
                <T id="deliveryCapabilities" label="Delivery capabilities" d={editing?.deliveryCapabilities.join("\n")} />
                <T id="triggerKeywords" label="Opportunity trigger keywords" d={editing?.triggerKeywords.join(", ")} />
                <T id="approvedCredentials" label="Approved credentials (one per line)" d={editing?.approvedCredentials.join("\n")} />
                <T id="caseStudies" label="Supporting case studies (one per line, approved references only)" d={editing?.caseStudies.join("\n")} />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="credentialsApproved" /> I confirm the credentials and case studies above are approved for external use.</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> Active</label>
                <PendingButton>{editing ? "Save service" : "Add service"}</PendingButton>
                {editing && <a href="/settings/services" className="ml-3 text-sm underline">Cancel</a>}
              </form>
            </Card>
            <Card title="Import / export catalogue (JSON)">
              <form action={importServices} className="space-y-2">
                <label className="label" htmlFor="file">JSON file (array of services)</label>
                <input id="file" name="file" type="file" accept="application/json,.json" required className="block text-sm" />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="credentialsApproved" /> Credentials/case studies in this file are approved.</label>
                <PendingButton>Import</PendingButton>
              </form>
              <a className="link mt-3 inline-block text-sm" href="/api/services">Download current catalogue (JSON)</a>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}

function Row({ label, v, empty }: { label: string; v: string[]; empty?: string }) {
  return <div><dt className="font-semibold text-slate-500">{label}</dt><dd>{v.length ? v.join(", ") : <span className="text-slate-400">{empty ?? "—"}</span>}</dd></div>;
}
function F({ id, label, d, required }: { id: string; label: string; d?: string; required?: boolean }) {
  return <div><label className="label" htmlFor={id}>{label}</label><input id={id} name={id} defaultValue={d} required={required} className="input" /></div>;
}
function T({ id, label, d }: { id: string; label: string; d?: string }) {
  return <div><label className="label" htmlFor={id}>{label}</label><textarea id={id} name={id} defaultValue={d} rows={2} className="input" /></div>;
}
