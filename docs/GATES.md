# Reducing the entry queue

[Secure Parking at Bengaluru’s Falcon City mall](https://www.secureparking.co.in/media-center/paytm-payment-bank-partners-with-prestige-group-secure-parking-to-enable-fastag-payments-at-falcon-city-mall-parking-in-bengaluru) describes FASTag parking payments. [APCOA Connect](https://www.apcoaconnect.com/faqs) describes automatic number plate recognition and automatic payments. The useful design question is which work can happen before the vehicle reaches the lane. Parkify moves registration ahead of arrival using a phone and an ordinary scanner. The express flow can use a keyboard-mode QR reader. Phone and laptop cameras are optional.

## Page and role guide

| URL      | Access and purpose                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| /        | Public availability, lot recommendation and estimate                                                                                                      |
| /express | Public, 30-minute pass for plate and vehicle class                                                                                                        |
| /contact | Public support form                                                                                                                                       |
| /login   | Staff sign-in with role-specific landing page                                                                                                             |
| /entry   | Operator, kiosk or admin. Scan a pass, read a plate with the camera or type it                                                                            |
| /exit    | Operator or admin for cash. Kiosk requires exact ticket IDs and supports free exits or verified live UPI                                                  |
| /admin   | Admin bay controls, messages, recent activity and occupancy                                                                                               |
| /records | Records, manager or admin, search by plate, ticket, bay, entry date and status. Only admin can simulate barrier release within five minutes of settlement |
| /reports | Manager or admin, seven IST days of revenue and occupancy, downloadable CSV and PDF                                                                       |

Occupancy counts vehicles present at the end of each day, or at query time today. Revenue uses the settlement date. A stay can contribute to several occupancy snapshots and only one day's revenue.

## Demonstrate the flow

1. Prepare a pass on a phone. Availability stays unchanged. A pass offers no guarantee of space.
2. Sign in at a supervised terminal. Configure a USB QR scanner in keyboard mode with Enter as its suffix. For a laptop demo paste the UUID and press Enter. Check the physical vehicle against the ticket. A copied pass cannot prove vehicle ownership.
3. The server validates expiry and allocates a bay under the same transaction rules as manual entry. Retry the same valid code to recover the active ticket. A settled pass cannot admit another vehicle. Print the separate ticket QR. Select New entry to refocus immediately or allow 30 seconds for automatic reset.
4. Scan the ticket at exit. During grace the kiosk can close the stay. For a paid stay send the driver to a staffed lane for cash confirmation. The server checks the price again. A kiosk clears idle records after 45 seconds.
5. In a local demo, race two scans, close free bays and try an expired pass. Run npm test for repeatable database checks.

## Queue experiment

Run `npx --no-install tsx scripts/queue.ts`. The model sends 80 cars five seconds apart into one queue feeding two available lanes, with 18 seconds per manual vehicle and six seconds per express vehicle. Express arrivals repeat in groups of four. Wait ends when service starts.

| Express share | Peak waiting | 95th percentile wait |
| ------------- | ------------ | -------------------- |
| 0%            | 36           | 296 s                |
| 50%           | 14           | 76 s                 |
| 75%           | 1            | 2 s                  |
| 100%          | 0            | 0 s                  |

These are illustrative assumptions. At 50% adoption the mean service time is 12 seconds, giving two lanes capacity for ten vehicles per minute against twelve arrivals. A queue still grows. The model omits failures, full lots, traffic bursts and lane changes. It measures neither API throughput nor real customer outcomes.

## Before operating at a mall or station

Measure arrival, scan, ticket print and lane-clear times by lane during peak periods. Compare p95 wait, maximum queue, rescans and abandonment against manual operation. Replay those distributions and test gate failures on staging. Validate the shared-IP limits, function budget, database contention and restore time. Use separate device identities and locked-down terminals, presence sensors, a staffed exception lane and documented outage reconciliation. Add verified payment callbacks, reconciliation and a separate departure event before enabling pay-before-exit. Physical release needs an authenticated controller with independent safety interlocks. This deployment only audits a simulated request.
