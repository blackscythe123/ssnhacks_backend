# Load test report, 1 January 2027

The whole event, run with k6 against the deployed system over the internet, from one computer. Throwaway accounts were used and removed afterwards.

## Final full run

| Measure | Result |
|---|---|
| Accounts signed in | 329 (300 teams, 29 staff), 60 a second, all succeeded |
| Sign-in time | P95 0.19 s, slowest 0.30 s (P99 not recorded) |
| Checks | 8,760 passed, 0 failed |
| API requests | 7,548, of which 5,741 in the busiest minute |
| Slot rush | 150 teams racing for 150 slots, none oversold |
| Emails | 450 sent, 450 delivered to the Amazon test mailbox |

API response time, measured by API Gateway, so without the visitor's own internet delay:

| P50 | P90 | P95 | P99 |
|---|---|---|---|
| 0.02 s | 0.05 s | 0.08 s | 0.66 s |

Measured from the test computer, internet delay included:

| Step | P95 | Slowest |
|---|---|---|
| Register and submit (300 teams, five with 8 MB files) | 0.46 s | 4.44 s |
| Everyone opens the dashboard (300 teams, five waves) | 0.08 s | 0.43 s |
| Judging (12 reviewers) | 0.07 s | 2.44 s |
| Slots, payment, approval and check-in | 0.33 s | 1.23 s |

## What failed on the way, and the fix

| Run | Failures | Cause | Guarded by |
|---|---|---|---|
| 1 | 2 refused requests | Two teams changed the same slot count at once, and the wrong reason was shown | `test/conflict.test.ts` |
| 2 | 102 server errors | Every team request read the whole table | `test/reads.test.ts` |
| 3 | 0 | | |

The browser test also showed that the pay timer used the phone's clock. It now uses the server's (`web/e2e/safety.spec.ts`).

## Other live tests

- One team through every page in real Chrome, on a simulated phone with slow mobile data: 14 of 14 steps passed, including the camera scan (from a picture of the ticket).
- 300 visitors loading the site from a GitHub machine: 3,600 checks, 0 failed.

## Cost

About USD 0.25 for three full runs and two browser runs, worked out from AWS usage and Mumbai list prices. It is an estimate, not a bill.

| Item | Used | USD |
|---|---|---|
| Emails | 1,084 | 0.11 to 0.16 |
| Database | 375,372 reads, 17,044 writes | 0.07 |
| API Gateway | 21,442 requests | 0.02 |
| Lambda | 22,608 runs, 745 GB-seconds | 0.01 |

Sign-ins are free up to 10,000 different people a month, shared by the whole AWS account. Each full run uses 329 of them, and deleting the accounts does not give them back.

## Not tested

- Real phones, and the venue Wi-Fi. Some campus Wi-Fi cut connections to ssncc.in sites.
- A real payment.
- 300 people on 300 different connections.

## Run it again

`pnpm load:live` (needs AWS access; refuses to run once real teams exist), `PHASES=browser pnpm load:live`, `pnpm load:site`.
