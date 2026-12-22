# Parkify

[Live demo](https://parkify-iiit.netlify.app/)

Parkify manages vehicle entry, parking and checkout across multiple gates. Drivers can check availability by vehicle class, estimate the cost of a stay and prepare a QR pass in advance.

## How it works

1. At entry, staff scan the pass or confirm the plate and vehicle class using the camera or manual input.
2. The server checks current capacity and assigns a bay in a PostgreSQL transaction. The driver receives a printable QR ticket.
3. At exit, staff scan the ticket and review the fee. Settlement releases the bay and displays a simulated barrier opening.

Managers review occupancy and revenue, export weekly reports and manage attendants. Public maps omit registration numbers. The demo simulates digital payments and has no physical gate controller.

## Local development

Use Node.js 24 and run `npm ci` followed by `npm run dev`. Open http://127.0.0.1:5173 and use the temporary credentials printed by the development server. The local PostgreSQL database is disposable.
