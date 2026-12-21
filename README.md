# Parkify

A campus parking system that coordinates concurrent gates and explains how it chooses a bay. The UI and API share a single React and TypeScript project. [Open the live application](https://parkify-iiit.netlify.app/). The connected Netlify project publishes from main.

![Parkify availability screen with synthetic campus activity](docs/dashboard.png)

## Try it locally

Use Node 24, npm and a non-root account on a supported Windows, macOS or Linux machine. The local environment starts a disposable PostgreSQL 17 cluster bound to loopback. It uses sample bays, simulated activity and a random password printed in the terminal. It ignores production database credentials.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and use **Staff login**. The local usernames are **operator**, **admin**, **manager**, **records** and **kiosk**. Enter DL01AB2345, print the ticket and paste its reference into **Search & exit**. Use a fresh admin login to inspect the seven-day report, close a free bay, or resolve a support request. Stop with Ctrl+C. Each run starts fresh.

## How tickets are priced

The first 10 minutes are free on new tickets. Once a stay exceeds 10 minutes, billing starts from entry. Each additional started hour counts in full. Each 24-hour window starts at the entry time or its anniversary. The first-hour price applies once per ticket.

| Vehicle    | First hour | Each additional hour | Maximum per 24 hours | Lost ticket |
| ---------- | ---------: | -------------------: | -------------------: | ----------: |
| Motorcycle |        ₹10 |                   ₹5 |                  ₹40 |        ₹100 |
| Car        |        ₹25 |                  ₹12 |                 ₹100 |        ₹250 |
| SUV or van |        ₹50 |                  ₹25 |                 ₹200 |        ₹500 |

A car costs ₹0 at 10 minutes, ₹25 at 11 minutes, ₹37 at 61 minutes, ₹100 at 8 hours and ₹112 at 25 hours. A lost-ticket fee is added once outside the cap by an administrator. Older tickets keep their original hourly tariff, including its shorter grace period and uncapped pricing.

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

[Try Express entry](https://parkify-iiit.netlify.app/express.html) or [open staff login](https://parkify-iiit.netlify.app/login.html). See [gate design and queue experiment](docs/GATES.md) for the nine page routes and roles. Public users can prepare a pass, read aggregate availability and contact the team. Operators issue QR tickets, look up a plate or ticket, and record cash. Administrators also manage bays, assisted exits, reports and messages. The browser polls every 30 seconds while visible. A refreshed count remains advisory until a gate admission commits.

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
