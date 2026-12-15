import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { toCsv } from "@/lib/providers/csv";
import { audit } from "@/lib/audit";
import { demoFilter } from "@/lib/settings";
import { STAGE_LABELS, SIGNAL_STATUS_LABELS, SIGNAL_CATEGORY_LABELS } from "@/lib/constants";

export async function GET(req: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!can(user.role, "export:data")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { type } = await params;
  const sp = req.nextUrl.searchParams;
  const demo = await demoFilter();
  let csv: string;
  if (type === "pursuits") {
    const where: Prisma.PursuitWhereInput = { ...demo };
    if (sp.get("owner") === "me") where.OR = [{ ownerId: user.id }, { collaborators: { some: { userId: user.id } } }];
    else if (sp.get("owner")) where.ownerId = sp.get("owner")!;
    if (sp.get("practice")) where.practice = sp.get("practice")!;
    if (sp.get("priority")) where.priority = sp.get("priority") as Prisma.PursuitWhereInput["priority"];
    if (sp.get("stage")) where.stage = sp.get("stage") as Prisma.PursuitWhereInput["stage"];
    const rows = await prisma.pursuit.findMany({ where, include: { organisation: true, owner: true, collaborators: { include: { user: true } } }, orderBy: { createdAt: "asc" } });
    csv = toCsv(
      ["id", "title", "company", "practice", "sector", "stage", "priority", "qualification_score", "owner", "collaborators", "next_action", "due_date", "estimated_value_gbp_user_entered", "evidence", "created_at", "updated_at", "demo"],
      rows.map((p) => [p.id, p.title, p.organisation.name, p.practice, p.sector, STAGE_LABELS[p.stage], p.priority, p.qualificationScore, p.owner?.name, p.collaborators.map((c) => c.user.name).join("; "), p.nextAction, p.dueDate?.toISOString().slice(0, 10), p.estimatedValue?.toString(), p.evidence, p.createdAt, p.updatedAt, p.isDemo ? "yes" : "no"]),
    );
  } else if (type === "companies") {
    const rows = await prisma.organisation.findMany({ where: { saved: true, ...demo }, include: { identifiers: true, owner: true, leads: { where: { signalId: null }, include: { scores: { orderBy: { createdAt: "desc" }, take: 1 } } } }, orderBy: { name: "asc" } });
    csv = toCsv(
      ["id", "name", "companies_house_number", "sector", "sub_sector", "region", "country", "employees", "employees_source", "company_status", "relationship_status", "research_status", "owner", "lead_score", "confidence", "demo"],
      rows.map((o) => [o.id, o.name, o.identifiers.find((i) => i.scheme === "COMPANIES_HOUSE")?.value, o.sector, o.subSector, o.region, o.country, o.employeeCount, o.employeeCountSource, o.companyStatus, o.relationshipStatus, o.researchStatus, o.owner?.name, o.leads[0]?.scores[0]?.total, o.leads[0]?.scores[0]?.confidence, o.isDemo ? "yes" : "no"]),
    );
  } else if (type === "signals") {
    const rows = await prisma.signal.findMany({ where: { ...demo, review: { not: "DISMISSED" } }, include: { organisation: true }, orderBy: { detectedAt: "desc" }, take: 5000 });
    csv = toCsv(
      ["id", "company", "title", "category", "status", "evidence_strength", "source_url", "publisher", "published", "event_date", "detected", "deadline", "stated_value", "relevance_score", "personas", "next_action", "demo"],
      rows.map((s) => [s.id, s.organisation?.name ?? s.companyNameRaw, s.title, SIGNAL_CATEGORY_LABELS[s.category], SIGNAL_STATUS_LABELS[s.status], s.evidenceStrength, s.sourceUrl, s.sourcePublisher, s.publishedAt, s.eventDate, s.detectedAt, s.deadline, s.statedValue, s.relevanceScore, s.suggestedPersonas.join("; "), s.suggestedNextAction, s.isDemo ? "yes" : "no"]),
    );
  } else {
    return NextResponse.json({ error: "Unknown export" }, { status: 404 });
  }
  await audit(user.id, "export.csv", type, null, { filters: Object.fromEntries(sp.entries()) });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="opportunityiq-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
