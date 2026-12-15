// Base seed: initial administrator, example (editable) service catalogue, scoring weights and settings.
// Contains NO company, people or market data.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_WEIGHTS } from "../src/lib/scoring";

const prisma = new PrismaClient();

export const EXAMPLE_SERVICES = [
  {
    name: "Technology Transformation",
    practice: "Technology Consulting",
    description: "helps organisations plan and deliver large-scale technology change, from strategy and architecture to programme assurance.",
    targetChallenges: ["Legacy technology modernisation", "Cloud migration", "Technology operating model redesign", "Programme delivery risk"],
    industries: ["Financial Services", "Retail", "Telecommunications", "Energy", "Utilities", "Public Sector", "Transport"],
    buyerPersonas: ["CIO", "CTO", "Chief Digital Officer", "Transformation Director", "Head of IT"],
    deliveryCapabilities: ["Technology strategy and roadmap", "Enterprise architecture", "Cloud migration planning", "Programme and portfolio assurance", "Vendor selection"],
    triggerKeywords: ["digital transformation", "modernisation", "modernization", "legacy", "cloud", "core banking", "platform", "mainframe", "technology programme", "IT transformation"],
  },
  {
    name: "Data & AI",
    practice: "Technology Consulting",
    description: "helps organisations build data foundations and adopt AI responsibly, with governance that stands up to scrutiny.",
    targetChallenges: ["AI adoption and governance", "Data platform modernisation", "Data quality and regulatory reporting"],
    industries: ["Financial Services", "Retail", "Healthcare", "Life Sciences", "Telecommunications", "Public Sector"],
    buyerPersonas: ["Chief Data Officer", "CIO", "CTO", "Head of Data", "Chief Risk Officer"],
    deliveryCapabilities: ["AI strategy and use-case prioritisation", "AI governance and risk frameworks", "Data platform architecture", "Data governance"],
    triggerKeywords: ["artificial intelligence", "AI", "generative AI", "machine learning", "data platform", "analytics", "data strategy", "automation"],
  },
  {
    name: "Cybersecurity",
    practice: "Risk & Resilience",
    description: "helps organisations assess, strengthen and assure cyber security and operational resilience.",
    targetChallenges: ["Cyber and operational resilience", "Regulatory resilience requirements", "Post-incident recovery"],
    industries: ["Financial Services", "Energy", "Utilities", "Healthcare", "Public Sector", "Telecommunications", "Transport"],
    buyerPersonas: ["CISO", "CIO", "Chief Risk Officer", "Head of Operational Resilience"],
    deliveryCapabilities: ["Cyber maturity assessment", "Operational resilience programme support", "Incident readiness exercises", "Security target operating model"],
    triggerKeywords: ["cyber", "cybersecurity", "security", "ransomware", "breach", "operational resilience", "DORA", "NIS2", "incident"],
  },
  {
    name: "Business Transformation",
    practice: "Strategy & Transformation",
    description: "helps leadership teams redesign operating models and deliver complex, organisation-wide change.",
    targetChallenges: ["Operating model redesign", "Cost reduction", "Growth and expansion", "Post-appointment strategy reviews"],
    industries: ["Financial Services", "Retail", "Consumer Goods", "Manufacturing", "Public Sector", "Professional Services"],
    buyerPersonas: ["CEO", "COO", "Chief Transformation Officer", "Strategy Director"],
    deliveryCapabilities: ["Operating model design", "Transformation office set-up", "Organisation design", "Change management"],
    triggerKeywords: ["transformation", "operating model", "restructuring", "reorganisation", "strategy review", "turnaround", "change programme"],
  },
  {
    name: "Operational Improvement",
    practice: "Operations",
    description: "helps organisations improve efficiency, service and resilience across operations and supply chains.",
    targetChallenges: ["Cost reduction", "Supply chain resilience", "Process efficiency"],
    industries: ["Manufacturing", "Retail", "Consumer Goods", "Transport", "Utilities", "Healthcare"],
    buyerPersonas: ["COO", "Operations Director", "Supply Chain Director", "Head of Continuous Improvement"],
    deliveryCapabilities: ["Process diagnostics", "Lean and continuous improvement", "Supply chain redesign", "Performance management"],
    triggerKeywords: ["efficiency", "cost reduction", "cost savings", "supply chain", "operations", "productivity", "outsourcing"],
  },
  {
    name: "Deals",
    practice: "Deals",
    description: "supports acquisitions, mergers, separations and integrations from due diligence through to Day 1 and beyond.",
    targetChallenges: ["Post-merger integration", "Business separation", "Due diligence"],
    industries: ["Financial Services", "Technology", "Retail", "Consumer Goods", "Manufacturing", "Energy", "Professional Services"],
    buyerPersonas: ["CFO", "Corporate Development Director", "CEO", "Integration Director"],
    deliveryCapabilities: ["Integration management office", "Separation planning and TSAs", "Operational due diligence", "Synergy assessment"],
    triggerKeywords: ["acquisition", "acquire", "merger", "integration", "divestment", "demerger", "carve-out", "spin-off", "takeover", "sale of"],
  },
  {
    name: "Finance Transformation",
    practice: "Strategy & Transformation",
    description: "helps finance functions modernise processes, systems and reporting to support the business.",
    targetChallenges: ["Finance function transformation", "ERP replacement", "Regulatory and statutory reporting"],
    industries: ["Financial Services", "Retail", "Manufacturing", "Energy", "Utilities", "Public Sector"],
    buyerPersonas: ["CFO", "Finance Director", "Financial Controller", "Finance Transformation Director"],
    deliveryCapabilities: ["Finance operating model", "ERP selection and implementation assurance", "Close and reporting optimisation", "Finance data and analytics"],
    triggerKeywords: ["ERP", "SAP", "S/4HANA", "Oracle", "finance transformation", "finance system", "reporting", "IFRS"],
  },
];

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL || "admin@opportunityiq.local").toLowerCase();
  let password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production") throw new Error("Set SEED_ADMIN_PASSWORD to seed an administrator in production.");
    password = "ChangeMe!2026";
    console.log(`[seed] SEED_ADMIN_PASSWORD not set — using development password "${password}". Change it after first login.`);
  }
  const team = await prisma.team.upsert({ where: { name: "Business Development" }, create: { name: "Business Development" }, update: {} });
  await prisma.user.upsert({
    where: { email },
    create: { email, name: "Administrator", role: "ADMIN", passwordHash: await bcrypt.hash(password, 12), teamId: team.id },
    update: {},
  });

  for (const s of EXAMPLE_SERVICES) {
    await prisma.serviceOffering.upsert({
      where: { name: s.name },
      create: { ...s, approvedCredentials: [], caseStudies: [], isExample: true },
      update: {},
    });
  }

  for (const w of DEFAULT_WEIGHTS) {
    await prisma.scoringWeight.upsert({ where: { key: w.key }, create: w, update: {} });
  }

  for (const key of ["find-a-tender", "news-gdelt", "rss-feed", "csv-upload", "service-catalogue-upload"]) {
    await prisma.integrationConfig.upsert({ where: { providerKey: key }, create: { providerKey: key, enabled: true, status: "OK" }, update: {} });
  }

  // A default procurement monitor for consulting-related notices (official, keyless source).
  const existing = await prisma.monitoredSource.findFirst({ where: { providerKey: "find-a-tender", label: "Consulting & technology tenders (UK)" } });
  if (!existing) {
    await prisma.monitoredSource.create({
      data: {
        providerKey: "find-a-tender",
        label: "Consulting & technology tenders (UK)",
        query: JSON.stringify({ keywords: [], cpvPrefixes: ["794", "7222", "7224", "7226"], lookbackDays: 7 }),
        intervalMinutes: 720,
      },
    });
  }
  console.log(`[seed] done. Administrator: ${email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
