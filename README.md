# Parkify

A campus parking system that coordinates concurrent gates and explains how it chooses a bay. The UI and API share a single React and TypeScript project. [Open the live application](https://parkify-iiit.netlify.app/). The connected Netlify project publishes from main.

![Parkify availability screen with synthetic campus activity](docs/dashboard.png)

[Staff signup, permissions, live map and reports](docs/STAFF.md) · [Historical feature audit and clean routes](docs/FEATURE-AUDIT.md) · [Vision and verification](docs/VISION.md)

## Try it locally

Use Node 24, npm and a non-root account on a supported Windows, macOS or Linux machine. The local environment starts a disposable PostgreSQL 17 cluster bound to loopback. It uses sample bays, simulated activity and a random password printed in the terminal. It ignores production database credentials.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and use **Staff login**. The local usernames are **operator**, **admin**, **manager**, **records** and **kiosk**. Enter DL01AB2345, print the ticket and paste its reference into **Search & exit**. Use a fresh admin login to inspect the seven-day report, close a free bay, or resolve a support request. Stop with Ctrl+C. Each run starts fresh.

## How tickets are priced

[Open the entry gate](https://parkify-iiit.netlify.app/entry) and [exit gate](https://parkify-iiit.netlify.app/exit) on separate devices. Sign in as operator. Read a number plate with the camera or type it, confirm the class, issue the ticket and print it. The screen resets after 30 seconds. Scan the printed QR at exit. See [camera and checkout instructions](docs/LANES.md).

The first 10 minutes are free. Longer stays are billed from entry in started hours. The cap resets every 168 hours from entry. The base rate and grace apply once. Overstays remain payable and keep occupying the bay until settlement. Previous tickets retain their original tariffs.

| Vehicle       | First hour | Additional hour | Weekly cap | Lost ticket |
| ------------- | ---------: | --------------: | ---------: | ----------: |
| Two-wheeler   |        ₹10 |              ₹5 |       ₹280 |        ₹100 |
| Three-wheeler |        ₹15 |              ₹8 |       ₹420 |        ₹150 |
| Car           |        ₹25 |             ₹12 |       ₹700 |        ₹250 |
| SUV or van    |        ₹50 |             ₹25 |     ₹1,400 |        ₹500 |

A car costs ₹0 at 10 minutes, ₹25 at 11 minutes, ₹37 at 61 minutes, ₹313 at 25 hours and ₹700 at seven days. The admin-only lost ticket fee is outside the cap.

## Architecture

[View the architecture and database diagram](docs/ARCHITECTURE.md) · [Download the offline walkthrough](https://raw.githubusercontent.com/PMritunjay1/Parkify/main/docs/architecture.html) · [Free-tier deployment plan](docs/PLAN.md)

```text
Browser  →  Netlify CDN  →  dist/ React application
         →  /api/*       →  Netlify Function  →  Supabase transaction pooler
                                              →  private PostgreSQL schema
```

| Area                     | Responsibility                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------ |
| src                      | React components, local fonts, original SVG scene, shared CSS and typed fetch client |
| shared/parking.ts        | Vehicle categories, money in paise, allocation score and response types              |
| netlify/functions/api.ts | Trusted client IP, HTTPS origin policy and function rate limit                       |
| server                   | Validation, authorization, session lifecycle, reporting and transactional writes     |
| db                       | Schema constraints, runtime permissions, sample inventory and one-time import        |
| scripts                  | Staff provisioning, migration, disposable development, comparison and benchmark      |
| tests                    | Integration tests against PostgreSQL plus Chromium workflows                         |

[Try Express entry](https://parkify-iiit.netlify.app/express) or [open staff login](https://parkify-iiit.netlify.app/login). See [gate design and queue experiment](docs/GATES.md) for the nine page routes and roles. Public users can prepare a pass, read aggregate availability and contact the team. Operators issue QR tickets, look up a plate or ticket, and record cash. Administrators also manage bays, assisted exits, reports and messages. The browser polls every 30 seconds while visible. A refreshed count remains advisory until a gate admission commits.

## Verification

```sh
npm run check
npm test
npm run build
npm run evaluate
npm run benchmark
npm run e2e
```

On Linux and macOS install Chromium first with `npx playwright install chromium`. On Windows the browser suite uses installed Chrome. Close any local demo before the browser suite. Ports 5173 and 56432, 56434, 56435 must be free for their respective tasks. The benchmark calls admission transactions on a fresh local database. It never targets a hosted system.

Read the [audit and implementation plan](docs/PLAN.md), [interview guide and experiment](docs/INTERVIEW.md) and [release runbook](docs/RELEASE.md). Production activation requires owner access to the existing services, a reviewed inventory and migration, staff enrollment, credential rotation, a tested rollback and staging verification.
