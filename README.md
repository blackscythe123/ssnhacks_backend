# ssnhacks_backend

API for the SSN Hacks 2027 platform: registration, round 1 submissions, judging, round 2 slot booking with payment proof, volunteer verification and event-day check-in.

- **Endpoint list:** [docs/api.md](docs/api.md)
- **Decisions:** [docs/decisions.md](docs/decisions.md)

**Stack:** TypeScript, Hono on AWS Lambda (ap-south-1), API Gateway HTTP API, Cognito, DynamoDB, S3, SES.

## Run locally

```bash
pnpm install
cp .env.example .env        # local settings
pnpm db:up                  # DynamoDB Local on :8000 (needs Docker Desktop running)
pnpm dev                    # API on http://localhost:3000
```

Locally there is no API Gateway, so you sign in with a header (only when `STAGE=local` and `DEV_AUTH=1`):

```bash
curl -H "x-dev-user: user-1|me@example.com|participant" localhost:3000/me
```

## Dashboard

The web dashboard for participants, reviewers, volunteers and organisers lives in [web/](web/).

```bash
pnpm --filter ssnhacks-dashboard dev   # http://localhost:5173, talks to the API on :3000
```

Without Cognito settings it shows a local sign-in picker (participant, reviewer, volunteer, admin). With `VITE_COGNITO_CLIENT_ID` set it uses emailed one-time codes.

## Checks

```bash
pnpm typecheck && pnpm test && pnpm build     # API (tests need DynamoDB Local running)
pnpm --filter ssnhacks-dashboard build          # dashboard
cd web && npx playwright test                    # the whole event through the dashboard in Chromium
```

CI runs the same three on every push and pull request.

## Load test

`pnpm load` runs the whole event at real size with k6 against a fresh local table: 300 teams, 12 reviewers, 30 teams rushing for slots. Any unexpected response fails it. Needs k6 on the PATH (or `K6_BIN`) and DynamoDB Local.

## Deploy

```bash
AWS_PROFILE=... pnpm run deploy                             # API, login, storage and dashboard
AWS_PROFILE=... EMAIL_FROM=team@example.org EMAIL_IDENTITY=example.org pnpm run deploy   # with email on
AWS_PROFILE=... node web/e2e/live-smoke.mjs                 # walks the live system; only runs while it has no data
```

Verify the sender (an address or a domain) in SES before setting `EMAIL_FROM`. Keep passing it on later deploys. Sign-in is email and password; a code is emailed only to confirm a new account or reset a password. Give staff their role by adding them to the `reviewer`, `volunteer` or `admin` group in the Cognito user pool.
