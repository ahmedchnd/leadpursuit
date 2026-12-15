# Architecture

```
Browser ──► Next.js (App Router)
              ├─ middleware.ts          JWT session check (edge)
              ├─ app/(app)/*            server-rendered pages (RBAC checked per request)
              ├─ app/actions/*          server actions: validate → authorise → write → audit
              ├─ app/api/*              health, cron trigger, CSV export, catalogue export
              └─ lib/*                  domain logic (pure where possible, unit tested)
                    ├─ providers/*      Companies House, Find a Tender, GDELT, RSS, CSV, registry
                    ├─ signals/*        classification rules and ingestion pipeline
                    ├─ ai/*             Claude client with structured outputs and zod schemas
                    ├─ scoring*.ts      explainable weighted scoring
                    ├─ matching.ts      signal → service capability matching
                    └─ jobs.ts          Postgres job queue and scheduled work
Worker (npm run worker) ──► lib/jobs.ts: runs monitored sources, due-date alerts and retention
PostgreSQL ◄── Prisma
```

## Data model (main entities)

- **Organisation**: a prospect or client. Linked to **OrganisationIdentifier** (Companies House number, domain, etc.; unique per scheme), **CompanySource** (provenance of each fact), **ResearchDocument** (with a classification: PUBLIC / INTERNAL / CONFIDENTIAL / RESTRICTED), **ResearchNote** and **CompanyBriefing** (facts and analysis kept separate).
- **Signal**: a detected development. It carries its category, status (CONFIRMED_PURCHASING / POTENTIAL_DEMAND / UNVERIFIED_HYPOTHESIS), evidence strength, source URL and publisher, its dates, a `statedValue` (only as published), the classifier used, and the user's review. `dedupeKey` is unique.
- **ServiceOffering**: the admin-managed catalogue. `approvedCredentials` and `caseStudies` are the only material the app will cite.
- **OpportunityServiceMatch**: a signal × service pair, with a score, a 7-part assessment (JSON) and the user's decision.
- **Stakeholder**: a role (and optionally a person) with a verification source and lawful basis. **Relationship** links a stakeholder to one of the firm's users.
- **Lead**, **LeadScore** and **ScoreComponent**: scoring history with a weights snapshot and the user's review/comment. **ScoringWeight** holds the configurable weights.
- **Pursuit**, **PursuitCollaborator** and **PipelineActivity**: the pipeline. `estimatedValue` is user-entered only and records who entered it.
- **OutreachDraft**: draft → pending approval → approved/rejected → sent (recorded manually). Links to **SuppressionRecord**.
- **MonitoredSource**, **IngestionRun** and **Job**: scheduled monitoring, its run history and the queue.
- **IntegrationConfig**: provider enablement, encrypted credentials and last status.
- **AuditLog**, **DataSubjectRequest**, **AppSetting**, **SavedSearch**, **BooleanSearch** and **Alert**.

Every model that can hold fictional data has an `isDemo` flag.

## Signal pipeline (`lib/signals/ingest.ts`)

1. A provider adapter fetches and normalises data into `NormalizedSignal`. Adapters use rate limiting, retries with backoff and typed `ProviderError`s.
2. **Identity resolution** (`lib/normalize.ts → matchIdentity`) matches on Companies House number, then domain, then normalised name, then fuzzy name (≥ 0.8). The same name with a different company number is treated as two different legal entities.
3. **De-duplication**: the key is provider + external id, or the canonical URL (tracking parameters stripped), or a hash of the title and organisation.
4. **Rule classification** (`classifyText`) and **status derivation** (`deriveStatus`):
   - Official procurement notice → CONFIRMED_PURCHASING.
   - Company's own announcement in a relevant category → POTENTIAL_DEMAND.
   - Anything else → UNVERIFIED_HYPOTHESIS.
   - Evidence strength follows source reliability (official / reputable / aggregated / user).
5. **Optional AI classification**, when enabled and configured. The AI can refine the category and relevance. Its status is capped by `capStatus`, so it can downgrade but never upgrade.
6. **Capability matching** against the active catalogue (keywords, category affinity, challenges, industry). This creates up to three matches, each with a rule-based 7-part assessment.
7. The run is logged in **IngestionRun** (found / new / duplicates / errors). If the provider is disabled, the source is marked SKIPPED and the reason is shown.

## Scoring (`lib/scoring.ts`)

There are five components, with default weights of 25/25/20/15/15. Administrators can change them, and they must total 100:
- ICP fit
- evidence of consulting need
- capability alignment
- relationship accessibility
- timing and urgency

Each component returns a score, a `known` flag and a plain-English explanation. The result has three separate numbers:
- **total**: unknown components contribute 0, so missing data is never rewarded.
- **attractiveness**: a weighted average over the known components only.
- **confidence**: the known weight share × the best evidence quality factor.

Every score stores a weights snapshot. Users can confirm or dismiss a recommendation and add a comment. Dismissed signals are excluded from scoring.

## AI (`lib/ai/client.ts`)

- Uses the Anthropic SDK with structured outputs (`output_config.format: json_schema`) generated from the zod schemas in `lib/ai/schemas.ts`. Every response is validated with zod before it is stored.
- Refusals are detected, and the server-side refusal fallback is enabled.
- Failures (not configured, invalid output, refused, API error) return a typed result. Callers then fall back to deterministic rule-based output, labelled "Rule-based analysis".
- The system prompt forbids inventing facts, credentials, case studies, values or people, and requires missing facts to be stated as unknown.
- Only PUBLIC documents are sent to the AI. INTERNAL documents are sent only if an admin enables it. CONFIDENTIAL and RESTRICTED documents are never sent.

## Background jobs (`lib/jobs.ts`)

- `scheduleDueWork()` enqueues `monitor.run` for sources whose `nextRunAt` is due, plus daily `alerts.due` and `retention.apply`.
- `processJobs()` claims jobs with `SELECT … FOR UPDATE SKIP LOCKED`, which makes multiple workers safe. It retries with exponential backoff, marks a job DEAD after `maxAttempts`, and recovers stale RUNNING jobs.
- Run it either with `npm run worker` or by calling `POST /api/cron` with `Authorization: Bearer $CRON_SECRET` from a platform scheduler.
