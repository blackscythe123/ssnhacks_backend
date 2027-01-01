# SSN Hacks platform: handover (28 Dec 2026)

- **Dashboard:** https://hacks-dashboard.ssncc.in (also https://d2j7fejjdzshyk.cloudfront.net)
- **API:** https://zozjph1o2c.execute-api.ap-south-1.amazonaws.com (`/health` is open, everything else needs a login)
- **Code:** https://github.com/blackscythe123/ssnhacks_backend
- **Endpoint list:** [api.md](api.md). **Decisions and the tests that guard them:** [decisions.md](decisions.md)

Test logins are shared privately, never in this public repo.

## What Sai and the team asked for (27 Dec meeting), and where it stands

| Asked for | Status | What we did |
|---|---|---|
| Separate backend repo | Done | This repo. TypeScript, public |
| API list to work from | Done | [api.md](api.md) |
| Round 1: video and GitHub mandatory, simple PPT, live URL optional | Done | Links are checked for format. PPT is PDF only, up to 10 MB |
| Reviewer dashboard for judges | Done | Submissions are spread across reviewers, each scored on 4 criteria |
| Normalised scores, top 30 selected | Done | Normalised per reviewer. The admin picks how many go through |
| Accept and reject emails | Done | Sent when the admin selects teams |
| Round 2: choose a problem statement, slot released if unpaid | Done | The slot is held for 10 minutes. The meeting said 2 to 3; change it in Settings |
| Pay on the fixed college Razorpay link | Built | The real link and fee still have to be entered in Settings |
| Upload the receipt PDF, volunteers verify the payment ID | Done | Text is read from the PDF and mismatches are flagged. A payment ID works for one team only |
| "Subject to verification", then approve or release | Done | Rejecting frees the slot and emails the team |
| QR ticket and volunteer scan on the day | Done | One ticket per team. Scanning twice is safe. No food scans, as agreed |
| Email logistics and OTP (Firebase was suggested) | Changed | AWS Cognito and SES instead, to keep everything in one place |
| Local testing with k6 and emulators | Done | See "Testing" |
| Check whether Razorpay sends a PDF receipt | **Open** | Blocks round 2: without a PDF, teams cannot confirm payment today |
| AWS access for Sai | **Open** | Not created. The account is shared with another project, so access should cover `ssnhacks-*` only |
| Main site linked to the dashboard | **Open** | Not started |

## Roles

Everyone uses the same dashboard. The menu depends on the role.

| Role | Gets |
|---|---|
| Participant (default) | Team, round 1 submission, round 2, ticket |
| Reviewer | Submissions to score |
| Volunteer | Payments to check, check-in scanner |
| Admin | Teams, problem statements, judging and results, settings, plus the reviewer and volunteer pages |

Roles are Cognito groups and are set in AWS for now. After a role changes, sign out and back in.

Sign-in is email and password. A code is emailed only to confirm a new account or reset a password.

## Walk through the whole event

1. **Admin:** add problem statements with slots, then enter the fee and payment link in Settings.
2. **Participant:** register a team and submit round 1.
3. **Reviewers:** sign in once so they can be assigned. **Admin:** assign submissions. **Reviewers:** score them.
4. **Admin:** select the top teams, then open round 2 in Settings.
5. **Participant:** hold a slot, enter the payment ID and upload a receipt PDF.
6. **Volunteer:** approve the payment. **Participant:** the QR ticket appears.
7. **Volunteer:** scan the ticket under Check-in.

## API overview

| Area | Endpoints |
|---|---|
| Participant | `GET /me`, `GET /problem-statements`, `POST /teams`, `PATCH /teams/me`, `POST /submissions/ppt-upload-url`, `GET` and `PUT /submissions/me`, `GET /me/ticket` |
| Round 2 | `GET /round2/problem-statements`, `POST` and `DELETE /round2/hold`, `POST /round2/receipt-upload-url`, `POST /round2/confirm` |
| Reviewer | `GET /review/assignments`, `GET /review/submissions/:teamId`, `PUT /review/submissions/:teamId/score` |
| Volunteer | `GET /verify/queue`, `GET /verify/:teamId`, `POST /verify/:teamId/approve`, `POST /verify/:teamId/reject`, `POST /checkin` |
| Admin | `PUT /admin/problem-statements`, `GET` and `PUT /admin/settings`, `GET /admin/reviewers`, `POST /admin/review/assign`, `GET /admin/results`, `POST /admin/results/select`, `GET /admin/teams` |

Calls need `Authorization: Bearer <Cognito ID token>`.

## What runs where (Mumbai, ap-south-1)

Browser -> CloudFront + S3 (dashboard) -> API Gateway (checks the login) -> Lambda (Hono API) -> DynamoDB, private S3 files, SES email. Cognito holds the accounts. All of it is in one CloudFormation stack, `ssnhacks`. A matching Terraform copy is in `infra/terraform` (see its README before using it). Load test results are in `docs/load-test-report.md`.

**Idle cost:** close to nothing. Every service bills by use and no server stays on. Small storage charges for files, logs and database backups can add up to a few cents.

## Testing

| Check | Result |
|---|---|
| API tests | 50 pass |
| Browser tests | 8 pass (the whole event, plus sign-in) |
| k6, on a laptop: 300 teams, 12 reviewers, 30 teams rushing for slots | 0 failed checks, no slot oversold |
| Live AWS: one team through the whole event | Pass |
| Live AWS: all 29 protected endpoints | Refused when signed out or with a fake token. Participants are refused on all 16 staff endpoints |

**Not tested yet:** load on AWS itself, scanning with a real phone camera, and large 5 to 10 MB decks.

## Still to decide or build

1. Does the college Razorpay link send a PDF receipt? If not, accept a payment ID with a screenshot?
2. Round 1 limits: total teams, and slots per problem statement. Neither exists yet.
3. Teams that pay after their hold runs out need a way to send proof.
4. A reviewer who drops out cannot be replaced yet, so their submissions stay unscored.
5. A page where admins set roles themselves.
6. Authenticator app sign-in for staff.
