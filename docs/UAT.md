# UAT scenario: Financial Services · UK · Technology Transformation · CIO/CTO/Transformation Director

This was run against a local build with the fictional demo dataset loaded and no external API keys. The container's network blocks Companies House, Find a Tender and GDELT, so it also exercises the honest-failure paths. Steps were scripted with Playwright, logged in as the seeded administrator.

| # | Step | Expected | Result |
|---|---|---|---|
| 1 | Prospect Discovery: saved companies, sector = Financial Services | FS accounts listed, demo records badged | Pass |
| 2 | Prospect Discovery: live Companies House search, FS / UK | If no key or network, a clear “Companies House is unavailable — no results shown” and no substitute data | Pass |
| 3 | LinkedIn Boolean: FS, UK, Technology Transformation, CIO/CTO, Transformation Director | 5 valid queries (broad, executive, budget holder, sponsor, technical), each with intent, copy and a “Continue searching on LinkedIn” link. Location is given as a filter note, not a keyword | Pass |
| 4 | Save a company manually | Company profile created; missing data labelled Unknown | Pass |
| 5 | Create a pursuit and assign it to another user | Pursuit created with owner; no value invented | Pass |
| 6 | Generate an outreach draft | Draft with [placeholders] and provenance. Submission blocked until placeholders are replaced; no send button | Pass |
| 7 | Submit and approve the draft | Approval recorded. Only manual “copy / open in mail client / record as sent” is offered | Pass |
| 8 | Qualification: confirm the recommendation with a comment | Review stored, audit logged | Pass |
| 9 | Radar: confirm a signal | Review stored, lead rescored | Pass |
| 10 | Monitored source “Run now” (Find a Tender) | Ingestion run recorded as failed with the network error; no fake notices | Pass |
| 11 | Persistence: reload the pipeline | Pursuit still present | Pass |
| 12 | Company briefing | Verified facts (sourced) separated from labelled rule-based analysis; print-to-PDF | Pass |
| 13 | Pipeline CSV export | CSV includes the new pursuit | Pass |
| 14 | All pages (dashboard, companies, radar, qualification, pipeline, reports, alerts, outreach, all settings tabs) | Render without errors | Pass |

Unit tests (`npm test`) cover the Boolean generator, scoring and unknown handling, identity matching and de-duplication, signal status rules, capability matching, provider parsers (with a labelled synthetic OCDS fixture), CSV injection protection, RBAC, credential encryption and AI schema validation.
