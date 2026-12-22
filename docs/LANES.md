# Running a gate demonstration

Open [entry](https://parkify-iiit.netlify.app/entry) and [exit](https://parkify-iiit.netlify.app/exit) on separate devices. Use operator accounts for a staffed demo. A staff login protects the finite supply of bays. Public Express passes are optional advance registrations. They cannot replace the issued parking ticket.

## Entry

1. Grant camera permission. Use Detect vehicle type with the full vehicle in view, then center the plate in the guide and select Capture plate. Tesseract runs locally. Only the registration text and vehicle class go to the API. The camera needs HTTPS or localhost. Glare, two-line plates and motion can reduce accuracy.
2. Correct any OCR mistakes or type the plate. Choose the vehicle class and review the displayed rate. A number plate alone cannot reliably distinguish a car from a three-wheeler. Staff confirm the class.
3. Assign the bay, then select Print ticket and choose the printer. The QR contains the stay UUID. Use New entry immediately or wait 30 seconds. A browser print dialog can pause the timer. To recover a lost printout, use operator lookup by registration and print the active ticket.
4. Seven days is the ticket validity and cap window. The system keeps the bay occupied on overstay. The next started hour after seven days starts the next capped window. Previous tariff versions remain pinned.

[View a ticket issued in a local test](ticket.png). Expand **Ticket ID for manual lookup** if a scanner is unavailable.

## Exit

Scan the ticket QR with the camera, a USB reader that types Enter, or enter the reference. Staff can look up a plate. Confirm a zero-fee exit during grace. For a paid stay use cash or UPI. For an immediate paid demo run npm run dev and look up DL01ZZ0001 in the disposable inventory. Only local development seeds backdated tickets.

| Mode             | Confirmation                                             | Ledger                                       |
| ---------------- | -------------------------------------------------------- | -------------------------------------------- |
| Cash             | Staff confirms receipt after collecting money            | Server-priced amount                         |
| Demo UPI or card | Staff selects Simulate successful payment                | Demo flag and zero received                  |
| Live UPI         | Server checks the captured payment against the issued QR | Unique Razorpay payment ID and quoted amount |

A demo QR contains plain demonstration text. It cannot initiate a transfer. Settling a demo still closes the stay and releases a real database bay. Only the success response animates the barrier. Viewing the receipt later cannot replay the animation. There is no attached physical controller.

## Client handover

With both keys absent the app uses demo UPI. With either key present simulation is disabled. Keep keys out of source control. For live deployment activate [Razorpay QR Codes](https://razorpay.com/docs/api/qr-codes/create/) and configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in production Netlify Functions, then redeploy. The integration requires live keys. Do not enable live collection until merchant acceptance testing, account permissions, fees and reconciliation are agreed.

The backend creates a fixed-amount, single-use QR with a five-minute quote. It polls [payments for that QR](https://razorpay.com/docs/api/qr-codes/fetch-payments/) while checkout is open. A stay lock prevents concurrent cash settlement. After interruption scan the ticket and select UPI again to resume verification. Never collect twice. An expired QR can be retired after provider confirmation that it closed unpaid. Uncertain states require reconciliation. There is no unattended webhook consumer, refund automation or real barrier integration. Test these operational procedures before commercial use.
