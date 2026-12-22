# Parkify interview guide

[Overview](../README.md) · [Architecture diagrams](ARCHITECTURE.md) · [Demo instructions](DEVELOPMENT.md) · [Résumé wording](RESUME.md)

## How would you explain it to a recruiter?

> I built Parkify to handle a problem that appears as soon as a car park has two entry lanes. Two attendants can both see one remaining space. I moved the assignment into PostgreSQL so that only one ticket can claim that bay. Drivers can prepare a QR pass in advance, and staff can also read a plate with a camera. I tested six simultaneous lanes locally and compared two ways to distribute vehicles across lots.

## What did you change from the first version?

The [original project](FEATURE-AUDIT.md) used separate page scripts and a Python API. The upgraded version preserves nine direct routes while sharing React components and TypeScript rules. A same-origin Netlify function uses parameterized SQL through `pg`. PostgreSQL owns the constraints and durable state. I kept migration scripts for historical stays and preserved their pricing. The main benefit of TypeScript here is sharing the estimator and allocation logic across browser and server. Runtime input still needs validation with Zod.

## What is the end-to-end flow?

1. A driver checks availability. The API reads the lot totals and public map in one repeatable-read snapshot. A 30-minute express pass can carry the registration to the lane.
2. The attendant confirms the vehicle details. The server rechecks capacity and commits a stay. A printed ticket identifies that stay. Billing starts at admission.
3. Exit staff scan the ticket, review the charge and confirm settlement. The server updates the stay and records the audit event. Only a successful result triggers the simulated barrier.
4. Managers review the seven-day report. An overnight stay counts toward each applicable occupancy snapshot. Its revenue belongs to the settlement date in IST.

## What makes the project distinct?

A parking CRUD app answers which bays are free. My research question is whether a gate can spread arrivals across lots of different sizes while giving a driver a checkable reason and keeping assignments correct under retries. I tested an allocation rule against first-fit and tested the transaction boundaries separately. Gate events supply the observations. A missed physical exit can still create drift.

## Why this score?

For each compatible lot with at least one free bay, compute (open capacity − free bays + 1) / open capacity. Choose the minimum, then break ties by lot name. A 10-bay lot with 4 free would reach 70%. A 2-bay lot with 1 free would reach 100%. Both could accept the car. The first leaves more relative headroom. Names give a repeatable tie break and may bias equal choices. Closed bays never enter capacity.

The current implementation sorts candidates in O(L log L) for L lots. The database aggregate scans inventory and open stays. At larger scale, profile the join first, then consider indexed counters reconciled to the ledger and a linear minimum. A strict utilization objective can send a driver farther. A next experiment could introduce walking distances and accessible-permit constraints.

## What did the experiment show?

Run `npm run evaluate`. Each seed creates six hours of minute-level demand at three lots with 30, 20 and 40 compact bays. Bursts recur every two hours. Each arrival has a predetermined departure. Both policies see the same events. At each minute measure maximum occupancy minus minimum occupancy in percentage points.

| Seed | Arrivals | Rejected under each | Mean gap, first-fit | Mean gap, Parkify | Peak gap, first-fit | Peak gap, Parkify |
| ---- | -------: | ------------------: | ------------------: | ----------------: | ------------------: | ----------------: |
| 1    |      610 |                 112 |               43.36 |              4.07 |                 100 |             32.50 |
| 42   |      650 |                 116 |               41.05 |              3.46 |                 100 |             16.67 |
| 2026 |      619 |                  80 |               40.65 |              3.84 |                 100 |             25.00 |

**How to reproduce the résumé number.** [The evaluator](../scripts/evaluate.ts) samples one occupancy gap per minute for 360 minutes per seed. Average the three unrounded means because the traces are equally long. The result is 41.69 percentage points for first-fit and 3.79 for Parkify. Sum the three arrival counts to get 1,879 and the three rejection counts to get 308 per policy. The unequal simulated lots deliberately differ from the three equal-size demo lots.

Both policies admit whenever aggregate compatible space exists. Rejections were identical, as expected. The measurements support a narrower claim about balance in these synthetic scenarios. They cannot establish lower walking time, lower emissions or improvements on a real campus.

Run `npm run benchmark`. The [local benchmark](../scripts/benchmark.ts) uses six concurrent workers sharing a three-connection pool. In a Windows run, 90 admissions yielded 90 distinct plates and 90 distinct bays. The 95th percentile was 283 ms including pool wait. The sample includes local database work and excludes the network, HTTP handler, camera, printer and function cold starts. For a résumé, the distinct assignment count is more defensible than a latency target based on one machine.

## How do two gates avoid double booking?

An admission takes a PostgreSQL transaction advisory lock per vehicle class. The next statement under READ COMMITTED sees the preceding winner. It computes the score, locks the selected bay, writes the stay and audit entry, then commits. Partial unique indexes cover both open plates and open bays. They also cover a vehicle entered under two classes at once. Serializing one class trades throughput for simpler decisions. Independent classes can proceed concurrently.

Closing a bay takes its row lock and checks for an active stay. A checkout locks the stay and validates the current fee. A unique request key makes a repeated submission return the original business record. A different key cannot close a paid stay again. A connection failure after commit has an ambiguous result, so staff should look up the plate before collecting again. No transaction can prove that physical cash changed hands.

## Why a single backend?

The gate, fee, bay and audit changes need one transaction. One stateless function and PostgreSQL keep that boundary small. The hosting platform distributes requests across instances. Session and rate-limit state live in PostgreSQL. A per-instance pool of three connections is still multiplied by the number of instances. Monitor pool wait and upstream limits. The database and per-class lock are explicit scaling limits.

## How are authentication and abuse handled?

Attendants and managers verify their email and require supervisor approval. A manager approves attendants and a super admin approves managers. Two unique seat numbers enforce the active manager limit even when approvals race. The remaining roles are provisioned administratively. Email confirmation alone cannot authorize a gate request. Passwords use salted scrypt. The browser receives an opaque random cookie. The database stores a digest, checks idle and absolute expiry and reads the current role. Polling the session never extends it. State changes require matching origin, JSON and a custom header. Admin checks happen on the server. A leaked browser cookie can still be replayed until revocation, so HTTPS and short sessions matter.

Provider DDoS filtering, edge limits and database quotas address different failure modes. Many students may share one campus NAT. Test thresholds and monitor 429s before rollout. Per-account throttles can temporarily block a legitimate user. A distributed flood still requires provider support. The system has no guarantee against all outages.

## How do you calculate a ticket in constant time?

Use integer paise. The [billing function](../shared/billing.ts) handles three policy versions. For a new weekly ticket, waive parking through minute 10. After that, let H be the elapsed hours rounded up from entry, F the first-hour fee, R each additional hour and C the weekly maximum. Set L = max(0, H − 168).

- First window costs min(C, F + min(H − 1, 167) × R).
- Complete later windows cost floor(L / 168) × min(C, 168 × R).
- The remainder costs min(C, (L mod 168) × R).
- Add the authorized lost-ticket charge once, outside the parking cap.

No loop depends on the length of the stay. This takes O(1) time and space. A car costs ₹0 at 10 minutes, ₹25 at 11 minutes, ₹37 at 61 minutes, ₹700 at 168 hours and ₹712 one minute later. Entry time anchors each window. There is no new grace period or base charge after a week. A tariff change only affects later entries.

The browser estimates. PostgreSQL supplies the time and immutable tariff. The server locks the ticket, recalculates and rejects an outdated amount with 409. A receipt uses its recorded exit time and recorded amount. Tests compare the closed-form calculation with charging hour by hour for 240 hours per fixture.

## Follow-up questions to practise

**Why are there two QR codes?** An express pass lets staff retrieve proposed vehicle details before arrival. It expires after 30 minutes and holds no bay. A ticket identifies a committed stay. A copied QR cannot establish vehicle ownership or payment. Staff still check the vehicle.

**Why use PostgreSQL instead of an in-memory lock?** Requests can reach different function instances. A process-local lock cannot coordinate them. Database locks are released on transaction completion. Unique constraints remain effective even if two gates submit different categories for the same plate.

**What if payment succeeds and the network fails?** Look up the receipt first. For optional live UPI, resume the provider check against the stored QR and amount. Pending attempts block cash collection. Production rollout would need reconciliation, verified callbacks and refunds. The hosted demo uses simulated digital payments. [Settlement details](LANES.md)

**How accurate is the AI?** MobileNet suggests a category and Tesseract reads characters locally. I integrated pretrained tools. I have no field accuracy figure. A useful test would measure exact plate matches and category confusion across lighting, camera angles and vehicle types. Staff can correct suggestions or type manually.

**How live is the map?** The visible homepage refreshes every 30 seconds. The cards and map agree because they share a snapshot and vehicle filter. Public data omits plates. Only the admission transaction decides availability. If a vehicle leaves without recorded checkout, a physical audit is necessary.

**How would you test queue reduction?** Compare arrival-to-service times at similar demand and staffing. Record p50 and p95 wait, scan failure rate, service duration and abandonment. The [queue simulation](GATES.md#queue-experiment) uses assumed service times. The allocation experiment measures a different outcome.

**What would break first at a busy station?** Measure lock wait by category, pool wait, provider quotas and p95 end-to-end latency. For multiple independent sites, scope assignment locks and inventory by facility and class. Keep uniqueness constraints and repeat race tests. Add gate device identities, safety interlocks and departure sensing before controlling hardware.

## What would you demonstrate?

1. Show two vehicle types and explain the recommendation.
2. Open two gate sessions, race a sample plate and verify one active stay.
3. Show that an operator cannot open administration. Close an empty bay as admin, then refresh the public counts.
4. Check out by QR reference. Show the receipt and the daily cash entry. Explain how a second charge is prevented.
5. Run the seeded comparison, explain the unchanged rejection count, and propose a real campus trial with independent physical counts.
