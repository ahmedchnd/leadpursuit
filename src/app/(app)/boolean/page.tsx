import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateBooleanQueries, type BooleanInputs } from "@/lib/boolean";
import { BUYER_PERSONAS, SECTORS, UK_REGIONS } from "@/lib/constants";
import { Badge, Card, FlashMessages, Notice, PageHeader, fmtDate } from "@/components/ui";
import { CopyButton, PendingButton } from "@/components/client";
import { saveBooleanSearch } from "../../actions/boolean";

export const metadata = { title: "LinkedIn Boolean Search" };

const split = (v?: string) => (v ?? "").split(/[,\n;]/).map((s) => s.trim()).filter(Boolean);

export default async function BooleanPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const services = await prisma.serviceOffering.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const history = await prisma.booleanSearch.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 });
  const submitted = !!sp.service;
  const inputs: BooleanInputs = {
    industry: sp.industry ?? "",
    location: sp.location ?? "",
    functions: split(sp.functions),
    seniority: split(sp.seniority),
    preferredTitles: split(sp.preferredTitles),
    alternativeTitles: split(sp.alternativeTitles),
    keywords: split(sp.keywords),
    excludedRoles: split(sp.excludedRoles),
    service: sp.service ?? "",
  };
  const results = submitted ? generateBooleanQueries(inputs) : [];
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && !["notice", "error"].includes(k)) as [string, string][]).toString();

  return (
    <>
      <PageHeader
        title="LinkedIn Boolean Search Assistant"
        description="Generate valid Boolean search strings for consulting business development. OpportunityIQ does not run, scrape or automate LinkedIn searches — you run them in your own LinkedIn account."
      />
      <FlashMessages searchParams={sp as Record<string, string>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <form method="get" className="card space-y-3 p-4 lg:col-span-1" aria-label="Boolean search inputs">
          <div><label className="label" htmlFor="service">Target consulting service *</label>
            <select id="service" name="service" required defaultValue={inputs.service} className="input">
              <option value="">Choose…</option>
              {services.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="industry">Target industry</label><select id="industry" name="industry" defaultValue={inputs.industry} className="input"><option value="">Any</option>{SECTORS.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label className="label" htmlFor="location">Location</label><input id="location" name="location" list="regions" defaultValue={inputs.location} className="input" /><datalist id="regions">{UK_REGIONS.map((r) => <option key={r} value={r} />)}</datalist></div>
          <div><label className="label" htmlFor="functions">Job functions</label><input id="functions" name="functions" defaultValue={sp.functions} className="input" placeholder="e.g. technology, IT, digital" /></div>
          <div><label className="label" htmlFor="seniority">Seniority</label><input id="seniority" name="seniority" defaultValue={sp.seniority} className="input" placeholder="e.g. Director, Head of, Chief" /></div>
          <div><label className="label" htmlFor="preferredTitles">Preferred job titles</label><input id="preferredTitles" name="preferredTitles" list="personas" defaultValue={sp.preferredTitles} className="input" placeholder="e.g. CIO, CTO, Transformation Director" /><datalist id="personas">{BUYER_PERSONAS.map((p) => <option key={p} value={p} />)}</datalist></div>
          <div><label className="label" htmlFor="alternativeTitles">Alternative titles</label><input id="alternativeTitles" name="alternativeTitles" defaultValue={sp.alternativeTitles} className="input" placeholder="e.g. Head of IT, IT Director" /></div>
          <div><label className="label" htmlFor="keywords">Keywords</label><input id="keywords" name="keywords" defaultValue={sp.keywords} className="input" placeholder="e.g. core banking, cloud" /></div>
          <div><label className="label" htmlFor="excludedRoles">Excluded roles</label><input id="excludedRoles" name="excludedRoles" defaultValue={sp.excludedRoles} className="input" placeholder="e.g. consultant, contractor" /></div>
          <p className="text-xs text-slate-500">Separate multiple values with commas. Recruiters, interns, students, assistants and sales roles are excluded by default.</p>
          <PendingButton pendingLabel="Generating…">Generate searches</PendingButton>
        </form>

        <div className="space-y-4 lg:col-span-2">
          {!submitted && <Notice tone="info">Choose a service and audience to generate five targeted Boolean searches: broad market discovery, executive decision-makers, budget holders, transformation sponsors and technical influencers.</Notice>}
          {results.map((r) => (
            <Card key={r.key} title={r.label} actions={<div className="flex items-center gap-2">{r.valid ? <Badge tone="green">Valid syntax</Badge> : <Badge tone="red">Check syntax</Badge>}</div>}>
              <pre className="whitespace-pre-wrap break-words rounded-md bg-slate-900 p-3 font-mono text-xs text-slate-100">{r.query}</pre>
              {r.issues.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-red-700">{r.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
              <p className="mt-2 text-sm text-slate-700"><strong>Intent:</strong> {r.intent}</p>
              <p className="mt-1 text-xs text-slate-500">{r.locationNote}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CopyButton text={r.query} label="Copy to clipboard" />
                <a href={r.linkedinUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-md bg-[#0a66c2] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
                  Continue searching on LinkedIn ↗
                </a>
                <span className="text-xs text-slate-500">Opens LinkedIn in a new tab; results appear in your own account only.</span>
              </div>
            </Card>
          ))}
          {submitted && (
            <Card title="Save this search set">
              <form action={saveBooleanSearch} className="flex gap-2">
                <input type="hidden" name="inputs" value={JSON.stringify(inputs)} />
                <input type="hidden" name="qs" value={qs} />
                <label htmlFor="bname" className="sr-only">Name</label>
                <input id="bname" name="name" className="input" placeholder={`${inputs.service} – ${inputs.industry || "all sectors"}`} />
                <PendingButton>Save</PendingButton>
              </form>
              <p className="mt-2 text-xs text-slate-500">LinkedIn Sales Navigator can be connected only through an eligible licensed integration (Settings → Integrations, Priority 3). No LinkedIn results are stored in OpportunityIQ.</p>
            </Card>
          )}
          {history.length > 0 && (
            <Card title="Your saved search sets">
              <ul className="space-y-1 text-sm">
                {history.map((h) => {
                  const i = h.inputs as unknown as BooleanInputs;
                  const p = new URLSearchParams({ service: i.service, industry: i.industry, location: i.location, functions: i.functions.join(", "), seniority: i.seniority.join(", "), preferredTitles: i.preferredTitles.join(", "), alternativeTitles: i.alternativeTitles.join(", "), keywords: i.keywords.join(", "), excludedRoles: i.excludedRoles.join(", ") });
                  return <li key={h.id}><Link className="link" href={`/boolean?${p.toString()}`}>{h.name}</Link> <span className="text-xs text-slate-500">· {fmtDate(h.createdAt)}</span></li>;
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
