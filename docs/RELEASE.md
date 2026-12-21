# Release and recovery

## Before future releases

The initial migration is complete. Keep the existing Netlify site ID and production branch for future releases. The migration steps below are a reference for restoring or rehearsing the original cutover. Never rerun the legacy import on an upgraded database. The public frontend snapshot and legacy signing material require a separate exposure review. Remove old public downloads and historical deploy artifacts where possible. Rotate the old signing secret on every service, disable startup seed accounts and reset passwords. Assess other exposed credentials and any affected people. Deleting files in a later commit cannot retract earlier downloads or Git history. Coordinate any history rewrite with repository owners and collaborators.

Verify the actual Netlify project, Render services and Supabase database by authenticated control-plane inspection. A public URL cannot prove which database receives writes. Identify automated deployments, access logs, the system of record and active gates. Confirm the intended organization name and rate policy. Verify that backups can be restored to an isolated database before changing production.

## Database setup

Use an isolated staging project first. Use a schema owner credential only in an authorized maintenance environment. Set DATABASE_URL to a plain PostgreSQL URI with URL-encoded credentials and no query parameters. Use a direct or session connection for deployment. Remote TLS certificates must validate. Supply DB_CA as a PEM if required by the provider.

1. Run `npm ci` and `npm run manage -- migrate` before the first release and after adding migrations. The version ledger skips applied migrations. The transaction creates the private parkify schema. Do not expose the schema in the Supabase Data API. Verify that public roles cannot read its tables.
2. Create a dedicated login named parkify_api with a strong generated password, no role inheritance, no superuser, object ownership, create privileges or RLS bypass. Apply db/runtime.sql after migrations as schema owner in a transaction. Verify the login has no access to old public tables through PUBLIC or inherited grants. Use an isolated project if permissions overlap. Set database-side statement and idle transaction timeouts for the runtime role and test them with the pooler.
3. For a clean site, register unique lot names in parkify.lots first. Populate parkify.bays with verified unique codes, lot names and one of Motorcycle, Compact or Large. Use db/sample-inventory.sql only for offline examples. For the legacy installation, follow the import section instead.
4. Set STAFF_PASSWORD securely for one command and run `npm run manage -- staff <username> admin` or `npm run manage -- staff <username> operator`. Other permitted roles are manager, records and kiosk. Replace the placeholder with a lowercase account name. Use a unique 15–128 character password per person, then remove STAFF_PASSWORD from the environment. Repeating the command rotates credentials, changes role, re-enables the user and revokes all their sessions. The reserved migration identity must stay disabled. For offboarding, set staff.enabled to false and revoke that staff member's sessions in the same transaction.
5. Schedule `npm run manage -- cleanup` hourly in a trusted maintenance job. Expired sessions fail validation independently of cleanup. Approve retention windows for registrations, messages, financial records, backups and audit events before collecting personal data.

## Pricing changes

For a new hourly price, the owner inserts a tariff with the exact vehicle class, an explicit UTC effective time, and first, subsequent and lost-ticket amounts in paise. Include policy hourly_v2, grace_minutes and daily_cap_paise for capped hourly billing. Omitting the policy selects the original hourly_v1 behavior. For an upgrade from version 002, apply migration 003 first, deploy the dual-policy code and then apply 004. Record each migration name in parkify.schema_versions in its transaction. A fresh installation can run all versions together. Existing records retain their tariff IDs. Check the new row in staging and confirm an earlier ticket still shows the previous quote. Corrections require a new effective row. Do not grant pricing writes to the web login.

## Rehearse the migration

The import assumes the old quoted FastAPI tables exist in the public schema of the same PostgreSQL database, timestamp columns are naive UTC, and old tickets and physical occupancy agree. Review db/import-open.sql against a restored copy. Reconcile active tickets, spot classes, malformed or duplicate plates, unsupported formats and unusual payments with gate staff. Audit physical stock. Do not use the committed SQLite snapshot as a production source.

Use db/preflight.sql on Supabase to check source counts. Freeze old entry and payment operations, including direct calls to both Render URLs. Back up again and record per-lot counts, active IDs and payment totals. With the owner connection run `npm run manage -- import-open` against an empty target inventory. It takes source read locks, preserves old ticket numbers for staff lookup, assigns new UUIDs and records a disabled import actor. Any failed constraint aborts the transaction. The second import is intentionally rejected. Review the new aggregate and match each open ticket by ID, plate, bay and timestamp. Legacy logins, closed history, unverified payments and messages remain in the protected archive. Reconcile those records separately. For a full cutover, execute db/import-open.sql and db/archive.sql in a single owner transaction in place of the standalone import command. Acquire exclusive source locks upfront, verify the counts before commit and rehearse with ROLLBACK first. The archive moves only the eight legacy tables out of public, revokes browser access and leaves empty, non-insertable views to prevent reseeding. Preserve the protected backup. Restore the tables only after reconciling new transactions, removing the replacement views in an owner transaction and reviewing access controls. The new seven-day report covers new collections and activity represented by imported open stays.

## One Netlify hostname

Keep the same Netlify project and subdomain. Link it to PMritunjay1/Parkify with the repository root as base, npm run build as command, dist as publish directory and netlify/functions as function directory. The old Render services are unnecessary for the new application. A different hosting provider cannot own the existing netlify.app address.

Set the following in Netlify's production environment with Functions included in scope and separate production and preview scopes. Never use a VITE_ prefix for secrets.

| Variable     | Production value                                                          |
| ------------ | ------------------------------------------------------------------------- |
| APP_ORIGIN   | https://parkify-iiit.netlify.app with no trailing slash                   |
| DATABASE_URL | Supabase transaction pooler URI for parkify_api only, typically port 6543 |
| DB_CA        | Optional PEM chain for verified TLS                                       |

Use a fixed staging hostname with its own exact APP_ORIGIN and separate database. Never allow untrusted branch previews to inherit live secrets. Without a matching origin the function refuses requests. Check the [Netlify rate-limit deployment log](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/) and [Supabase connection mode](https://supabase.com/docs/guides/database/connecting-to-postgres). Verify the function bundle, routing, certificates and security headers on the deployed preview. A Vite build alone cannot prove hosting behavior.

## Acceptance and rollback

- Verify the existing homepage, phone layout, direct page URLs, printed QR, invalid login, expired session, role denial, last bay, delayed retry, stale fee, assisted exit, maintenance and daily reconciliation. Verify the deployed directory excludes database files and credentials. Confirm public availability contains only totals and no plates. Test staff devices and keyboard access.
- Run a controlled staging capacity exercise with approved traffic. The function rule allows 180 requests per IP per minute. Database counters allow 12 login submissions per IP, eight per username, four messages per IP and 90 staff actions per account per minute. Tune for shared campus networks. Inspect p95, errors, 429s, login failures, function usage and pool saturation. Alert on rising error rates, capacity drift and failed cash reconciliation. Never log cookies, passwords or full plate numbers in operational logs.
- After staging, database checks and sign-off, merge the verified branch into the production branch and publish on the same site. Keep old writers disabled. Smoke-test a supervised gate transaction, reconcile it, then enable remaining gates. Keep an operator fallback log for outages. Archive or suspend redundant Render services only after confirming they have no remaining clients.
- If verification fails, stop new writes. Capture audit events and reconcile any post-switch stays and receipts before restoring a previous safe deployment. A frontend rollback cannot reverse database writes. Never restore an exposed database file to public hosting or reactivate old credentials. If recovery is uncertain, keep maintenance mode and use the supervised fallback log.
