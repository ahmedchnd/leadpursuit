import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PROVIDERS } from "@/lib/providers/registry";
import { getApprovedPublishers, getSetting } from "@/lib/settings";
import { Badge, Card, FlashMessages, Notice, fmtDate } from "@/components/ui";
import { PendingButton } from "@/components/client";
import { saveIntegration, testIntegration } from "../../../actions/settings";

export const metadata = { title: "Integrations" };

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const admin = can(user.role, "integration:manage");
  const [configs, publishers, aiOnIngest] = await Promise.all([prisma.integrationConfig.findMany(), getApprovedPublishers(), getSetting<boolean>("aiClassifyOnIngest", false)]);
  const encryptionReady = !!process.env.APP_ENCRYPTION_KEY;
  return (
    <>
      <FlashMessages searchParams={sp} />
      {!encryptionReady && <div className="mb-4"><Notice tone="warn">APP_ENCRYPTION_KEY is not set — credentials cannot be stored in the database. Use environment variables instead.</Notice></div>}
      {[1, 2, 3].map((priority) => (
        <section key={priority} className="mb-8">
          <h2 className="mb-3 text-lg font-semibold">Priority {priority} {priority === 1 ? "— core sources" : priority === 2 ? "— licensed & internal sources" : "— advanced"}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {PROVIDERS.filter((p) => p.priority === priority).map((p) => {
              const cfg = configs.find((c) => c.providerKey === p.key);
              const envSet = p.credential.envVar ? !!process.env[p.credential.envVar] : false;
              const status = !p.implemented ? "NOT AVAILABLE" : p.credential.required && !envSet && !cfg?.credentialEncrypted ? "NOT CONFIGURED" : cfg?.enabled === false ? "DISABLED" : cfg?.lastCheckedAt ? cfg.status : "NOT YET CHECKED";
              return (
                <Card key={p.key} title={<span className="flex items-center gap-2">{p.name}<Badge tone={status === "OK" ? "green" : status === "ERROR" || status === "RATE_LIMITED" ? "red" : "slate"}>{status.toLowerCase().replace(/_/g, " ")}</Badge></span>} actions={<span className="text-xs text-slate-500">{p.category}</span>}>
                  <p className="text-sm text-slate-700">{p.description}</p>
                  <ol className="mt-2 list-decimal pl-5 text-xs text-slate-600">{p.setup.map((s, i) => <li key={i}>{s}</li>)}</ol>
                  {p.docsUrl && <p className="mt-1 text-xs"><a className="link" href={p.docsUrl} target="_blank" rel="noopener noreferrer">Provider documentation ↗</a></p>}
                  {p.rateLimit && <p className="mt-1 text-xs text-slate-500">Rate limit: {p.rateLimit}. Requests retry with exponential back-off and honour Retry-After.</p>}
                  {p.implemented && (
                    <dl className="mt-2 grid grid-cols-2 gap-1 text-xs">
                      <dt className="text-slate-500">Last success</dt><dd>{fmtDate(cfg?.lastSuccessAt)}</dd>
                      <dt className="text-slate-500">Last checked</dt><dd>{cfg?.lastCheckedAt ? cfg.lastCheckedAt.toLocaleString("en-GB") : "—"}</dd>
                      {p.credential.required && <><dt className="text-slate-500">Credential</dt><dd>{envSet ? `Environment variable ${p.credential.envVar}` : cfg?.credentialHint ? `Stored (encrypted) ${cfg.credentialHint}` : "None"}</dd></>}
                      {cfg?.lastError && <><dt className="text-slate-500">Last error</dt><dd className="text-red-700">{cfg.lastError}</dd></>}
                    </dl>
                  )}
                  {admin && p.implemented && !["csv-upload", "service-catalogue-upload"].includes(p.key) && (
                    <form action={saveIntegration} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                      <input type="hidden" name="providerKey" value={p.key} />
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={cfg ? cfg.enabled : !p.credential.required || envSet} /> Enabled</label>
                      {p.credential.required && !envSet && (
                        <div><label className="label" htmlFor={`cred-${p.key}`}>{p.credential.label}</label><input id={`cred-${p.key}`} name="credential" type="password" autoComplete="off" className="input" placeholder={cfg?.credentialHint ? "Leave blank to keep the stored key" : "Paste key"} disabled={!encryptionReady} />
                          {cfg?.credentialHint && <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" name="clearCredential" /> Remove stored credential</label>}
                        </div>
                      )}
                      {p.key === "news-gdelt" && <div><label className="label" htmlFor="pubs">Approved publishers (domains)</label><textarea id="pubs" name="approvedPublishers" rows={3} defaultValue={publishers.join(", ")} className="input" /></div>}
                      {p.key === "anthropic" && (
                        <>
                          <div><label className="label" htmlFor="model">Model</label><input id="model" name="model" defaultValue={(cfg?.settings as { model?: string } | null)?.model ?? ""} placeholder="claude-opus-5-5" className="input" /></div>
                          <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="aiClassifyOnIngest" defaultChecked={aiOnIngest} /> Classify every newly ingested signal with AI (higher cost; rules are used otherwise)</label>
                        </>
                      )}
                      <div className="flex gap-2">
                        <PendingButton>Save</PendingButton>
                        {["companies-house", "find-a-tender", "news-gdelt", "anthropic"].includes(p.key) && <button formAction={testIntegration} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Test connection</button>}
                      </div>
                    </form>
                  )}
                </Card>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
