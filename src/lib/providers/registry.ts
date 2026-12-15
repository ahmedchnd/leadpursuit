// Provider catalogue. Pure data used by Settings → Integrations and the ingestion pipeline.
// "implemented: false" providers are listed honestly as not yet available — they never return data.

export type ProviderDef = {
  key: string;
  name: string;
  priority: 1 | 2 | 3;
  category: "Company data" | "Procurement" | "News & signals" | "Internal data" | "AI" | "CRM & collaboration" | "Market intelligence" | "Relationship intelligence";
  description: string;
  credential: { required: boolean; envVar?: string; label?: string };
  implemented: boolean;
  monitorable: boolean; // can be scheduled as a monitored source
  docsUrl?: string;
  setup: string[];
  rateLimit?: string;
};

export const PROVIDERS: ProviderDef[] = [
  {
    key: "companies-house",
    name: "Companies House API",
    priority: 1,
    category: "Company data",
    description: "Official UK register: company search by name or SIC code, company profiles, status, registered office and current officers.",
    credential: { required: true, envVar: "COMPANIES_HOUSE_API_KEY", label: "REST API key" },
    implemented: true,
    monitorable: true,
    docsUrl: "https://developer.company-information.service.gov.uk/",
    setup: [
      "Create a Companies House developer account and register an application.",
      "Create a REST API key (not a stream key) for the live environment.",
      "Paste the key below, or set COMPANIES_HOUSE_API_KEY on the server. Environment variables take precedence.",
    ],
    rateLimit: "600 requests / 5 minutes per key (client throttles to 100/min)",
  },
  {
    key: "find-a-tender",
    name: "Find a Tender (OCDS API)",
    priority: 1,
    category: "Procurement",
    description: "Official UK public procurement notices (open and planned tenders) via the Open Contracting Data Standard API. Notices are the only source treated as confirmed purchasing opportunities.",
    credential: { required: false },
    implemented: true,
    monitorable: true,
    docsUrl: "https://www.find-tender.service.gov.uk/Developer/Documentation",
    setup: ["No credential is required. Enable the provider, then add a monitored source with keywords and CPV code prefixes."],
    rateLimit: "Throttled to 30 requests / minute",
  },
  {
    key: "news-gdelt",
    name: "Public news search (GDELT DOC API)",
    priority: 1,
    category: "News & signals",
    description: "Searches global online news metadata (headline, URL, publisher, date). Results are treated as unverified unless published by the company or an approved publisher.",
    credential: { required: false },
    implemented: true,
    monitorable: true,
    docsUrl: "https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/",
    setup: ["No credential is required.", "Maintain the approved-publisher list below so reputable outlets are weighted as moderate evidence."],
    rateLimit: "Throttled to 10 requests / minute",
  },
  {
    key: "rss-feed",
    name: "Approved RSS / Atom feeds",
    priority: 1,
    category: "News & signals",
    description: "Company press-release, investor-relations and regulator feeds that your organisation has approved for monitoring.",
    credential: { required: false },
    implemented: true,
    monitorable: true,
    setup: ["Add each approved https:// feed as a monitored source. Link it to a company when it is that company's own feed."],
  },
  {
    key: "csv-upload",
    name: "User-provided company lists (CSV)",
    priority: 1,
    category: "Internal data",
    description: "Import target account lists. Records are matched against existing companies by company number, domain and name before creation.",
    credential: { required: false },
    implemented: true,
    monitorable: false,
    setup: ["Use Prospect Discovery → Import CSV. Columns: name, company_number, website, sector, country, region, locality, employee_count, relationship_status."],
  },
  {
    key: "service-catalogue-upload",
    name: "Service catalogue upload (JSON)",
    priority: 1,
    category: "Internal data",
    description: "Bulk load or update the firm's approved service catalogue.",
    credential: { required: false },
    implemented: true,
    monitorable: false,
    setup: ["Use Settings → Service catalogue → Import JSON."],
  },
  {
    key: "anthropic",
    name: "Claude API (AI analysis)",
    priority: 1,
    category: "AI",
    description: "Server-side AI for signal classification, capability assessments, briefings and outreach drafts. All outputs are schema-validated. Only PUBLIC-classified data is sent.",
    credential: { required: true, envVar: "ANTHROPIC_API_KEY", label: "API key" },
    implemented: true,
    monitorable: false,
    docsUrl: "https://platform.claude.com/docs",
    setup: [
      "Create an API key in the Claude Console, or set ANTHROPIC_API_KEY on the server.",
      "Without a key, OpportunityIQ uses deterministic rule-based analysis and labels it as such.",
      "Confirm your data-processing agreement covers the data categories you send.",
    ],
  },
  ...(
    [
      ["licensed-market-intel", "Licensed market intelligence", 2, "Market intelligence", "Firmographics, financials and intent data from a licensed provider (e.g. under an enterprise data licence)."],
      ["crm", "CRM integration (Dynamics 365 / Salesforce)", 2, "CRM & collaboration", "Account ownership, existing relationships and opportunity history for conflict checks and relationship scoring."],
      ["microsoft-365", "Microsoft Outlook & Teams", 2, "CRM & collaboration", "Meeting and email metadata for relationship mapping, via Microsoft Graph with tenant admin consent."],
      ["knowledge-repository", "Internal knowledge repositories", 2, "Internal data", "Approved credentials and case studies from SharePoint or similar, respecting document permissions."],
      ["relationship-intel", "Relationship intelligence provider", 2, "Relationship intelligence", "Permitted relationship-strength data from an approved provider."],
      ["linkedin-sales-navigator", "LinkedIn Sales Navigator (eligible integration)", 3, "Relationship intelligence", "Only via LinkedIn's approved partner programmes (e.g. CRM Sync / SNAP). OpportunityIQ never scrapes LinkedIn or automates LinkedIn activity."],
      ["competitive-intel", "Advanced competitive intelligence", 3, "Market intelligence", "Competitor wins and incumbent adviser data from licensed sources."],
      ["outcome-analysis", "Historical opportunity outcome analysis", 3, "Internal data", "Win/loss history to calibrate scoring weights."],
      ["propensity-model", "Predictive propensity modelling", 3, "AI", "Trained propensity models once sufficient outcome data exists."],
    ] as const
  ).map(([key, name, priority, category, description]) => ({
    key,
    name,
    priority,
    category,
    description,
    credential: { required: true },
    implemented: false,
    monitorable: false,
    setup: ["Not yet available in this release. Requires a commercial licence or tenant authorisation; see the Phase 2 backlog in docs/BACKLOG.md."],
  })) as ProviderDef[],
];

export function getProvider(key: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.key === key);
}
