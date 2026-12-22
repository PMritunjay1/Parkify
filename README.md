# Parkify · Multi-gate parking management

[Live demo](https://parkify-iiit.netlify.app/) · [Try an express pass](https://parkify-iiit.netlify.app/express) · [Architecture and database](docs/ARCHITECTURE.md) · [Test results](https://github.com/PMritunjay1/Parkify/actions/workflows/verify.yml)

Parkify helps drivers find a compatible parking space and gives gate staff a way to issue tickets, calculate fees and track departures. The engineering challenge is simple to state. **When two gates see the last free bay, only one vehicle should get it.**

This final-year computer science project combines a React interface, a TypeScript API and PostgreSQL in one repository. The hosted demo models **300 bays across three lots and four vehicle classes**.

## Try it in a minute

1. Open the [parking map](https://parkify-iiit.netlify.app/#parking-map). Switch between a car and a motorcycle to see the matching bays and hourly rates.
2. Change the estimated stay from 60 to 61 minutes. A car's estimate moves from ₹25 to ₹37 because an additional hour has started.
3. Preview the [express lane](https://parkify-iiit.netlify.app/express) with a fictional plate. Preparing a pass leaves capacity unchanged. Staff confirm arrival before the system assigns a bay.

[View the dashboard](docs/dashboard.png) · [View a sample QR ticket](docs/ticket.png)

## From arrival to exit

| Driver or staff action | What Parkify does                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Prepare before arrival | A 30-minute QR pass moves registration out of the entry queue.                                                                        |
| Confirm the vehicle    | On-device OCR reads the plate and a pretrained model suggests a vehicle class. Staff can correct either field or enter both manually. |
| Issue the ticket       | The server selects a compatible bay, saves the applicable rate and returns a printable QR ticket.                                     |
| Scan at exit           | Staff review the server-calculated bill and confirm settlement. The screen then simulates a barrier opening.                          |
| Review operations      | Supervisors inspect occupancy, approve staff and export weekly reports to CSV or PDF.                                                 |

**Demo scope.** Availability follows recorded gate events and refreshes every 30 seconds while the page is visible. Staff pages require approval. The hosted demo simulates digital payments and the barrier. Simulated payments contribute ₹0 to revenue. [Run the complete staff workflow locally](docs/DEVELOPMENT.md).

## Engineering results

| Question                                   | Reproducible evidence                                                                                                                                                                                                                                                   |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can concurrent gates assign distinct bays? | [Six simulated lanes](scripts/benchmark.ts) admitted 90 vehicles into 90 distinct bays on local PostgreSQL. [Integration tests](tests/gate.test.ts) also race two gates for the last bay.                                                                               |
| Can arrivals be distributed more evenly?   | Across [1,879 simulated arrivals](docs/INTERVIEW.md#what-did-the-experiment-show), the average occupancy gap between the busiest and quietest lots fell from **41.69 to 3.79 percentage points** compared with first-fit. Both policies rejected the same 308 arrivals. |
| What happens when a request is retried?    | Matching retries return the saved ticket or receipt. Database constraints prevent duplicate active assignments, even across vehicle classes.                                                                                                                            |

The simulation measures how evenly lots fill. Real queue times and customer traffic have yet to be measured.

<details>
<summary>Preview the parking dashboard with sample data</summary>

![Parkify availability, lot recommendations, fee estimator and map with sample data](docs/dashboard.png)

</details>

## Architecture

```mermaid
flowchart TD
  UI["Driver, gate and supervisor pages<br/>React + TypeScript"] -->|HTTPS| N["Netlify"]
  N -->|Static pages and assets| CDN["Vite build on CDN"]
  N -->|"/api/*"| API["Node.js function<br/>Validation, sessions and permissions"]
  API -->|Transactions| DB[("Supabase PostgreSQL<br/>Bays, stays, tariffs and audit history")]
  API -->|Email confirmation| ID["Netlify Identity"]
  API -.->|Optional live UPI| PAY["Razorpay"]
```

The database is the shared record for every gate. Each admission checks current availability inside a transaction. A driver can see a recommendation on the public map, but only the gate can commit an assignment.

## Explore the project

- **System design** · [Request flows, database diagram and code map](docs/ARCHITECTURE.md) · [Design decisions and experiments](docs/INTERVIEW.md)
- **Product walkthrough** · [Nine pages and access levels](docs/GATES.md) · [Ticket and payment flow](docs/LANES.md) · [Camera pipeline](docs/VISION.md) · [Staff approvals](docs/STAFF.md)
- **Engineering** · [Local setup, pricing and testing](docs/DEVELOPMENT.md) · [Migration and release runbook](docs/RELEASE.md) · [Project history](docs/FEATURE-AUDIT.md) · [Rollout plan](docs/PLAN.md)

### Run locally

Use Node.js 24 and npm. The development server starts a disposable PostgreSQL database with sample data and prints a temporary staff password.

```sh
npm ci
npm run dev
```

Open [localhost](http://127.0.0.1:5173) and sign in as `operator` to try entry and exit. See the [local demo guide](docs/DEVELOPMENT.md) for other roles and test commands.
