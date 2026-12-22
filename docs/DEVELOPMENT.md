# Local demo and verification

[Project overview](../README.md) · [Interview guide](INTERVIEW.md) · [Release runbook](RELEASE.md)

## Try it locally

Use Node 24, npm and a non-root account on a supported Windows, macOS or Linux machine. The local environment starts a disposable PostgreSQL 17 cluster bound to loopback. It uses sample bays, simulated activity and a random password printed in the terminal. It ignores production database credentials.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and use **Staff login**. The local usernames are **operator**, **admin**, **manager**, **records** and **kiosk**. Enter DL01AB2345, print the ticket and expand **Ticket ID for manual lookup** and paste its reference into **Search & exit**. Use a fresh admin login to inspect the seven-day report, close a free bay, or resolve a support request. Stop with Ctrl+C. Each run starts fresh.

Use **DL01ZZ0001** at the local exit gate to try a paid demo without waiting. Confirm that the receipt shows a simulated payment and the revenue total stays unchanged. Open the [gate guide](GATES.md) for the full route list.

## How tickets are priced

[Open the entry gate](http://127.0.0.1:5173/entry) and [exit gate](http://127.0.0.1:5173/exit) on separate devices. Sign in as operator. Read a number plate with the camera or type it, confirm the class, issue the ticket and print it. The screen resets after 30 seconds. Scan the printed QR at exit. See [camera and checkout instructions](LANES.md).

The first 10 minutes are free. Longer stays are billed from entry in started hours. The cap resets every 168 hours from entry. The base rate and grace apply once. Overstays remain payable and keep occupying the bay until settlement. Previous tickets retain their original tariffs.

| Vehicle       | First hour | Additional hour | Weekly cap | Lost ticket |
| ------------- | ---------: | --------------: | ---------: | ----------: |
| Two-wheeler   |        ₹10 |              ₹5 |       ₹280 |        ₹100 |
| Three-wheeler |        ₹15 |              ₹8 |       ₹420 |        ₹150 |
| Car           |        ₹25 |             ₹12 |       ₹700 |        ₹250 |
| SUV or van    |        ₹50 |             ₹25 |     ₹1,400 |        ₹500 |

A car costs ₹0 at 10 minutes, ₹25 at 11 minutes, ₹37 at 61 minutes, ₹313 at 25 hours and ₹700 at seven days. The admin-only lost ticket fee is outside the cap.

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

Use [the evaluation walkthrough](INTERVIEW.md) to interpret the outputs. Run `npx --no-install tsx scripts/queue.ts` separately to explore the [queue model](GATES.md#queue-experiment).
