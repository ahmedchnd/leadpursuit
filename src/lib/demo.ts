import "server-only";
// FICTIONAL DEMONSTRATION DATASET.
// Every company, person, event and URL below is invented for demonstration purposes.
// All records are flagged isDemo = true, labelled "DEMO" in the UI, and can be removed in Settings.
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { normalizeCompanyName } from "./normalize";
import { storeSignals } from "./signals/ingest";
import { scoreOrganisation } from "./scoring-service";
import type { NormalizedSignal } from "./providers/types";

const DEMO_SOURCE = "OpportunityIQ demo dataset (fictional)";
const url = (slug: string) => `https://example.com/opportunityiq-demo/${slug}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
const daysAhead = (n: number) => new Date(Date.now() + n * 86400000);

const DEMO_USERS = [
  { email: "demo.partner@example.com", name: "Alex Demo (Partner, fictional)", role: "PARTNER" as const },
  { email: "demo.bdm@example.com", name: "Sam Demo (BD Manager, fictional)", role: "BD_MANAGER" as const },
  { email: "demo.analyst@example.com", name: "Jordan Demo (Analyst, fictional)", role: "ANALYST" as const },
];

const DEMO_COMPANIES = [
  { name: "Harbourlight Mutual Bank (DEMO)", sector: "Financial Services", subSector: "Retail banking", locality: "Leeds", region: "Yorkshire and the Humber", employeeCount: 3200, website: "https://harbourlight.example.com", relationshipStatus: "NEW_PROSPECT" as const },
  { name: "Northgate Assurance Group (DEMO)", sector: "Financial Services", subSector: "Insurance", locality: "London", region: "London", employeeCount: 5400, website: "https://northgate-assurance.example.com", relationshipStatus: "EXISTING_CLIENT" as const },
  { name: "Brackenford Building Society (DEMO)", sector: "Financial Services", subSector: "Building society", locality: "Bristol", region: "South West", employeeCount: 900, website: "https://brackenford.example.com", relationshipStatus: "NEW_PROSPECT" as const },
  { name: "Tidewater Payments (DEMO)", sector: "Financial Services", subSector: "Payments", locality: "Edinburgh", region: "Scotland", employeeCount: 450, website: "https://tidewater-payments.example.com", relationshipStatus: "NEW_PROSPECT" as const },
  { name: "Meridian Grid Services (DEMO)", sector: "Utilities", subSector: "Energy networks", locality: "Birmingham", region: "West Midlands", employeeCount: 2100, website: "https://meridian-grid.example.com", relationshipStatus: "FORMER_CLIENT" as const },
  { name: "County of Westmarch Council (DEMO)", sector: "Public Sector", subSector: "Local government", locality: "Westmarch", region: "East of England", employeeCount: null, website: "https://westmarch.example.com", relationshipStatus: "NEW_PROSPECT" as const },
];

type DemoSignal = Omit<NormalizedSignal, "providerKey" | "sourcePublisher" | "sourceReliability"> & { company: string; reliability?: NormalizedSignal["sourceReliability"] };

const DEMO_SIGNALS: DemoSignal[] = [
  { company: "Harbourlight Mutual Bank (DEMO)", title: "Harbourlight Mutual Bank announces five-year core banking modernisation programme", description: "Fictional demo: the bank states it will replace its legacy core banking platform and migrate customer systems to the cloud.", sourceUrl: url("harbourlight-core-banking"), publishedAt: daysAgo(12), isCompanyAnnouncement: true, reliability: "reputable" },
  { company: "Harbourlight Mutual Bank (DEMO)", title: "Harbourlight Mutual Bank appoints new Chief Information Officer", description: "Fictional demo: a new CIO joins from another lender.", sourceUrl: url("harbourlight-cio"), publishedAt: daysAgo(40), isCompanyAnnouncement: true, reliability: "reputable" },
  { company: "Northgate Assurance Group (DEMO)", title: "Northgate Assurance agrees acquisition of specialist broker", description: "Fictional demo: the group expects completion next quarter, followed by integration of systems and teams.", sourceUrl: url("northgate-acquisition"), publishedAt: daysAgo(20), isCompanyAnnouncement: true, reliability: "reputable" },
  { company: "Brackenford Building Society (DEMO)", title: "Brackenford Building Society reports operational resilience review following IT outage", description: "Fictional demo: aggregated news coverage of a service outage; the society has not announced a programme.", sourceUrl: url("brackenford-outage"), publishedAt: daysAgo(8), reliability: "aggregated" },
  { company: "Tidewater Payments (DEMO)", title: "Tidewater Payments expands generative AI pilot across customer operations", description: "Fictional demo: the firm describes scaling an AI assistant pilot.", sourceUrl: url("tidewater-ai"), publishedAt: daysAgo(30), isCompanyAnnouncement: true, reliability: "reputable" },
  { company: "Meridian Grid Services (DEMO)", title: "Meridian Grid Services launches ERP replacement and finance transformation", description: "Fictional demo: SAP S/4HANA selected as the target finance system.", sourceUrl: url("meridian-erp"), publishedAt: daysAgo(55), isCompanyAnnouncement: true, reliability: "reputable" },
  { company: "County of Westmarch Council (DEMO)", title: "Open tender: Digital transformation advisory services framework", description: "Fictional demo procurement notice for strategic advisory support for the council's digital programme.", sourceUrl: url("westmarch-tender"), publishedAt: daysAgo(5), deadline: daysAhead(24), statedValue: "£450,000 (as stated in fictional notice)", categoryHint: "PUBLIC_PROCUREMENT", isOfficialProcurementNotice: true, reliability: "official" },
];

export async function loadDemoData(): Promise<{ companies: number; signals: number; pursuits: number }> {
  const team = await prisma.team.upsert({ where: { name: "Demo Team (fictional)" }, create: { name: "Demo Team (fictional)" }, update: {} });
  const users = [];
  for (const u of DEMO_USERS) {
    users.push(
      await prisma.user.upsert({
        where: { email: u.email },
        create: { ...u, teamId: team.id, passwordHash: await bcrypt.hash(crypto.randomUUID(), 10) }, // random unknown password: cannot sign in
        update: {},
      }),
    );
  }
  const orgIds: Record<string, string> = {};
  for (const [i, c] of DEMO_COMPANIES.entries()) {
    const existing = await prisma.organisation.findFirst({ where: { name: c.name, isDemo: true } });
    const org =
      existing ??
      (await prisma.organisation.create({
        data: {
          ...c,
          normalizedName: normalizeCompanyName(c.name),
          domain: new URL(c.website).hostname,
          country: "United Kingdom",
          companyStatus: "active",
          employeeCountSource: c.employeeCount ? DEMO_SOURCE : null,
          description: "Fictional company created for the OpportunityIQ demonstration dataset.",
          saved: true,
          researchStatus: i < 2 ? "IN_PROGRESS" : "NOT_STARTED",
          ownerId: users[i % users.length].id,
          isDemo: true,
        },
      }));
    orgIds[c.name] = org.id;
    if (!existing) {
      await prisma.stakeholder.createMany({
        data: [
          { organisationId: org.id, roleTitle: c.sector === "Public Sector" ? "Chief Digital Officer" : "Chief Information Officer", persona: "CIO", name: "Demo Person (fictional)", verified: false, notes: "Fictional placeholder contact", isDemo: true },
          { organisationId: org.id, roleTitle: "Chief Financial Officer", persona: "CFO", verified: false, isDemo: true },
        ],
      });
    }
  }
  await prisma.relationship.createMany({
    data: [
      { organisationId: orgIds["Northgate Assurance Group (DEMO)"], userId: users[0].id, type: "CLIENT_ACCOUNT", strength: "STRONG", source: "USER_ENTERED", notes: "Fictional demo relationship" },
      { organisationId: orgIds["Meridian Grid Services (DEMO)"], userId: users[1].id, type: "PERSONAL", strength: "MODERATE", source: "USER_ENTERED", notes: "Fictional demo relationship" },
    ],
    skipDuplicates: true,
  });

  let signals = 0;
  for (const s of DEMO_SIGNALS) {
    const { company, reliability, ...rest } = s;
    const r = await storeSignals(
      [{ ...rest, providerKey: "demo", externalId: `demo:${rest.sourceUrl}`, sourcePublisher: DEMO_SOURCE, sourceReliability: reliability ?? "aggregated" }],
      { organisationId: orgIds[company], isDemo: true },
    );
    signals += r.created;
  }
  for (const id of Object.values(orgIds)) await scoreOrganisation(id, null);

  let pursuits = 0;
  const hl = orgIds["Harbourlight Mutual Bank (DEMO)"];
  if (!(await prisma.pursuit.findFirst({ where: { organisationId: hl, isDemo: true } }))) {
    const p = await prisma.pursuit.create({
      data: {
        organisationId: hl,
        title: "Core banking modernisation advisory (DEMO)",
        practice: "Technology Consulting",
        sector: "Financial Services",
        description: "Fictional demo pursuit based on the fictional core banking announcement.",
        evidence: "Company announcement (fictional demo source).",
        stage: "RESEARCHING",
        priority: "HIGH",
        ownerId: users[1].id,
        nextAction: "Confirm programme sponsor and timeline",
        dueDate: daysAhead(5),
        isDemo: true,
        collaborators: { create: [{ userId: users[2].id }] },
        activities: { create: [{ type: "CREATED", message: "Demo pursuit created", userId: users[1].id }] },
      },
    });
    pursuits++;
    void p;
  }
  const wm = orgIds["County of Westmarch Council (DEMO)"];
  if (!(await prisma.pursuit.findFirst({ where: { organisationId: wm, isDemo: true } }))) {
    await prisma.pursuit.create({
      data: {
        organisationId: wm,
        title: "Digital advisory framework bid (DEMO)",
        practice: "Technology Consulting",
        sector: "Public Sector",
        stage: "QUALIFIED",
        priority: "MEDIUM",
        ownerId: users[0].id,
        nextAction: "Bid/no-bid decision",
        dueDate: daysAhead(10),
        isDemo: true,
        activities: { create: [{ type: "CREATED", message: "Demo pursuit created", userId: users[0].id }] },
      },
    });
    pursuits++;
  }
  return { companies: Object.keys(orgIds).length, signals, pursuits };
}

export async function removeDemoData() {
  const pursuits = await prisma.pursuit.deleteMany({ where: { isDemo: true } });
  const signals = await prisma.signal.deleteMany({ where: { isDemo: true } });
  const orgs = await prisma.organisation.deleteMany({ where: { isDemo: true } });
  const users = await prisma.user.deleteMany({ where: { email: { in: DEMO_USERS.map((u) => u.email) } } });
  await prisma.team.deleteMany({ where: { name: "Demo Team (fictional)" } });
  return { pursuits: pursuits.count, signals: signals.count, organisations: orgs.count, users: users.count };
}
