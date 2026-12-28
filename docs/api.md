# SSN Hacks backend: API list (v2, 28 Dec 2026, built and tested)

This is the reference list promised in the 27 Dec meeting. Paths, fields and rules may change after review.

## Stack

| Part | Choice |
|---|---|
| API | TypeScript + Hono on AWS Lambda (Mumbai, ap-south-1), behind API Gateway HTTP API |
| Login | Amazon Cognito: email and password. A code is emailed only for a new account or a reset |
| Database | DynamoDB |
| Files | Private S3. Uploads and downloads go through short-lived presigned URLs |
| Email | Amazon SES |
| Local testing | DynamoDB Local in Docker, vitest, k6 load tests |

**Roles** are Cognito groups: `participant` (the default), `reviewer`, `volunteer` and `admin`. API Gateway checks every login token before the request reaches the API. The API then checks the caller's role and that they own the record they're touching.

## Overall flow

```
ROUND 1 (about 300 teams)
  sign in -> create team -> submit:
      problem statement + video link* + GitHub repo* + PPT (PDF)* + live URL (optional)
  reviewers score -> scores normalised (z-score per reviewer) -> top 30 picked -> accept/reject emails

ROUND 2 (top 30)
  pick a problem statement -> slot HELD for N minutes -> pay on the college Razorpay link
  -> enter payment ID + upload receipt PDF -> status "subject to verification" (slot stays taken)
  volunteer checks the receipt -> approve (QR ticket emailed) | reject (slot released)
  hold runs out without payment -> slot released automatically

EVENT DAY
  volunteer scans the QR ticket -> check-in marked
```
`*` = mandatory

## Endpoints

### Public
| Method | Path | What it does |
|---|---|---|
| GET | `/health` | Liveness check |
| GET | `/problem-statements` | List of problem statements (domain, title, short brief) |

### Participant (signed in)
| Method | Path | What it does |
|---|---|---|
| GET | `/me` | My profile, team, current status and deadlines |
| POST | `/teams` | Create my team `{ name, members: [{ name, email, phone, college, year }] }`. The caller becomes team lead. One team per account |
| PATCH | `/teams/me` | Edit team details before the round 1 deadline |
| POST | `/submissions/ppt-upload-url` | Get a presigned upload URL. PDF only, max 10 MB |
| PUT | `/submissions/me` | Save or overwrite my submission before the deadline: `{ problemStatementId, videoUrl, repoUrl, pptKey, deployedUrl? }`. Links are checked for format: YouTube or Drive for the video, github.com for the repo |
| GET | `/submissions/me` | See my saved submission |
| GET | `/me/ticket` | My signed QR ticket. Only available once round 2 payment is approved |

### Reviewer (judges: company employees and the tech team)
| Method | Path | What it does |
|---|---|---|
| GET | `/review/assignments` | Submissions assigned to me, with scored/unscored status |
| GET | `/review/submissions/:teamId` | One submission, with a short-lived link to view the PPT |
| PUT | `/review/submissions/:teamId/score` | `{ scores: { criterion: 0-10 }, comment }`. Can be changed until results are frozen |

### Admin (leads)
| Method | Path | What it does |
|---|---|---|
| PUT | `/admin/problem-statements` | Add or edit a problem statement and its round 2 slot count (cannot go below slots taken) |
| GET | `/admin/reviewers` | Reviewers who have signed in at least once |
| GET | `/admin/settings` | Current settings |
| PUT | `/admin/settings` | Deadlines, round open/close, hold window in minutes, fee amount |
| POST | `/admin/review/assign` | Spread submissions across reviewers. Each submission gets at least 2 reviewers so normalising works |
| GET | `/admin/results` | Ranking by normalised score, with raw scores beside it |
| POST | `/admin/results/select` | `{ count: 30 }`. Marks the top teams selected and queues accept/reject emails |
| GET | `/admin/teams` | All teams and statuses, with CSV export |

### Round 2 (selected teams only)
| Method | Path | What it does |
|---|---|---|
| GET | `/round2/problem-statements` | Problem statements with live slots left |
| POST | `/round2/hold` | `{ problemStatementId }` returns `{ holdId, expiresAt, paymentLink }`. One active hold per team. Fails if no slots are left |
| POST | `/round2/late` | `{ problemStatementId, paymentId, receiptKey }`. For a team that paid but lost its slot. Takes a free slot and goes straight to verification, even after booking closes |
| POST | `/round2/receipt` | `{ paymentId, receiptKey }`. The new receipt a volunteer asked for |
| DELETE | `/round2/hold` | Give up my hold early |
| POST | `/round2/receipt-upload-url` | Presigned upload URL for the payment receipt. PDF only |
| POST | `/round2/confirm` | `{ holdId, paymentId, receiptKey }`. Sets status to subject to verification, and the slot stays taken. Accepted until 5 minutes after the timer ends. Rejects a payment ID that has already been used |

### Volunteer: payment checks
| Method | Path | What it does |
|---|---|---|
| GET | `/verify/queue` | Teams waiting for verification, oldest first |
| GET | `/verify/:teamId` | Payment ID, receipt link, text extracted from the PDF, and automatic flags (ID not found in PDF, amount mismatch, PDF looks like a scanned image) |
| POST | `/verify/:teamId/approve` | Status becomes confirmed, and the QR ticket is emailed |
| POST | `/verify/:teamId/request-receipt` | `{ reason }`. The team is emailed for a new receipt and keeps its slot |
| POST | `/verify/:teamId/reject` | `{ reason }`. The slot is released and the team is emailed and can try again |

### Volunteer: event day
| Method | Path | What it does |
|---|---|---|
| POST | `/checkin` | `{ qrToken }` marks the team (or member) present. Scanning the same ticket twice is safe |

## Rules the backend enforces

- **No overselling slots.** A hold and its slot count change together in one DynamoDB transaction, conditional on `taken < capacity`.
- **Holds expire.** A scheduled job runs every minute and releases expired holds. Every new hold request also releases expired holds first.
- **One payment ID, one team.** The payment ID is the key of its own record, written with `attribute_not_exists`, so a second team using the same ID fails.
- **Receipt checks.** Uploads must be PDFs and are checked by their first bytes (`%PDF`), not the file name. The API extracts the PDF's text and looks for the payment ID and amount. A PDF with no text layer is flagged as a probable screenshot. Volunteers make the final call.
- **Deadlines** are checked on the server, not just hidden in the UI.
- **Scores freeze** once round 2 slot booking opens.
- **Rate limits.** Per-user limits on the hold and confirm endpoints, plus API Gateway throttling.
- **Private files.** Files are never public. Download links last 5 minutes.
- **Signed QR tickets.** Each ticket is a signed token (HMAC), so it can't be forged by editing it.

## Open questions

1. **Razorpay receipt.** Do participants actually get a PDF receipt from the college Razorpay link? Simiyon's recent payments came with no attachment. If there's no PDF, we need another proof, such as a UTR/payment ID plus the college's payment export.
2. **Hold window.** Built as one setting (default 10 minutes) covering payment, payment ID and receipt upload. 2-3 minutes is tight for paying, waiting for the receipt email and uploading it; admins can change it in Settings.
3. **Round 1 slots.** Is there a cap per problem statement in round 1, or only in round 2?
4. **Top 30 spread.** Confirmed in the meeting that the top 30 can be skewed toward one problem statement. Does round 2 slot capacity override that?
5. **Ticket scope.** One ticket per team or one per member? Food and other scans are not needed (meeting).
6. **Fee amount**, and whether the college can share its payment records for cross-checking.
