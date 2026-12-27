# Decisions

Each locked decision has a test or check that fails the build if it is broken.

| Date | Decision | Why | Guarded by |
|---|---|---|---|
| 2026-12-27 | Backend lives in its own repo, not in ssnhacks_frontend | Agreed in the 27 Dec meeting | n/a |
| 2026-12-28 | Login is Amazon Cognito (email OTP, Essentials plan) + SES. No Firebase | Everything in one AWS account and region; API Gateway checks Cognito tokens itself | `test/decisions.test.ts` login_uses_cognito_not_firebase |
| 2026-12-28 | The API trusts only claims already verified by the API Gateway JWT authorizer. The `x-dev-user` bypass works only with STAGE=local | No login bypass in production | `test/auth.test.ts` |
| 2026-12-28 | Region ap-south-1 (Mumbai), shared AWS account `cop-2.0`. Every resource is named `ssnhacks-*` and tagged | Never touch the other project's resources | review |
| 2026-12-28 | AWS SDK is not bundled. The Lambda Node runtime provides it | Smaller, faster cold starts | `test/decisions.test.ts` aws_sdk_is_not_bundled_into_the_lambda |

## Account state (28 Dec 2026)
- Lambda concurrency in ap-south-1: 1000 (raised from 10, case closed 20 Dec).
- SES production access: requested 28 Dec, pending. Until then: sandbox, 200 emails/day, verified recipients only.
