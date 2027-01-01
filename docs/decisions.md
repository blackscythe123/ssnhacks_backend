# Decisions

Each locked decision has a test or check that fails the build if it is broken.

| Date | Decision | Why | Guarded by |
|---|---|---|---|
| 2026-12-27 | Backend lives in its own repo, not in ssnhacks_frontend | Agreed in the 27 Dec meeting | n/a |
| 2026-12-28 | Login is Amazon Cognito (Essentials plan) + SES. No Firebase | Everything in one AWS account and region; API Gateway checks Cognito tokens itself | `test/decisions.test.ts` login_uses_cognito_not_firebase |
| 2026-12-28 | The API trusts only claims already verified by the API Gateway JWT authorizer. The `x-dev-user` bypass works only with STAGE=local | No login bypass in production | `test/auth.test.ts` |
| 2026-12-28 | Region ap-south-1 (Mumbai), shared AWS account `cop-2.0`. Every resource is named `ssnhacks-*` and tagged | Never touch the other project's resources | review |
| 2026-12-28 | AWS SDK is not bundled. The Lambda Node runtime provides it | Smaller, faster cold starts | `test/decisions.test.ts` aws_sdk_is_not_bundled_into_the_lambda |
| 2026-12-28 | Bulk email goes out in a background Lambda run and never fails the request | 300 emails would not fit in API Gateway's 30 s limit | `test/deploy.test.ts` one_bad_address_does_not_stop_the_rest, k6 email count |
| 2026-12-28 | Sign-in is email and password; a code is emailed only for a new account or a reset | We can't send an email on every sign-in | `test/deploy.test.ts` signing_in_again_never_sends_an_email, `web/e2e/login.spec.ts` |

## Account state (28 Dec 2026)
- Lambda concurrency in ap-south-1: 1000 (raised from 10, case closed 20 Dec).
- SES production access: granted 28 Dec. Emails come from noreply@hacks.ssncc.in.

## Dashboard look

- The dashboard uses Mantine, with our colours and fonts in `web/src/theme.ts`. Light or dark follows the device until someone picks one.
- Every main screen must pass the automatic WCAG AA check in both themes. `web/e2e/event.spec.ts` fails if one does not.
- Publishing round 1 results asks for a second yes, because the emails cannot be taken back.
- Plain black, white and grey. Only status labels have a colour.
- Money, slot and score mistakes the two EGM reviews found are locked in by `web/e2e/safety.spec.ts`.
- After the pay timer ends, the slot is kept 5 more minutes for the receipt. A team that paid but lost its slot sends its payment for any free slot, and is never asked to pay again. Slots are never oversold. Guarded by `test/flow.test.ts`.
- A volunteer can ask for a new receipt. The team keeps its slot until someone approves or rejects it.
- Emails share one black and white design in `src/lib/email-template.ts`, always with a plain text copy. `test/email.test.ts` guards it.
- When two teams change the same slot count at once, AWS cancels one. The API waits a moment and tries again, and never blames the team. Guarded by `test/conflict.test.ts`.
- `pnpm load:live` runs the 300-team event on the deployed system. It refuses once real teams exist, and cleans up only its own accounts. Guarded by `test/live-load.test.ts`.
- Nothing a team does reads the whole table, and a staff page reads it once at most. Expired slots are freed by the one-minute job. Guarded by `test/reads.test.ts`.
- `PHASES=browser pnpm load:live` walks one team through the live pages in real Chrome. `pnpm load:site` loads the public pages.
- Campus Wi-Fi may block ssncc.in sites. Check them from the venue network before the event.
- The pay timer follows the server's clock, so a phone with a wrong clock shows the right time. Guarded by `web/e2e/safety.spec.ts`.
- CloudFormation deploys the live system. `infra/terraform` is a matching copy, not in use. `test/terraform.test.ts` fails if they differ, and `infra/terraform/compare.mjs` compares it with the live system.
- Not built yet: checking a team in by name.
