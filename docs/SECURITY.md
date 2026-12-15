# Deployment, security and data protection

## Deployment

OpportunityIQ is a standard Node.js web app with a PostgreSQL database and an optional worker process.

1. **Database**: use PostgreSQL 14+ (Azure Database for PostgreSQL, AWS RDS, Cloud SQL, etc.) with TLS. Run `npm run db:migrate` on each release.
2. **Web**: `npm run build && npm start`. It runs on any Node 20+ host: containers, Azure App Service, AWS ECS/App Runner, or Vercel. Put it behind HTTPS; session cookies are `Secure` in production.
3. **Worker**: run `npm run worker` as a separate long-running process (one or more instances; the queue is safe for concurrent workers). On a serverless host, call `POST /api/cron` every few minutes instead, with `Authorization: Bearer $CRON_SECRET`.
4. **Secrets**: keep `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `CRON_SECRET` and provider keys in the platform's secret store (Key Vault, Secrets Manager). Rotating `AUTH_SECRET` signs everyone out. Rotating `APP_ENCRYPTION_KEY` requires re-entering any credentials saved in the UI.
5. **Seed**: run `npm run db:seed` once with `SEED_ADMIN_EMAIL` and a strong `SEED_ADMIN_PASSWORD`.
6. **Monitoring**: `GET /api/health` returns the database status. Provider failures are recorded in Settings → Integrations (last status and error) and in the ingestion log.

## Security controls

| Area | Control |
|---|---|
| Authentication | bcrypt (cost 12) password hashes with a minimum of 12 characters. Login lockout after 5 failures for 15 minutes (in-memory; use a shared store such as Redis when running several web instances). Sessions are HS256 JWTs in an `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie with a 10-hour lifetime. |
| Session revocation | Each user has a `sessionVersion`. Changing a role, deactivating a user or resetting a password increments it and invalidates existing sessions. |
| Authorisation | Role-based access control (`lib/permissions.ts`) with five roles: Administrator, Partner/Director, BD/Account Manager, Research Analyst and Viewer. Every server action and API route checks permissions on the server; the UI hiding controls is not the control. |
| Four-eyes | Outreach must be approved by a user with approval rights other than its author (administrators excepted). |
| Audit | All significant writes (companies, signals, reviews, pursuits, outreach, settings, users, exports, privacy actions) are logged in `AuditLog`. Administrators can view it in Settings → Audit log. |
| Credentials at rest | Provider credentials entered in the UI are encrypted with AES-256-GCM using `APP_ENCRYPTION_KEY`. Only the last 4 characters are ever shown. |
| Input handling | Prisma parameterised queries. Server-side validation of every form. CSV export neutralises formula injection (`= + - @`). Uploaded files are size-limited and parsed as text. RSS feeds must be HTTPS. |
| HTTP headers | `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a restrictive `Permissions-Policy`. |
| Cron endpoint | Bearer secret compared in constant time. |
| Document classification | PUBLIC / INTERNAL / CONFIDENTIAL / RESTRICTED. CONFIDENTIAL and RESTRICTED documents are visible only to Partner/Admin. Uploading confidential material requires an explicit authorisation confirmation. |
| External AI | Only PUBLIC material is sent by default. INTERNAL material is sent only if an administrator enables it. CONFIDENTIAL and RESTRICTED material is never sent. AI output is schema-validated and labelled as AI-generated. |

## SSO readiness

The `User.ssoSubject` field and the JWT session layer are designed so that an OIDC/SAML identity provider can be added (for example Microsoft Entra ID via NextAuth/Auth.js or a reverse-proxy integration such as Azure App Service Authentication). To add it:
1. Add an OIDC callback route that verifies the ID token and looks up the user by `ssoSubject` (or by email on first login, then stores the subject).
2. Issue the existing session cookie with `createSession`.
3. Optionally disable local passwords for SSO users.

Role mapping from IdP groups can then replace manual role assignment.

## UK GDPR and PECR

- **Lawful basis**: business-contact data is processed under legitimate interests for B2B business development. The lawful basis is recorded on each stakeholder. Firms should complete and keep a Legitimate Interests Assessment.
- **Data minimisation**:
  - Companies House officer data is limited to name, role, occupation and appointment dates (no date of birth, address or nationality).
  - Stakeholders can be stored as roles without a named person.
  - The Boolean assistant stores no LinkedIn results.
- **Transparency and source tracking**: every fact and signal keeps its source URL and publisher.
- **Data subject rights**: Settings → Privacy logs access, correction, deletion and objection requests with a one-calendar-month due date. It finds matching stakeholder records and can erase them. Erasure automatically adds suppression records so the person is not re-ingested or contacted.
- **Suppression / opt-out**: suppression by person, email, domain or organisation is checked before an outreach draft is created, and the result is shown on the draft.
- **PECR**: there is no bulk or automated sending. Drafts are individually written, approved and sent manually by the relationship owner from their own mail client. Corporate-subscriber rules still apply: include identification and an opt-out, and honour objections.
- **Retention**: configurable periods for signals, inactive unverified stakeholders, unsent drafts, audit logs and ingestion runs, applied daily by the worker.
- **International transfers**: confirm your DPA with any AI or data provider covers the categories you send.

## LinkedIn

OpportunityIQ does not scrape LinkedIn, automate searches or messages, or claim to have retrieved LinkedIn results. The Boolean assistant generates search strings and a link that opens LinkedIn's own search in the user's browser. A LinkedIn Sales Navigator connection is listed as a Priority 3 integration that is available only through LinkedIn's approved partner programmes.
