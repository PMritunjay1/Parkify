# Interview guide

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

Both policies admit whenever aggregate compatible space exists. Rejections were identical, as expected. The measurements support a narrower claim about balance in these synthetic scenarios. They cannot establish lower walking time, lower emissions or improvements on a real campus.

Run `npm run benchmark`. Six async lanes share a three-connection pool. In one local Windows run, 90 admissions yielded 90 distinct plates and 90 distinct bays. Transaction p95 was about 196 ms, including pool wait. A later run with the tariff migration measured about 104 ms on the same machine. Run-to-run variation and other host workloads prevent attributing the difference to the schema. The run excludes browser, HTTP, cold starts and WAN latency. Repeat with staging traffic and report the environment and variance before making a throughput claim.

## How do two gates avoid double booking?

An admission takes a PostgreSQL transaction advisory lock per vehicle class. The next statement under READ COMMITTED sees the preceding winner. It computes the score, locks the selected bay, writes the stay and audit entry, then commits. Partial unique indexes cover both open plates and open bays. They also cover a vehicle entered under two classes at once. Serializing one class trades throughput for simpler decisions. Independent classes can proceed concurrently.

Closing a bay takes its row lock and checks for an active stay. A checkout locks the stay and validates the current fee. A unique request key makes a repeated submission return the original business record. A different key cannot close a paid stay again. A connection failure after commit has an ambiguous result, so staff should look up the plate before collecting again. No transaction can prove that physical cash changed hands.

## Why a single backend?

The gate, fee, bay and audit changes need one transaction. One stateless function and PostgreSQL keep that boundary small. The hosting platform distributes requests across instances. Session and rate-limit state live in PostgreSQL. A per-instance pool of three connections is still multiplied by the number of instances. Monitor pool wait and upstream limits. The database and per-class lock are explicit scaling limits.

## How are authentication and abuse handled?

Staff accounts are provisioned out of band. Passwords use salted scrypt. The browser receives an opaque random cookie. The database stores a digest, checks idle and absolute expiry and reads the current role. Polling the session never extends it. State changes require matching origin, JSON and a custom header. Admin checks happen on the server. A leaked browser cookie can still be replayed until revocation, so HTTPS and short sessions matter.

Provider DDoS filtering, edge limits and database quotas address different failure modes. Many students may share one campus NAT. Test thresholds and monitor 429s before rollout. Per-account throttles can temporarily block a legitimate user. A distributed flood still requires provider support. The system has no guarantee against all outages.

## How do you calculate a ticket in constant time?

Store prices in integer paise. For a new ticket return zero parking cost through 10 minutes. Otherwise round the elapsed duration up to H whole hours from entry. Let F be the first-hour fee, R the additional-hour fee, C the daily maximum and L = max(0, H − 24).

- The first window costs min(C, F + min(H − 1, 23) × R).
- Complete later windows cost floor(L / 24) × min(C, 24 × R).
- The partial final window costs min(C, (L mod 24) × R).
- Sum these and add one authorized lost-ticket fee if applicable.

This uses constant time and space even for a year-long stay. Midnight has no special meaning. Only the first window gets the grace period and first-hour charge. For example, a car at 8 hours would cost ₹109 before the cap. The receipt shows ₹9 saved and ₹100 payable. At 25 hours the second window adds ₹12.

The browser estimates. PostgreSQL supplies the time and immutable tariff. The server locks the ticket, recalculates and rejects an outdated amount with 409. A receipt uses its recorded exit time and recorded amount. Tests compare the closed-form calculation with charging hour by hour for 240 hours per fixture.

## What would you demonstrate?

1. Show two vehicle types and explain the recommendation.
2. Open two gate sessions, race a sample plate and verify one active stay.
3. Show that an operator cannot open administration. Close an empty bay as admin, then refresh the public counts.
4. Check out by QR reference. Show the receipt and the daily cash entry. Explain how a second charge is prevented.
5. Run the seeded comparison, explain the unchanged rejection count, and propose a real campus trial with independent physical counts.
