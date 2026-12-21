# Historical feature audit

The DeepWiki overview returned HTTP 429 during review. This inventory comes from the local Git history of the original frontend revision [e690648](https://github.com/PMritunjay1/Parkify/tree/e690648), the current source, and browser/API checks.

| Original workflow                                                                     | Current implementation                                                                                                                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Username/password login and role redirection                                          | Verified email signup, supervisor approval, scoped permissions, remembered sessions and clean role landing routes                                             |
| Entry vehicle categories, fee display, registration keypad, ticket and timed reset    | Camera-assisted number plate entry, manual registration, four classes, pinned tariff, printable QR, aligned 30-second reset                                   |
| Exit scanning, manual ticket ID, fees, cash, UPI and simulated card                   | Camera and USB QR scanning, manual search, free/cash checkout, fixed-amount UPI verification or explicitly labelled demo, simulated card without card details |
| Lost ticket, call attendant and payment cancellation                                  | Gate requests with a live staff inbox, admin lost-ticket fee, reset for next vehicle and safely verified expiration for pending provider QR                   |
| Admin summary, map, ticket filtering, activity and support inbox                      | Live counts, revenue, public and staff map, lot and category filters, search, assistance, closure controls and audited actions                                |
| Historical records, page size, column order, quick assisted exit and barrier controls | Server-side filtering, ordering and page sizes, privileged assisted checkout link and audited simulated release                                               |
| Weekly revenue and occupancy report, date filters, table and PDF                      | Seven-day selection, filtering, ordering, gate totals, meter charts and downloadable PDF/CSV                                                                  |

The old browser-only card form used simulated payment. The staffed demo now uses the same zero-revenue ledger rule as demo UPI. Real card payment and physical barriers require external integration. The map is an illustrative layout. The live database tracks ticket-based occupancy.

## Routes and session policy

Canonical paths are /, /login, /entry, /exit, /admin, /records, /reports, /express and /contact. The hosting configuration redirects old HTML paths and rewrites clean paths to the matching build output. Direct protected visits go to login with a validated internal destination. The API independently authorizes every protected route. See [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Each new login issues an unpredictable 256-bit token stored only as a digest in PostgreSQL and a Secure HttpOnly SameSite cookie in the browser. Login authenticates the current account under a row lock and replaces the old cookie's session. A maximum of five recent sessions per account is retained. Authorization failures and background map, activity and assistance polling leave idle time unchanged. User activity updates the timestamp at most once per minute. Explicit logout clears the cookie and deletes its session. Session expiry and account suspension are checked server-side. Back-forward cache restores revalidate protected pages through a reload.
