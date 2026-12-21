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
  CLI["Owner CLI · migrations and enrollment"] -.->|"Separate maintenance connection"| DB
  CI["GitHub Actions · standard Linux runner"] -.-> T[("Disposable PostgreSQL · synthetic data")]
```

Static HTML, CSS, fonts and JS ship from dist. No browser code talks directly to Supabase. The API uses a dedicated restricted database role. Staff roles are application permissions and remain distinct from database login roles. The only shared state between function instances lives in Postgres. Capacity polling occurs every 30 seconds on the visible availability page. A stale recommendation never authorizes entry.

## Mapping the supplied diagram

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
  MESSAGES {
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
- One stay holds zero or one cash receipt. A database check keeps the settlement fields together. The app records integer paise. Partial unique indexes enforce one open stay per plate and per bay. Closed receipts are immutable through normal updates. Online settlement would require a separate ledger of attempts, events and reversals.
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

## Implementation references

[Schema](../db/001_core.sql) · [Inventory and tariff upgrade](../db/002_inventory_pricing.sql) · [Runtime grants](../db/runtime.sql) · [Gate operations](../server/gate.ts) · [Permissions and routes](../server/api.ts) · [Acceptance tests](../tests/gate.test.ts) · [Release gates](RELEASE.md)
