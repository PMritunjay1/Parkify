# Staff access and operations

Open [staff login](https://parkify-iiit.netlify.app/login). Existing admin and operator usernames still work. The role is read from the staff account at each request.

| Display name | Internal role | Scope                                                                                                                                              |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Super admin  | admin         | Approve or reject managers, suspend or restore them, manage bays, inbox, all gate actions, records and reports                                     |
| Manager      | manager       | Review verified attendant applications, suspend and restore attendants, inspect vehicles, search records, resolve gate requests and review reports |
| Attendant    | operator      | Manual or scanned entry, ticket reprint, fee lookup, cash confirmation, assisted checkout, demo settlement                                         |
| Records      | records       | Search and sort historical records without gate or payment authority                                                                               |
| Kiosk        | kiosk         | Restricted terminal with exact ticket lookup and no cash collection                                                                                |

Records is a read-only human role for audits. Kiosk is a terminal identity. Neither role can be selected at signup. Keep super admin provisioning outside the website. Lost-ticket penalties and barrier exceptions require a super admin.

## Verification and approval

1. In the hosted site, choose Sign up, enter an email and a password of at least 12 characters, then choose Manager or Attendant. Leave the tab open.
2. The API stores a salted scrypt hash and two independent proof digests. [Netlify Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/plans-and-pricing/) sends a confirmation link. Registration must be open with email auto-confirmation off. Parkify sends a random Identity password, keeping staff passwords separate. Identity roles and tokens cannot authorize gate operations.
3. Open the confirmation link. The function validates the token with Identity, reads the confirmed email and checks the application binding. Only verified applications appear in team review. The confirmation page redirects to the Remember me form automatically. A short-lived HttpOnly cookie resumes approval in that browser.
4. A supervisor opens Managers in Administration or Attendants under Weekly reports and selects Refresh team. Confirm employment independently of email possession. Approve or reject the request. A database function checks the supervisor's current role. Each active manager needs a unique seat numbered 1 or 2. This also protects concurrent approvals. Suspend a manager to free a seat.
5. The open tab checks every ten seconds and automatically receives a staff session after approval. The verification continuation is single-use and expires after 24 hours. If closed, sign in with the email and original password after approval. The footer shows the signed-in role. The team list displays an email or a staff username and the approval or suspension status. No passwords are saved in browser storage.

Default sessions end after 30 minutes idle or eight hours absolute, with a session cookie. Each account retains up to five recent sessions. Automatic polling does not extend idle time. Remember me is for private devices only and extends these limits to 12 hours idle and seven days absolute. Suspending access revokes sessions. Reactivation requires a new login. Rejected, abandoned or expired registrations can require administrator cleanup in both Identity and the application table before a new application. Never delete an active staff record to clear an application.

## Live map and reports

The three diagrams are an illustrative mall layout inspired by the entry, drop-off and exit separation in [Phoenix Mills site plans](https://www.thephoenixmills.com/InvestorFiles/a10899e9-4223-48a4-9c66-fa06f2a392ca.pdf#page=68). Locations correspond to the Parkify sample inventory. There is no physical mall or sensor connection.

Public map queries select only bay code, lot, category and availability flags. Manager and admin inventory queries additionally select active plates and entry times. Hover, focus or tap a bay to inspect it. A visible map refreshes every 30 seconds. Gate activity refreshes every 15 seconds. Hidden pages pause polling.

Week ending selects seven IST calendar days. Filtering, sorting and exports share the same visible rows. The report excludes simulated payments from revenue. The PDF library, camera OCR and gate bundle load on demand. Local automated tests mock Identity delivery. Keep staging and live email lists separate.
