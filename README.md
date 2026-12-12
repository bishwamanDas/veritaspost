# VeritasPost

**Live App:** https://veritaspost.vercel.app  
**API Health:** https://api-production-985ec962.up.railway.app/health  
**Demo Logins:** `approver@veritaspost.demo` / `DemoPass123!` (Approver) · `creator@veritaspost.demo` / `DemoPass123!` (Creator)

## Overview

VeritasPost is an AI content studio for social publishing with a hard rule at its center: a post may only be published when every factual claim in its copy can be traced back to a verified brand fact sheet.

A creator picks a brand, writes a topic, and selects target platforms. A LangGraph pipeline drafts the caption, hashtags, and call to action, then audits every claim against the brand record. Unsupported offers, prices, metrics, certifications, and prohibited phrases are flagged before a human ever sees the publish button. An approver reviews the audit, requests changes, or approves the post. Approved posts enter a BullMQ queue and are published by a worker process through a mock Meta provider that simulates real platform responses, retries, and failures.

The result is a complete loop: generate, ground, review, approve, publish, and prove delivery with a stored receipt.

## Architecture

```mermaid
flowchart LR
    Browser["Browser"] --> BFF["Next.js BFF<br/>apps/web"]
    BFF -->|"server-side fetch<br/>cookie forwarded"| API["Fastify API<br/>apps/api"]
    API --> Postgres[("PostgreSQL")]
    API --> Redis[("Redis")]
    API -->|"publish job"| Queue["BullMQ queue"]
    Queue --> Worker["BullMQ worker<br/>apps/worker"]
    Worker --> MockMeta["Mock Meta provider"]
    Worker --> Postgres
    API --> Graph["LangGraph pipeline<br/>generate, validate, auto-fix"]
    Graph --> LLM["LLM provider<br/>Gemini, OpenAI, Groq, OpenRouter"]
```

The browser never talks to the API directly. The Next.js app runs a server-side backend-for-frontend layer that forwards the session cookie to the Fastify API. This keeps the API base URL and internal networking details off the client, and it avoids third-party cookie problems because the browser only ever talks to the web origin.

The API owns authentication, brand records, post lifecycle, claim audits, and enqueueing publish jobs. Postgres is the system of record for users, brands, posts, and publish receipts. Redis carries the BullMQ queue and its retry state. The worker is a separate process: it consumes jobs, re-checks the publish guard, calls the publishing provider, and writes a receipt. The content pipeline lives inside the API process and runs as a small LangGraph state machine.

Publishing currently targets a mock Meta provider. It returns Meta-shaped identifiers (`mock_fb_...`, `mock_ig_...`) and permalinks under `mock.meta.local`, and it can simulate a one-time rate limit failure or permanent failure. Swapping in a real Meta integration means implementing the same provider boundary, not rewriting the queue or the lifecycle.

## Tech stack

| Layer | Choice |
| --- | --- |
| Web app | Next.js 14 (App Router), React, TypeScript |
| API | Fastify 4, TypeScript |
| Database | PostgreSQL 16 via Prisma 6 |
| Queue | Redis 7 with BullMQ |
| AI pipeline | LangGraph with a provider-agnostic LLM port |
| Validation | Zod schemas shared between client and server |
| Auth | bcryptjs password hashing (cost 12), signed JWT in an HttpOnly cookie |
| Shared types | `@veritaspost/shared` package with schemas, enums, claim scanning, and lifecycle guards |
| Tests | Vitest (Node environment) |

## Monorepo layout

```text
.
|-- apps/
|   |-- api/            Fastify API, Prisma schema, LangGraph pipeline, auth
|   |-- web/            Next.js 14 app and BFF routes
|   `-- worker/         BullMQ worker and mock Meta provider
|-- packages/
|   `-- shared/         Zod schemas, enums, claim scanner, publish guards
|-- tests/              Vitest suites for shared logic, guards, provider, pipeline
|-- docker-compose.yml  postgres, redis, api, worker, web
|-- vitest.config.ts    aliases @veritaspost/shared to the shared source entry
`-- README.md
```

The shared package is imported by path alias in tests and by package name in the apps, so the API, web, and worker all enforce identical schemas and lifecycle rules.

## Roles and permissions

| Capability | CREATOR | APPROVER | ADMIN |
| --- | --- | --- | --- |
| Sign in and view brands | Yes | Yes | Yes |
| Create and edit brands | Yes | Yes | Yes |
| Generate and regenerate posts | Yes | Yes | Yes |
| Submit a post for approval | Yes | Yes | Yes |
| Approve or reject a pending post | No | Yes | Yes |
| Publish an approved post | No | Yes | Yes |
| View claim audits and receipts | Yes | Yes | Yes |

Role checks run on the server for every protected route. Hiding a button in the web app is a convenience, never the enforcement mechanism: an approve or publish request from a creator account is rejected by the API even if it is crafted by hand.

## Brand fact sheet

Every brand carries a fact sheet. Generation and validation read only this record, so the quality of the grounding is exactly the quality of what the brand team verified.

```json
{
  "name": "Lumière Skin",
  "description": "Gentle skincare for busy mornings.",
  "verifiedProducts": ["Vitamin C Serum 30ml - $49"],
  "verifiedOffers": ["Launch offer: $49 (was $65)", "Free shipping over $35"],
  "verifiedMetrics": ["12,000+ happy customers"],
  "verifiedCertifications": ["Cruelty-free certified", "Dermatologist tested"],
  "prohibitedPhrases": ["miracle", "100% guaranteed"]
}
```

When marketing wants a new claim published, the claim is added here first and audited like any other fact. Copy that invents a price, discount, metric, or certification passes generation as a draft, but it cannot be approved or published until the audit is clean.

## Claim validation

Claim checking runs in two layers, and a post is only clean when both layers pass.

### Deterministic scan

A synchronous scanner checks copy against the brand fact sheet without any model call. It flags:

- Percentage discounts such as `50% off` that do not appear in a verified offer.
- Money amounts such as `$199` that match no verified product price or offer.
- Guarantee language such as `100% guaranteed`, plus any phrase on the brand prohibited list (for example `miracle`).
- Clinical and certification claims such as `clinically proven` unless a matching verified certification exists.
- Numeric metrics and customer counts that are absent from the verified metrics list.
- Shipping offers whose threshold (for example `Free shipping over $35`) is not a verified offer.

Each hit carries a phrase, a human-readable reason, a severity (`BLOCKING` or a softer warning level), a suggested fix, and a source identifying which rule fired. Money and discount hits that cannot be grounded are blocking: they stop approval and publishing.

### LLM grounded pass

The LangGraph pipeline also asks the configured model to validate the draft against the same fact sheet. The model returns verified claims (each matched to a fact-sheet field) and flagged claims with reasons. The pipeline merges the deterministic hits with the model flags into one audit, so a model miss cannot hide a regex hit and a regex miss cannot hide a model finding.

The audit stored on the post has this shape:

```json
{
  "isGrounded": false,
  "summary": "Two unsupported claims need attention.",
  "verifiedClaims": [
    { "claim": "Vitamin C Serum", "matchedFact": "verifiedProducts" }
  ],
  "flaggedClaims": [
    {
      "phrase": "50% off",
      "reason": "Discount is not present in the verified offers.",
      "severity": "BLOCKING",
      "suggestion": "Use only verified offer wording.",
      "source": "deterministic"
    }
  ]
}
```

### Auto-fix loop

When auto-fix is enabled and the first audit contains unsupported claims, the pipeline runs one bounded repair pass: it regenerates the copy with the flagged claims supplied as feedback, then re-validates the new draft end to end. The pipeline never loops more than once, and the regenerated draft must pass both layers before the post reports clean. With auto-fix disabled, the flagged draft is returned as-is with `hasUnsupportedClaims` set, so a creator can fix it by hand.

Regeneration uses the same pipeline with the previous caption and the current flagged claims supplied as feedback, producing a new revision rather than silently mutating approved copy.

## Idempotency

Publishing can be clicked twice, retried by the queue, or redelivered after a worker restart. Three layers make each (post, platform, revision) publish happen at most once:

1. **Publish guard.** The API evaluates the post state before enqueueing. Only `APPROVED` posts with a clean audit may publish, and the guard rejects everything else with a coded error.
2. **Deterministic job identity.** Each publish computes an idempotency key as the SHA-256 hex digest of `postId:PLATFORM:rev<revision>:<scheduledFor or immediate>`. The BullMQ job ID is `pub_<sha256hex>`, which contains no colons and is stable across retries, so BullMQ deduplicates a repeat enqueue instead of creating a second job.
3. **Receipt uniqueness.** A successful publish writes a receipt keyed uniquely by post, platform, and revision. Before processing, the worker resolves a decision: an existing receipt yields `skip-duplicate-receipt`, a missing or unpublishable post yields `fail-unrecoverable` (no retry), and only a clean approved post with no receipt yields `process`.

The worker also re-checks claim state at processing time. If a post was edited after approval, its revision changed and its status was reset, so the stale job fails instead of publishing outdated copy.

## Publishing flow

Publishing is asynchronous end to end. The HTTP request that starts it returns quickly; delivery happens in the worker.

1. An approver chooses a platform (and an optional schedule) for an `APPROVED`, clean post and confirms publish.
2. The API evaluates the publish guard, computes the idempotency key and BullMQ job ID, and enqueues the job on Redis.
3. The worker picks up the job, loads the post and its audit, and resolves its decision.
4. A duplicate receipt short-circuits to `skip-duplicate-receipt`. A missing, unapproved, or newly flagged post short-circuits to `fail-unrecoverable` with a reason, and BullMQ does not retry it into a second publish.
5. A clean job calls the provider. The mock Meta provider sleeps briefly to mimic network latency, then either throws a simulated rate limit error or returns an external post ID and permalink.
6. Transient provider errors retry through BullMQ attempts. The `FAIL_ONCE` simulator fails attempt zero and succeeds on the next attempt, which is how the retry path is exercised in the demo.
7. On success the worker writes the receipt: platform, external ID, permalink, revision, and a snapshot of the exact payload that was sent.
8. The web app polls the post and receipts endpoints, so the dashboard, receipt drawer, and calendar converge on the stored state without any client-side bookkeeping.

Because the receipt stores the payload snapshot, a published post can always be audited against exactly what left the system, including the claims that were approved at that revision.

## Approval state machine

| From | Action | To | Rule |
| --- | --- | --- | --- |
| DRAFT or REJECTED | Submit | PENDING_APPROVAL | Creator action |
| PENDING_APPROVAL | Approve | APPROVED | Requires a clean claim audit |
| PENDING_APPROVAL | Reject | REJECTED | Approver action, comment optional |
| APPROVED | Manual edit | PENDING_APPROVAL | Automatic reset, revision increments |
| DRAFT | Direct approve | rejected | Approval requires the pending state |
| APPROVED | Publish | stays APPROVED | Blocked when claims are unsupported |

The manual-edit reset is the safety property of the workflow: editing an approved post bumps its revision, flips it back to `PENDING_APPROVAL`, and records that an approval reset occurred. The edited copy must be reviewed and approved again before it can publish, and any publish job created for the earlier revision can no longer pass the worker guard.

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> PENDING_APPROVAL: submit
    REJECTED --> PENDING_APPROVAL: submit
    PENDING_APPROVAL --> APPROVED: approve clean audit
    PENDING_APPROVAL --> REJECTED: reject
    APPROVED --> PENDING_APPROVAL: manual edit
    APPROVED --> [*]: publish with receipt
```

## Getting started

### Docker (recommended)

```bash
docker compose up --build
```

This builds the API, worker, and web images, starts Postgres and Redis, waits for their health checks, runs Prisma migrations and the seed inside the API container, and starts every service.

- Web app: http://localhost:3000
- API health: http://localhost:4000/health

Sign in with a demo account from the credentials table below.

### Local development

```bash
npm install
cp .env.example .env
docker compose up postgres redis
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

`docker compose up postgres redis` runs only the infrastructure locally while the apps run on your machine via `npm run dev`. The seed creates the demo users, the demo brand, and sample posts for the dashboard.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Postgres connection string for Prisma |
| `REDIS_URL` | Yes | Redis connection string for BullMQ |
| `JWT_SECRET` | Yes | Signing secret for session tokens, at least 32 characters |
| `PORT` | No | API port, defaults to 4000 in Docker |
| `NODE_ENV` | No | `production` enables secure cookie attributes |
| `AI_PROVIDER` | Yes for generation | One of `gemini`, `openai`, `groq`, `openrouter` |
| `GEMINI_API_KEY` | When provider is Gemini | Gemini API key |
| `OPENAI_API_KEY` | When provider is OpenAI | OpenAI API key |
| `GROQ_API_KEY` | When provider is Groq | Groq API key |
| `OPENROUTER_API_KEY` | When provider is OpenRouter | OpenRouter API key |
| `OPENROUTER_MODEL` | No | Overrides the default OpenRouter model |
| `WEB_ORIGIN` | Yes in production | Allowed CORS origin for the web app |
| `API_INTERNAL_URL` | Yes for web | Server-side API base URL used by the Next.js BFF |

## AI providers

Set `AI_PROVIDER` and the matching key. Generation resolves configuration purely from the environment and fails fast with a named missing variable when a key is absent, so a misconfigured deploy returns a clear 503 instead of silently producing fake copy.

```bash
# Gemini (default model gemini-3.5-flash-lite)
AI_PROVIDER=gemini
GEMINI_API_KEY=your-key

# OpenAI
AI_PROVIDER=openai
OPENAI_API_KEY=your-key

# Groq
AI_PROVIDER=groq
GROQ_API_KEY=your-key

# OpenRouter, optionally pinning a model
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your-key
OPENROUTER_MODEL=openai/gpt-4o-mini
```

## Deploying

### Railway (API, worker, Postgres, Redis)

1. Create a Railway project and add a PostgreSQL service and a Redis service.
2. Create two services from this repository using `apps/api/Dockerfile` and `apps/worker/Dockerfile`, with the repository root as the build context.
3. On the API service, set the start command to run migrations and seeding, then start the server:

   ```bash
   npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma && npx prisma db seed --schema=apps/api/prisma/schema.prisma && node apps/api/dist/server.js
   ```

   The worker service uses its image default command.
4. Wire networking with Railway private URLs: set `DATABASE_URL` from the Postgres service and `REDIS_URL` from the Redis service. Private hostnames resolve inside the project network. Note that `family: 0` is an `ioredis` connection option used by the API and worker Redis clients — it does not belong in `DATABASE_URL`.
5. Set `JWT_SECRET` (32+ characters), `AI_PROVIDER`, the provider key, `NODE_ENV=production`, and `WEB_ORIGIN` to the deployed web URL on the API and worker services.

### Vercel (web)

1. Create a Vercel project from this repository and set the project root directory to `apps/web` so Vercel builds only the Next.js app.
2. Enable **Include files outside the root directory** in the project settings. The web app imports the compiled `@veritaspost/shared` package from the monorepo root, so Vercel must be allowed to read files outside `apps/web`.
3. Set the build command so the shared package is built first, then the web app:

   ```bash
   cd ../.. && npm run build -w @veritaspost/shared && npm run build -w @veritaspost/web
   ```

4. Set `API_INTERNAL_URL` to the public URL of the Railway API service, and keep `NODE_ENV=production`.
5. Set the same `JWT_SECRET` value used by the Railway API, so tokens issued by the API validate consistently through the BFF.

The BFF pattern is what makes this split work: the browser authenticates against the Vercel origin and only carries first-party cookies for that origin, while server-side route handlers forward requests to the API on Railway. There are no cross-site cookies, no exposed API URL in client code, and no CORS preflight surprises in the browser.

## API summary

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /health` | Public | Service health |
| `POST /api/v1/auth/login` | Public | Sign in, sets the session cookie |
| `POST /api/v1/auth/logout` | Session | Clear the session cookie |
| `GET /api/v1/auth/me` | Session | Current user |
| `GET /api/v1/brands` | Session | List brands |
| `POST /api/v1/brands` | Session | Create a brand with its fact sheet |
| `PUT /api/v1/brands/:id` | Session | Update a brand fact sheet |
| `POST /api/v1/posts/generate` | Session | Run the LangGraph content pipeline for a topic |
| `GET /api/v1/posts` | Session | List posts with filters |
| `GET /api/v1/posts/:id` | Session | Post detail, versions, approval history, and jobs |
| `PUT /api/v1/posts/:id` | Session | Edit a post (resets approval when manual) |
| `POST /api/v1/posts/:id/regenerate` | Session | Regenerate copy with feedback |
| `POST /api/v1/posts/:id/auto-fix` | Session | Run bounded auto-fix pass for flagged claims |
| `POST /api/v1/posts/:id/submit` | Session | Move DRAFT or REJECTED to PENDING_APPROVAL |
| `POST /api/v1/posts/:id/approve` | Approver | Approve a clean pending post |
| `POST /api/v1/posts/:id/reject` | Approver | Reject a pending post |
| `POST /api/v1/posts/:id/publish` | Approver | Enqueue an idempotent BullMQ publish job |
| `GET /api/v1/jobs` | Session | List publish jobs and receipts |
| `GET /api/v1/jobs/:id` | Session | Publish job detail, attempt logs, and receipt |
| `POST /api/v1/jobs/:id/retry` | Approver | Retry a failed publish job |
| `GET /api/v1/dashboard/summary` | Session | KPI counts, status breakdown, and recent jobs |

## Demo credentials

Seeded on `npm run db:seed` and on Docker startup:

| Email | Password | Role |
| --- | --- | --- |
| `approver@veritaspost.demo` | `DemoPass123!` | APPROVER |
| `creator@veritaspost.demo` | `DemoPass123!` | CREATOR |

The seeded brand is Lumière Skin, with verified products, offers, metrics, and certifications already on its fact sheet, plus seeded posts so the dashboard KPIs and calendar have data on first load.

## Testing

```bash
npm test
```

The Vitest suite runs in a Node environment and covers the parts of the system where a regression becomes a false public claim:

- `tests/claims.test.ts` — deterministic claim scanning: unverified discounts, unsupported prices, prohibited phrases, guarantee and clinical claims, and clean grounded copy.
- `tests/state-machine.test.ts` — the publish guard, submit/approve/reject predicates, the manual-edit approval reset, and allowed transitions.
- `tests/idempotency.test.ts` — idempotency key shape and stability, BullMQ job IDs, worker duplicate and unrecoverable decisions, and mock provider failure modes.
- `tests/schemas-auth.test.ts` — Zod schema defaults and rejections, JWT sign/verify round trip, role checks, password hashing, and AI provider configuration resolution.
- `tests/graph.test.ts` — the content pipeline with a scripted fake LLM: clean pass-through, flagged output with auto-fix off, and the one-pass auto-fix regeneration loop.

No test calls a real model or a real social API: provider behavior is exercised against the mock, and LLM behavior against a scripted fake that implements the same port as production providers.

## Demo script (about three minutes)

1. Open http://localhost:3000 and sign in as `approver@veritaspost.demo` with `DemoPass123!`. Land on the dashboard and point at the seeded KPI cards: total posts, pending approvals, published count, and blocked claims.
2. Open the calendar briefly to show seeded posts placed across the month, then go to the studio.
3. Pick the Lumière Skin brand and enter a topic that tempts a discount claim, such as the spring launch of the Vitamin C Serum. Generate for Facebook and Instagram.
4. The audit panel flags the invented discount and any guarantee language as blocking, with the exact phrases highlighted and the verified fact sheet beside them. Note that the verified $49 launch price passes untouched.
5. Turn on auto-fix unsupported claims and regenerate. The pipeline rewrites the copy once, the re-audit comes back clean and grounded, and the flagged phrases are gone.
6. Submit the post for approval. It moves to the approvals queue as `PENDING_APPROVAL`.
7. As the approver, open the review screen, confirm the audit is clean, and approve. The post moves to `APPROVED`.
8. Open publish options, choose the `FAIL_ONCE` simulator for Facebook, and publish. The first attempt is rate limited by the mock provider.
9. Watch the dashboard and post status: the queue retries, the second attempt succeeds, and a receipt with a `mock_fb_` external ID and permalink appears in the receipt drawer.
10. Click publish again for the same platform and revision. Nothing new is sent: the deterministic job ID and the existing receipt deduplicate it, and the worker records a skip.
11. Finish on the calendar: the published post is now placed on its scheduled slot, closing the loop from brief to receipt.

## Troubleshooting

**The API container exits immediately.** Check that `DATABASE_URL` points at the compose Postgres service and that the health check passed before the API started. The API start command runs migrations before serving, so a database that is still initializing shows up as a migration connection error in the first seconds of the log.

**Generation returns 503.** The configured `AI_PROVIDER` is missing its key, or the provider variable is unset entirely. The error names the missing variable. Set the key from the provider examples above and restart the API service.

**A post will not approve.** Approval requires a clean audit. Open the post detail and read the flagged claims: either remove the unsupported wording, add the fact to the brand fact sheet after verification, or regenerate with auto-fix enabled.

**A publish button click did nothing visible.** If the post already has a receipt for that platform and revision, the duplicate was intentionally deduplicated. Open the receipt drawer to see the original delivery instead of expecting a second one.

**Port already in use.** Stop the conflicting local service (a local Postgres on 5432 or Redis on 6379 is the usual culprit) or run only the containers you need with `docker compose up postgres redis`.

## Security notes

- Passwords are hashed with bcryptjs at cost 12, and verification is constant-shape: a wrong password returns the same failure as an unknown account path at login.
- Session JWTs travel in an HttpOnly, SameSite cookie that gains the `Secure` attribute in production, and the web app only ever sees its own origin through the BFF.
- The API applies security headers and rate limiting, validates every request body with strict Zod schemas from the shared package, and parameterizes all database access through Prisma queries.
- Secrets come only from environment variables. `JWT_SECRET` must be at least 32 characters and must match between the Vercel web project and the Railway API.
- When no AI provider is configured, generation fails with a 503 and a named missing variable. The app never fabricates AI output to hide a configuration error.
- Publish paths re-check server-side state in both the API guard and the worker decision, so client-side button state is never the only line of defense.

VeritasPost stops a claim before it becomes a post, stops a duplicate before it becomes a second publish, and keeps the receipt that proves both.
