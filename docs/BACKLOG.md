# Phase 2 backlog

Items are grouped by the provider priorities in the build specification. Each is shown in Settings → Integrations as *not yet available*.

## Priority 2 integrations
1. **Licensed market intelligence**: firmographics, financials and intent data under an enterprise licence. Populate `employeeCountSource` / `revenueSource` and store provenance in `CompanySource`.
2. **CRM (Dynamics 365 / Salesforce)**: two-way sync of accounts, account owners, relationships and opportunities. Conflict checks before creating pursuits. Write approved pursuits back to the CRM.
3. **Microsoft Outlook & Teams (Graph)**: relationship mapping from meeting and email metadata with tenant admin consent. Content is never read.
4. **Internal knowledge repositories (SharePoint)**: import approved credentials and case studies into the service catalogue, keeping document permissions and classification.
5. **Relationship intelligence provider**: permitted relationship-strength data that feeds the relationship component of scoring.

## Priority 3
6. **LinkedIn Sales Navigator**: only via LinkedIn's approved partner programmes (CRM Sync / SNAP). No scraping or automation.
7. **Advanced competitive intelligence**: incumbent advisers and competitor wins from licensed sources.
8. **Historical outcome analysis**: calibrate scoring weights from won and lost pursuits (`outcomeReason` is already captured).
9. **Predictive propensity modelling**: once enough labelled outcomes exist.

## Product and platform
10. SSO (Microsoft Entra ID / OIDC) with group-to-role mapping (see SECURITY.md).
11. Shared login-throttle and rate-limit store (Redis) for multi-instance deployments.
12. Server-generated PDF briefings (the current version uses browser print to PDF).
13. Email/Teams notification delivery for alerts (alerts are in-app today).
14. Contracts Finder and devolved procurement portals (Public Contracts Scotland, Sell2Wales) as additional procurement sources.
15. Companies House streaming API for near-real-time officer and filing changes.
16. End-to-end browser test suite in CI (a manual Playwright walkthrough was used for UAT).
17. Rich text editor and attachments for research notes.
18. Per-team catalogue ownership and approval workflow for credential changes.
