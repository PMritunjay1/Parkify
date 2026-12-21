# Camera gates and verification

The homepage shows category-specific live counts and a map derived from the same repeatable-read database snapshot. A lot has a physical total across all categories and an independently stated available capacity for the selected class. Closed bays remain visible on the category map.

Entry and Exit buttons open their gate with the camera requested. The gate requires an authorized staff or kiosk session to allocate bays or settle tickets. The camera-start preference survives the login redirect. Permission denial leaves manual entry usable.

At entry, use Detect vehicle type with the full vehicle in view, then Capture plate with the registration centered in the horizontal guide. MobileNet runs on-device using the bundled pretrained ImageNet model and Tesseract provides plate OCR. The image classifier maps recognizable motorcycle, car, larger vehicle and rickshaw labels to the supported categories. It can abstain when the prediction is uncertain. In particular, the three-wheeler category needs supervised confirmation because ImageNet is a general-purpose dataset. The operator confirms the category and registration before allocation. No image is uploaded.

Express is a temporary advance pass. Continue at entry gate transfers the pass into the authenticated admission form using same-tab session storage. A full parking ticket with bay, tariff and printable QR is generated at admission, and that QR is scanned at exit.

A staff email confirmation link redirects to Remember me and approval waiting on the browser that opened it. The 24-hour continuation cookie is Secure and HttpOnly, its digest is stored in PostgreSQL, and successful activation consumes it. Normal staff access requires the approved account. If the continuation expires or is already used, sign in with the original password.

Test coverage includes snapshot consistency, continuation authorization before and after approval, token consumption, gate deep links, synthetic camera classification and OCR, QR scanning, replay protection, permission failure and manual checkout. The image model is loaded only when requested. Commercial deployment requires a labelled local vehicle dataset and representative physical-camera testing.
