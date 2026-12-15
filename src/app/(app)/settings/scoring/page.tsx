import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getIcp } from "@/lib/settings";
import { SECTORS } from "@/lib/constants";
import { Card, FlashMessages, Notice } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { saveIcp, saveWeights } from "../../../actions/scoring";

export const metadata = { title: "Scoring" };

export default async function ScoringSettings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const admin = can(user.role, "scoring:configure");
  const [weights, icp] = await Promise.all([prisma.scoringWeight.findMany(), getIcp()]);
  const order = ["icp_fit", "consulting_need", "capability", "relationship", "timing"];
  weights.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return (
    <>
      <FlashMessages searchParams={sp} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Component weights">
          <Notice tone="info">Weights are stored in the database and snapshotted with every score. Unknown components contribute nothing to the lead score and reduce confidence.</Notice>
          <form action={saveWeights} className="mt-3 space-y-2">
            {weights.map((w) => (
              <div key={w.key} className="flex items-center justify-between gap-3">
                <label htmlFor={w.key} className="text-sm">{w.label}</label>
                <div className="flex items-center gap-1"><input id={w.key} name={w.key} type="number" min={0} max={100} defaultValue={w.weight} disabled={!admin} className="input w-24 text-right" />%</div>
              </div>
            ))}
            <p className="text-xs text-slate-500">Weights must total 100.</p>
            {admin && <PendingButton>Save weights</PendingButton>}
          </form>
        </Card>
        <Card title="Ideal client profile (ICP)">
          <form action={saveIcp} className="space-y-3">
            <fieldset>
              <legend className="label">Target sectors</legend>
              <div className="grid grid-cols-2 gap-1 text-sm">{SECTORS.map((s) => <label key={s} className="flex items-center gap-2"><input type="checkbox" name="sectors" value={s} defaultChecked={icp.sectors.includes(s)} disabled={!admin} /> {s}</label>)}</div>
            </fieldset>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label" htmlFor="minEmployees">Min employees</label><input id="minEmployees" name="minEmployees" type="number" defaultValue={icp.minEmployees ?? ""} className="input" disabled={!admin} /></div>
              <div><label className="label" htmlFor="maxEmployees">Max employees</label><input id="maxEmployees" name="maxEmployees" type="number" defaultValue={icp.maxEmployees ?? ""} className="input" disabled={!admin} placeholder="No limit" /></div>
            </div>
            <div><label className="label" htmlFor="countries">Target countries</label><input id="countries" name="countries" defaultValue={icp.countries.join(", ")} className="input" disabled={!admin} /></div>
            {admin && <PendingButton>Save ICP</PendingButton>}
          </form>
        </Card>
      </div>
    </>
  );
}
