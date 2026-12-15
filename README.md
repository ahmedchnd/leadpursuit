# OpportunityIQ

OpportunityIQ is an opportunity-intelligence and business-development web app for UK consulting firms. It helps teams:

- find prospect organisations, using the live Companies House register and their own saved accounts;
- detect public signals of possible consulting demand, such as Find a Tender notices, news, company newsrooms and register changes;
- match those signals to the firm's own approved service catalogue;
- score and qualify opportunities with explainable, configurable weights;
- run pursuits through a pipeline;
- prepare compliant, human-approved outreach.

> **Honesty rules built into the product**
> - Data that is not available is labelled *Unknown*. It is never filled in or scored as positive.
> - If a provider is not configured or fails, the app says so. It never substitutes simulated records.
> - Only official procurement notices are shown as *confirmed purchasing requirements*. Announcements are *potential demand*, and everything else is an *unverified hypothesis*.
> - Credentials and case studies come only from the admin-approved service catalogue.
> - Pipeline values are only ever entered by users.
> - There is no LinkedIn scraping or automation. The Boolean assistant builds search strings that the user runs in their own LinkedIn account.
> - There is no bulk or automated sending. Every outreach draft is reviewed, approved (four-eyes) and sent manually.
> - The optional demo dataset is fictional, flagged on every record, and can be hidden or removed.

## Pages

| Page | Route |
|---|---|
| Executive Dashboard | `/` |
| Prospect Discovery | `/prospects` |
| Opportunity Radar (+ monitored sources) | `/radar`, `/radar/sources` |
| LinkedIn Boolean Search Assistant | `/boolean` |
| Company Intelligence (+ printable PDF briefing) | `/companies/[id]`, `/companies/[id]/briefing` |
| Opportunity Qualification | `/qualification` |
| Pursuit Pipeline (Kanban + table, CSV export) | `/pipeline` |
| Outreach Studio | `/outreach` |
| Reports & Analytics | `/reports` |
| Settings & Integrations | `/settings/*` (integrations, service catalogue, scoring, users, privacy, audit, demo data) |

## Stack

- Next.js 15 (App Router, server components and server actions), React 19, TypeScript and Tailwind CSS v4.
- PostgreSQL 14+ via Prisma ORM.
- A Postgres-backed job queue (`FOR UPDATE SKIP LOCKED`) with a worker process, or `/api/cron` for platform schedulers.
- The Anthropic Claude API for AI analysis. Output is validated against JSON schemas with zod, and the app falls back to labelled rule-based analysis.
- Vitest for unit tests.

## Getting started (local)

```bash
# 1. Prerequisites: Node 20+ and PostgreSQL 14+
npm install

# 2. Configure the environment
cp .env.example .env
#   DATABASE_URL       – your Postgres connection string
#   AUTH_SECRET        – openssl rand -base64 48
#   APP_ENCRYPTION_KEY – openssl rand -base64 32
#   SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD – first administrator

# 3. Create the schema and seed the admin, the example service catalogue, scoring weights and the default tender monitor
npx prisma migrate deploy
npm run db:seed

# 4. (Optional) load the clearly labelled fictional demo dataset
npm run db:demo

# 5. Run the app and the background worker
npm run dev          # http://localhost:3000
npm run worker       # in a second terminal: runs monitored sources, alerts and retention
```

In development, if `SEED_ADMIN_PASSWORD` is not set, the seed creates `admin@opportunityiq.local` with the password `ChangeMe!2026`. Change it immediately. In production the seed refuses to run without an explicit password.

## Deploying to Vercel (no local install needed)

1. Create a free Postgres database at [Neon](https://neon.tech) and copy its connection string.
2. Import this GitHub repository at [vercel.com/new](https://vercel.com/new).
3. Add the environment variables `DATABASE_URL`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` and `CRON_SECRET`, then deploy.

The `vercel-build` script applies database migrations and seeds the administrator, the example catalogue and the scoring weights on every deploy. Seeding is idempotent and never resets an existing password. `vercel.json` schedules `/api/cron` daily; Vercel sends `CRON_SECRET` automatically. Hobby plans run cron at most once a day.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `AUTH_SECRET` | yes | Signs session JWTs (min. 32 chars) |
| `APP_ENCRYPTION_KEY` | yes | Base64 32-byte key; AES-256-GCM encryption of integration credentials stored in the database |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | seed | Initial administrator |
| `COMPANIES_HOUSE_API_KEY` | optional | Companies House REST API key (free). Can also be set in Settings → Integrations |
| `ANTHROPIC_API_KEY` | optional | Enables AI classification, assessments, briefings and outreach drafts. Without it, rule-based analysis is used and labelled |
| `ANTHROPIC_MODEL` | optional | Defaults to `claude-opus-5-5` |
| `CRON_SECRET` | optional | Bearer secret for `POST /api/cron` if you use a platform scheduler instead of `npm run worker` |
| `WORKER_INTERVAL_MS` | optional | Worker polling interval (default 60000) |

Environment variables take precedence over credentials saved in the UI.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run worker` | Background job worker |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Seed the admin, example catalogue, weights and integrations (idempotent) |
| `npm run db:demo` | Load the fictional demo dataset (idempotent) |

## Data providers

Priority 1 is implemented:
- Companies House: search, advanced search, profile and officers.
- Find a Tender: OCDS notices, filtered on consulting-relevant CPV codes.
- GDELT news search, with an approved-publisher list.
- Company newsroom and RSS/Atom feeds.
- CSV import of prospects and signals.
- Service catalogue JSON import/export.
- Claude AI.

Priority 2 and 3 providers (licensed market intelligence, CRM, Microsoft 365, knowledge repositories, relationship intelligence, the LinkedIn Sales Navigator partner integration, competitive intelligence and propensity models) appear in Settings → Integrations as *not yet available*. See [docs/BACKLOG.md](docs/BACKLOG.md).

## Further documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, data model, signal pipeline, scoring and AI.
- [docs/SECURITY.md](docs/SECURITY.md): deployment, security controls, UK GDPR/PECR and SSO readiness.
- [docs/UAT.md](docs/UAT.md): the UAT scenario mapped to features, with results.
- [docs/BACKLOG.md](docs/BACKLOG.md): the Phase 2 backlog.
