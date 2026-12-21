# Parkify | Architecture review and delivery plan

## Target architecture and delivery status

See [system boundaries, the ER diagram and admission sequence](ARCHITECTURE.md). Open [the interactive architecture walkthrough](architecture.html) from the checkout for an offline interview demo. All five flows use the same backend.

| Phase            | Result                                                                                   | Acceptance evidence                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Consolidation    | One repository, React, TypeScript and a same-origin function                             | Production build and GitHub Actions                                                                |
| Persistence      | Versioned migrations, normalized lots, bays, tariff history, stays, identity and support | Repeatable migrations, foreign-key checks and import rollback tests                                |
| Gate correctness | Transactional class locks, uniqueness, retry keys, price pinning and immutable receipts  | PostgreSQL contention tests and six-lane benchmark                                                 |
| Experience       | Driver, operator and administrator workflows                                             | Browser checks at desktop and mobile sizes                                                         |
| Deployment       | Netlify Free and existing Supabase Postgres project                                      | Verified database backup, private legacy archive, hosted login and role checks on the original URL |

### Zero-cost operating envelope

The intended pilot has up to five people. Keep both provider accounts on their Free plans, use the existing project and avoid paid upgrades, extra compute, dedicated IPs, paid WAF products and hosted database branches. Use disposable local PostgreSQL for staging if there is no spare free project.

- [Netlify pricing](https://www.netlify.com/pricing/) lists a 300-credit monthly cap for the current Free plan. Check legacy account limits separately. When a budget runs out, availability can stop. Use [code-based rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/) and combine deployment changes to conserve production deploy credits.
- [Supabase Free](https://supabase.com/pricing) includes 500 MB per database and up to two active projects. Inactivity for a week can pause a project. Automatic backups and database branching are excluded. Take access-controlled local backups and practice restoring them. Verify the project is awake before interviews. Do not generate artificial keep-alive traffic.
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) covers standard hosted runners for public repositories. This workflow uses a standard Linux runner. Development, simulations and local database checks run without a cloud service.
- Five continuously visible availability tabs poll about 600 times per hour plus page loads. Five staff sessions add up to 300 checks per hour. The browser suspends periodic refresh while hidden. Monitor actual usage and restrict long-running demos. These are request counts, not capacity guarantees.

## Evidence before replacement

Reviewed PMritunjay1/Parkify at e690648 and PMritunjay1/Parking-system at ead3ee9. The former serves six HTML pages, per-page scripts, multiple stylesheets and static assets. The latter contains another version of the UI and a FastAPI application in main.py with SQLAlchemy, JWT, bcrypt and startup seeding. The workspace outside this checkout is a third copy. Only the frontend repo hardcodes the target we verified in its current scripts, parking-system-fl5j.onrender.com. The second Render URL needs an owner check before retirement. The Supabase project URL alone cannot establish which database either service uses.

| Finding                                                                                                                   | Failure under real use                                                       | Design response                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Browser bearer token and role in local storage, duplicate wildcard CORS setup, source-controlled secret and seeded logins | Persistent credential theft risk and no immediate session revocation         | Same-origin API, opaque cookie, server-side role check and revocation on every protected request        |
| Committed SQLite snapshot with account and transaction rows                                                               | Unnecessary disclosure through the published directory and Git history       | Remove from tracked tree, publish only dist, investigate exposure and rotate old credentials separately |
| Public ticket issue, read and payment routes with numeric IDs and client payment assertions                               | Unauthorized access or falsely recorded collections                          | Authenticated operators, server-priced cash receipts only, no claim of online settlement                |
| Read first free spot then update, differing plate normalizations and independent status flags                             | Simultaneous entries can claim the same bay, stale flags can hide capacity   | Transactional allocation, partial uniqueness, occupancy derived from open stays                         |
| Blocking DB calls in async routes, global seed on startup, inconsistent rate limiting                                     | Latency spikes, accidental demo accounts, unreliable multi-instance controls | Stateless functions, bounded pooling, explicit migrations, edge limits and shared quotas                |
| Separate page logic, hardcoded endpoints, no automated test suite                                                         | Drift and regressions across two deployments                                 | One TypeScript package, shared contracts, production build and CI                                       |

## Project question

Can a campus spread peak arrivals across compatible lots without sensors, while explaining why each driver was directed there? [LSU and ParkZen](https://www.lsu.edu/parking/availability.php) illustrate pre-trip availability. [EKU](https://www.eku.edu/news/eku-first-in-kentucky-to-partner-with-parkzen-on-real-time-parking-app/) adds restrictions and closures. Parkify uses authenticated gate events. Drivers see aggregate capacity without sharing location or a registration. Staff can close bays. For each vehicle class rank lots by projected utilization after one admission, then by lot and bay for deterministic ties. Show the inputs and run the same rule at admission under contention. A suggestion is advisory until commit.

Compare against first-fit on identical seeded traces. Measure peak utilization spread, rejections, double assignments, and p95 admission time separately. Report adverse results. Distributing demand can increase walking distance. No GPS, reservations or measured travel-time claims.

## Delivery sequence and gates

1. Preserve Git history on an upgrade branch. Document risks, remove the database from the release, add secret exclusions. Owner must investigate exposure, rotate the legacy signing key and seeded accounts, revoke existing tokens and assess history cleanup before treating the old service as safe.
2. Create an isolated PostgreSQL schema with migrations, explicit inventory and private staff provisioning. Maintain legacy Motorcycle, Compact and Large hourly rates, specify rounding and review penalty policy. Verify migrations on disposable PostgreSQL. Never run demo seeding on production.
3. Implement driver availability, operator gate entry, ticket lookup, fee confirmation, receipts and admin-only reporting, maintenance, lost-ticket assistance and messages. Enforce permissions on API routes. Test conflicting writes, expired sessions, stale prices, input limits and partial failures.
4. Replace copied pages with a mobile-friendly React application. Test the actual browser workflow, including keyboard input, full lots and failures. Add a reproducible evaluation and interview notes.
5. Use one Netlify project on the existing hostname. [Functions](https://docs.netlify.com/build/functions/overview/) distribute stateless requests. [Netlify network protections](https://docs.netlify.com/manage/security/secure-access-to-sites/overview/) cover volumetric traffic. Add application budgets, alerts and a capacity test on approved staging. [Supabase transaction pooling](https://supabase.com/docs/guides/database/connecting-to-postgres) bounds database connections. Follow [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
6. Preview with isolated credentials. Reconcile inventory, money and open tickets under a write freeze. Require verified backups, tested restore, permissions review, privacy retention policy, accessible UX and operator sign-off. Keep the existing site ID. Switch once, verify public and protected paths, monitor and retire old writers. Rollback must reconcile post-switch transactions first.

## Follow-up engineering

Prioritize staff MFA and managed identity, automated retention and account recovery, incident alerts, physical occupancy reconciliation and accessible bay policies. Online payments require authenticated provider webhooks, unique event IDs, settlement reconciliation and refunds. Forecasting needs timestamped campus observations, a held-out exam week and a baseline before claiming predictive accuracy. Document consent and minimize retained identifiers first.
