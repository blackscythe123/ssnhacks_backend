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
