# Parkify architecture

The diagram shows the deployed system. The legacy PostgreSQL tables are privately archived. Open the [interactive walkthrough](architecture.html) locally to trace five requests without a server.

## System boundary

```mermaid
flowchart TB
  subgraph browser["Nine HTML pages sharing React components"]
    direction LR
    D["Driver · availability, express pass and contact"]
    O["Operator and kiosk · gates"]
    A["Admin · operations, manager · reports, records · search"]
  end
  D & O & A --> N["Existing Netlify hostname · HTTPS"]
  N --> CDN["Static CDN · dist"]
  N -->|"Same-origin /api/*"| EDGE["IP rate limit · managed request distribution"]
  EDGE --> F["Stateless TypeScript function"]
  F --> V["Origin, body size, schema and session checks"]
  V --> P["Public · counts, pass preparation and contact"]
  V --> G["Gate · admission, lookup and cash settlement"]
  V --> M["Admin · closures, receipts and support"]
  P & G & M --> Q["pg pool · up to 3 clients per instance"]
  Q --> TP["Supabase transaction pooler · verified TLS"]
  TP --> DB[("PostgreSQL · private parkify schema")]
  V --> I["Netlify Identity · signup confirmation"]
  G -.-> R["Optional Razorpay QR verification"]
  CLI["Owner CLI · migrations and enrollment"] -.->|"Separate maintenance connection"| DB
  CI["GitHub Actions · standard Linux runner"] -.-> T[("Disposable PostgreSQL · synthetic data")]
```

Static HTML, CSS, fonts and JS ship from dist. No browser code talks directly to Supabase. The API uses a dedicated restricted database role. Staff roles are application permissions and remain distinct from database login roles. The only shared state between function instances lives in Postgres. Capacity polling occurs every 30 seconds on the visible availability page. A stale recommendation never authorizes entry.

## Advance registration and arrival

Each page is a Vite HTML entry with shared React components. Direct URLs survive refresh. See [gate operations](GATES.md) for the access matrix. The API checks the current database role on each protected request.

```mermaid
sequenceDiagram
  participant D as Driver
  participant G as Entry terminal
  participant A as Parkify API
  participant P as PostgreSQL
  D->>A: POST prepare with plate and class
  A->>P: Insert expiring pass
  A-->>D: Random UUID and expiry
  D->>G: Present QR
  G->>A: POST entry with pass and session
  A->>P: Validate pass and serialize allocation
  P-->>A: Existing ticket or newly committed stay
  A-->>G: Bay and printable exit QR
```

Expired passes are cleared on subsequent preparations. The pass ID doubles as the entry retry key. The stay retains that key independently of pass cleanup. Historical search covers the current schema including migrated stays. Older archived transactions remain private.

## Physical data model

```mermaid
erDiagram
  PASSES {
    uuid id PK
    text plate
    text kind
    timestamptz expires
  }
  STAYS ||--o{ UPI : attempts
  UPI {
    text qr PK
    uuid stay FK
    int amount
    text payment UK
    timestamptz expires
    boolean cancelled
  }
  LOTS ||--o{ BAYS : contains
  BAYS ||--o{ STAYS : hosts
  TARIFFS ||--o{ STAYS : prices
  STAFF ||--o{ STAYS : admits
  STAFF o|--o{ STAYS : collects
  STAFF ||--o{ SESSIONS : owns
  STAFF ||--o{ AUDIT : performs
  LOTS {
    text name PK
  }
  BAYS {
    text code PK
    text lot FK
    text kind
    boolean closed
  }
  TARIFFS {
    int id PK
    text kind
    timestamptz starts_at
    int first_paise
    int next_paise
    int lost_paise
    text policy
    int grace_minutes
    int daily_cap_paise
    int weekly_cap_paise
  }
  STAYS {
    uuid id PK
    int legacy_id UK
    text plate
    text bay FK
    int tariff_id FK
    uuid admitted_by FK
    uuid collected_by FK
    uuid entry_key UK
    uuid exit_key UK
    timestamptz entered
    timestamptz exited
    int received
    int penalty
    boolean demo
  }
  REGISTRATION_SESSIONS {
    text digest PK
    uuid application_id UK
    text email
    text role
    timestamptz expires
  }
  APPLICATIONS {
    uuid id PK
    text email UK
    text proof UK
    boolean verified
    text role
  }
  STAFF {
    text email UK
    int manager_seat UK
    uuid id PK
    text username UK
    text password_hash
    text role
    boolean enabled
  }
  SESSIONS {
    boolean remembered
    text digest PK
    uuid staff_id FK
    timestamptz created_at
    timestamptz touched_at
  }
  AUDIT {
    bigint id PK
    uuid actor FK
    text action
    text subject
    timestamptz created_at
  }
  STAFF o|--o{ MESSAGES : requests
  MESSAGES {
    uuid requested_by FK
    text gate
    uuid id PK
    text email
    text body
    timestamptz created_at
    boolean resolved
  }
  LIMITS {
    text bucket PK
    int hits
    timestamptz expires_at
  }
  SCHEMA_VERSIONS {
    text name PK
    timestamptz applied_at
  }
```

- The application uses a private schema and an owner-only migration ledger. See [staff verification and approvals](STAFF.md). Messages can be anonymous to the account system. Quota keys use digests. Audit subjects may be a staff, ticket, bay or message reference, so only the actor has a foreign key.
- One stay holds at most one settlement. Demo checkouts close the stay with zero revenue. UPI attempts have their own table. A database check keeps the settlement fields together. The app records integer paise. Partial unique indexes enforce one open stay per plate and per bay. Closed receipts are immutable through normal updates. The optional Razorpay path still needs operational reconciliation and reversal handling before a commercial launch.
- One row per tariff version, unique on vehicle class and start time. Admission selects the latest eligible version at the entry timestamp and pins it to the stay. Policy changes insert a new row. The estimator and settlement share [one calculation](../shared/billing.ts). Each version records its rounding policy, grace window and cap. Settlement uses the same PostgreSQL timestamp for pricing and exit, so an hour boundary cannot fall between those steps.
- A plate is an observation on the stay. We store no separate driver profile, owner address or location history. Registration formats are limited to the supported conventional and BH patterns. The app cannot validate legal vehicle ownership.
- Physical capacity equals the count of open bays. Availability equals capacity minus open stays on those bays. No second occupancy flag needs synchronization. A missed physical event still requires human reconciliation.

## Admission sequence

```mermaid
sequenceDiagram
  actor Operator
  participant UI as Gate console
  participant API as API function
  participant DB as PostgreSQL
  Operator->>UI: Plate and vehicle class
  UI->>API: POST /api/entry with request key
  API->>DB: Check session, enabled role and quota
  API->>DB: BEGIN and lock class for this transaction
  alt Matching retry
    DB-->>API: Return earlier ticket
  else New request
    API->>DB: Check plate and read aggregate capacity
    API->>API: Minimize projected utilization
    API->>DB: Lock compatible bay and insert stay
    DB->>DB: Pin tariff and enforce unique open bay and plate
    API->>DB: Append audit entry
  end
  API->>DB: COMMIT
  API-->>UI: Ticket UUID, bay, timestamps and fee
  UI-->>Operator: Printable QR reference
```

An unavailable bay, duplicate plate or conflicting request rolls back. A checkout locks its stay, checks the price against elapsed time and the pinned tariff, then closes it and appends an audit event atomically. A stale quote returns 409 for review. An unknown commit outcome requires looking up the record before collecting again.

## Exit, payment and release

```mermaid
flowchart TD
  Scan["Scan the ticket or use staff lookup"] --> Read["Load stay and pinned rate"]
  Read --> Closed{"Already settled?"}
  Closed -->|Yes| Receipt["Show saved receipt only"]
  Closed -->|No| Quote["Calculate amount using server time"]
  Quote --> Method{"Settlement method"}
  Method -->|Free or cash| Check["Lock stay and recheck quote"]
  Check -->|Stale amount or pending UPI| Hold["Keep bay occupied and review"]
  Check -->|Accepted| Commit["Commit receipt and audit event"]
  Method -->|Demo card or UPI| Demo["Record zero revenue"]
  Demo --> Commit
  Method -->|Optional live UPI| Provider["Verify captured payment for this QR and amount"]
  Provider -->|Unconfirmed| Hold
  Provider -->|Confirmed| Commit
  Commit --> Release["Bay available and barrier animation"]
```

A stay is open while `exited IS NULL`. Settlement releases its bay in the data model. A real barrier would need a separate departure signal. See [checkout and recovery](LANES.md) and [payment implementation](../server/upi.ts).

## Staff verification and authorization

```mermaid
flowchart TD
  Signup["Email, requested role and password"] --> Verify["Verify email through Netlify Identity"]
  Verify --> Continue["Redirect to Remember me and approval"]
  Continue --> Role{"Requested role"}
  Role -->|Manager| Admin["Super admin reviews two-seat limit"]
  Role -->|Attendant| Manager["Manager reviews applicant"]
  Admin --> Decision{"Approved?"}
  Manager --> Decision
  Decision -->|Pending| Wait["Wait without staff privileges"]
  Wait -->|Poll status| Decision
  Decision -->|Rejected| Stop["No staff access"]
  Decision -->|Approved| Activate["Consume valid continuation or sign in"]
  Activate --> Session["HttpOnly session cookie"]
  Session --> Authorize["Check account, expiry and current role on protected requests"]
```

The temporary registration digest has a 24-hour lifetime. Approval can remove the application row before the applicant returns. The continuation therefore retains the application ID, email and role so the server can match the approved account. It cannot grant access independently. See [team implementation](../server/team.ts) and [session lifecycle](STAFF.md).

## Code and API map

All routes below use the `/api` prefix. [The router](../server/api.ts) defines the method and permission for each operation.

| Workflow             | Browser                                                        | API and implementation                                                                                                                                     |
| -------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Availability and map | [Availability](../src/Availability.tsx), [map](../src/Map.tsx) | GET overview reads totals and public bays from the same snapshot. GET bays adds privileged inventory details.                                              |
| Signup and login     | [Staff](../src/Staff.tsx)                                      | POST signup, verify, login and logout. GET session. [Authentication](../server/auth.ts) and [approvals](../server/team.ts).                                |
| Pass and admission   | [Operations](../src/Operations.tsx), [gate](../src/Gate.tsx)   | POST prepare and entry. [Gate transactions](../server/gate.ts) use the [scoring rule](../shared/parking.ts).                                               |
| Checkout             | [Checkout](../src/Checkout.tsx)                                | POST lookup, exit and upi. [Pricing](../shared/billing.ts) uses integer paise.                                                                             |
| Supervision          | [Admin](../src/Admin.tsx), [help](../src/Help.tsx)             | GET report, activity, messages and assistance. POST records, bays, release and assistance/resolve.                                                         |
| Deployment           | [Build entries](../vite.config.ts), [routing](../netlify.toml) | [Netlify adapter](../netlify/functions/api.ts) passes the trusted client IP to the router. [Database client](../server/db.ts) manages the connection pool. |

## Implementation references

[Schema](../db/001_core.sql) · [Inventory and tariff upgrade](../db/002_inventory_pricing.sql) · [Runtime grants](../db/runtime.sql) · [Gate operations](../server/gate.ts) · [Permissions and routes](../server/api.ts) · [Acceptance tests](../tests/gate.test.ts) · [Release gates](RELEASE.md)
