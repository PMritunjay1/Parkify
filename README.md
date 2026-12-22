# Parkify

[Live demo](https://parkify-iiit.netlify.app/)

Parkify coordinates parking across multiple gates. Drivers check availability by vehicle type, estimate fees and prepare an optional QR pass. Staff confirm arrival, issue printable tickets and scan them at checkout.

## How it works

- The entry camera looks for two matching plate readings and suggests a vehicle class on the device. Staff check the details and press **Generate ticket**. If the model is unsure, select a class manually.
- Entry accepts common Indian state, Union Territory and BH registrations. The app validates the format without querying a government registry. Only an active stay blocks a second admission. Unused passes and completed stays do not.
- At entry, the API checks current capacity and chooses the lot with the lowest projected occupancy for that vehicle class. PostgreSQL locks and unique indexes protect against two gates assigning the same bay.
- At exit, the server calculates the charge using the tariff saved at entry. New tickets include a ten-minute grace period and a weekly cap.
- Managers review occupancy, handle gate requests, approve attendants and export weekly reports. Public maps omit vehicle registrations.

The demo uses sample inventory, simulated digital payments and a simulated barrier. A pass expires after 30 minutes and does not reserve a bay.

## Architecture

```mermaid
flowchart LR
  UI["React · JavaScript"] -->|REST /api| API["Python · FastAPI"]
  API -->|Transactions| DB[("PostgreSQL · Supabase")]
  API -->|Email verification| Auth["Netlify Identity"]
```

[Frontend](frontend/src) · [REST API](backend/main.py) · [Database migrations](db) · [Tests](tests)

Netlify serves the nine pages and forwards same-origin requests through a [JavaScript adapter](netlify/functions/api.js) to the FastAPI application. Local development runs FastAPI directly with Uvicorn.

## Run locally

Use Node.js 24 and Python 3.12 or later. Run these commands from the project root with a non-root account.

```sh
python -m venv .venv
# Activate with .venv\Scripts\Activate.ps1 on Windows or source .venv/bin/activate on macOS and Linux
python -m pip install -r requirements.txt
npm ci
npm run dev
```

Open [localhost](http://127.0.0.1:5173). Sign in as `operator` with the temporary password printed in the terminal. The development server uses a fresh local PostgreSQL database. No hosted credentials are required.

Stop the development server before running `npm test` and `npm run e2e`. Browser tests use Chrome on Windows. On Linux or macOS install Chromium with `npx playwright install chromium`.
