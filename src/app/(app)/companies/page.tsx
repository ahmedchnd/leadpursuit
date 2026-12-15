import Link from "next/link";
import { rankedCompanies } from "@/lib/queries";
import { Badge, Card, DemoBadge, EmptyState, PageHeader, ScoreBar, SignalStatusBadge, fmtDate, LinkButton } from "@/components/ui";
import { RELATIONSHIP_LABELS, humanize } from "@/lib/constants";

export const metadata = { title: "Company Intelligence" };

export default async function CompaniesPage() {
  const rows = await rankedCompanies(500);
  return (
    <>
      <PageHeader title="Company Intelligence" description="Saved company profiles with verified facts, signals, stakeholders, scoring and briefings." actions={<LinkButton href="/prospects" variant="primary">Find more companies</LinkButton>} />
      <Card>
        {rows.length === 0 ? <EmptyState title="No saved companies">Save companies from Prospect Discovery to build intelligence profiles.</EmptyState> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Company</th><th>Sector</th><th>Status</th><th>Score</th><th>Top signal</th><th>Research</th><th>Owner</th><th>Updated</th></tr></thead>
              <tbody>
                {rows.map(({ org, score }) => (
                  <tr key={org.id}>
                    <td><Link className="link font-medium" href={`/companies/${org.id}`}>{org.name}</Link><div className="mt-1 flex gap-1"><DemoBadge show={org.isDemo} />{org.restricted && <Badge tone="red">Restricted</Badge>}</div></td>
                    <td>{org.sector ?? "—"}</td>
                    <td className="text-xs">{RELATIONSHIP_LABELS[org.relationshipStatus]}</td>
                    <td><ScoreBar value={score?.total ?? null} /></td>
                    <td className="max-w-xs text-xs">{org.signals[0] ? <>{org.signals[0].title}<div className="mt-1"><SignalStatusBadge status={org.signals[0].status} /></div></> : "—"}</td>
                    <td className="text-xs">{humanize(org.researchStatus)}</td>
                    <td className="text-xs">{org.owner?.name ?? "Unassigned"}</td>
                    <td className="text-xs">{fmtDate(org.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
