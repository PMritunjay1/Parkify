# Parkify résumé entry

**Parkify | Multi-Gate Parking Management System** · [Live demo](https://parkify-iiit.netlify.app/) · [GitHub](https://github.com/PMritunjay1/Parkify)

React, TypeScript, Node.js, PostgreSQL, Supabase, Netlify Functions, Playwright

- Built and deployed a parking system for 300 bays across three lots, integrating on-device plate recognition, QR ticketing and role-based staff dashboards.
- Implemented transactional bay allocation with PostgreSQL locks, partial unique indexes and idempotent requests. Verified 90 distinct bay assignments for 90 vehicles across six concurrent local test lanes.
- Designed a lot selection algorithm that reduced the average occupancy gap from 41.69 to 3.79 percentage points versus first-fit across 1,879 simulated arrivals.

## Evidence to review before the interview

| Claim                      | Where to verify it                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inventory and capabilities | [Sample inventory](../db/sample-inventory.sql), [camera implementation](../src/Camera.tsx), [API permissions](../server/api.ts)                      |
| Concurrent admissions      | [Transaction code](../server/gate.ts), [schema constraints](../db/001_core.sql), [local benchmark](../scripts/benchmark.ts)                          |
| Allocation result          | [Scoring function](../shared/parking.ts), [experiment](../scripts/evaluate.ts), [results and limitations](INTERVIEW.md#what-did-the-experiment-show) |

The inventory is configured capacity. The lane benchmark is local. The allocation result comes from synthetic traces. Keep these qualifications when shortening the bullets.
