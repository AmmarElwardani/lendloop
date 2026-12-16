# LendLoop

**Borrow what you need. Lend what you don't.** A small tool-lending app for a community: members list tools, request them for a date range, and owners approve, decline and mark them returned. Two n8n workflows handle notifications and overdue reminders.

Built with Next.js 16 (App Router), Clerk, Convex, n8n and TypeScript.

- **Public page:** the brand and a read-only tool list (name and category only).
- **Members:** list tools, browse by category and availability, request dates, and manage My listings, My requests and Incoming.
- **Admins:** remove any listing, see all loans, and mark members as Trusted Lenders.
- **Automation activity:** each loan shows its latest notification or reminder.

Message delivery is **mocked**: the "send" nodes build the message and record it in the n8n execution instead of emailing anyone.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js UI] -- sign in --> C[Clerk]
  B -- queries and mutations + Clerk JWT --> X[(Convex<br/>data, roles, business rules)]
  X -- "1. signed POST: loan event" --> N[n8n]
  N -- "2. signed GET: /overdue-loans" --> X
  N -- "2. signed POST: /reminder-status" --> X
  N -. on failure .-> E[Error handler workflow]
```

| Part | Responsibility |
|---|---|
| **Next.js** | UI only. `proxy.ts` redirects signed-out visitors, which is convenience and not security |
| **Clerk** | Sign-in. Issues the JWT that Convex verifies |
| **Convex** | Source of truth: data, roles, every permission check, and the HTTP endpoints n8n calls |
| **n8n** | Message wording, delivery and the daily schedule. Holds no business rules |

**Workflow 1, loan notification** (`n8n/loan-notification.json`): a loan is created or changes status → Convex sends a signed webhook → n8n verifies it and notifies the right person. New and cancelled requests go to the owner; approved, declined and returned go to the borrower.

**Workflow 2, overdue reminders** (`n8n/overdue-reminders.json`): daily at 08:00 UTC → n8n fetches overdue loans → reminds each borrower → writes the result back to Convex.

**Error handler** (`n8n/error-handler.json`): runs when either workflow fails and records the workflow, node, message and a link to the failed run.

## Local setup

You need Node 24, Docker, and free Clerk, Convex and ngrok accounts. ngrok is needed because Convex runs in the cloud and has to reach n8n on your machine.

**1. Install**

```bash
npm install
cp .env.example .env.local
```

**2. Clerk**

1. Create an application and copy its publishable and secret keys into `.env.local`.
2. Activate the **Convex integration** in the Clerk dashboard. Copy the Frontend API URL it shows.
3. Under **Sessions → Customize session token**, add these claims. Without them, members have no name or email and can't be notified:

```json
{ "email": "{{user.primary_email_address}}", "name": "{{user.full_name}}" }
```

**3. Convex**

```bash
npx convex dev
```

This creates a deployment and writes its URL to `.env.local`. The first push fails until the Clerk domain is set, so in a second terminal run:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
```

**4. Secrets**

Run `openssl rand -hex 32` three times and create `.env.n8n`:

```bash
N8N_ENCRYPTION_KEY=<first value>
N8N_WEBHOOK_SECRET=<second value>
CONVEX_HTTP_SECRET=<third value>
CONVEX_SITE_URL=https://<deployment>.convex.site
```

`CONVEX_SITE_URL` ends in `.convex.site`, not `.convex.cloud`. Give Convex the same two HMAC secrets:

```bash
npx convex env set N8N_WEBHOOK_SECRET <second value>
npx convex env set CONVEX_HTTP_SECRET <third value>
```

**5. n8n**

```bash
docker compose up -d
docker compose logs -f n8n   # wait for "Editor is now accessible", then Ctrl+C
```

Open http://localhost:5678 and create the owner account. Then import and publish the workflows:

```bash
docker compose exec n8n n8n import:workflow --separate --input=/home/node/workflows
docker compose exec n8n n8n publish:workflow --id=lendloopErrors01
docker compose exec n8n n8n publish:workflow --id=lendloopNotify01
docker compose exec n8n n8n publish:workflow --id=lendloopOverdue1
```

No n8n credentials are needed: the workflows read the secrets from the container's environment.

**6. Tunnel**

```bash
ngrok http 5678
npx convex env set N8N_WEBHOOK_URL https://<your-ngrok-domain>/webhook/lendloop-loan-event
```

**7. Run**

```bash
npm run dev    # http://localhost:3000, with `npx convex dev` still running
npm test
```

**8. Make yourself an admin** (after signing in once)

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

### Try the workflows

- **Notification:** list a tool with one account and request it with another. The loan card shows "Notification sent", and the run appears under Executions in n8n.
- **Reminder:** the app refuses past dates, so create an overdue loan with the command below. It needs one listed tool and a second user. Then open "LendLoop - Overdue reminders" in n8n and click **Execute workflow**. Run it twice: the second run finds nothing to send.

```bash
npx convex run reminders:seedOverdue '{"daysAgo":2}'
```

- **Rejected request:** this returns 401, shows as a failed run and triggers the error handler.

```bash
curl -i -X POST http://localhost:5678/webhook/lendloop-loan-event \
  -H "Content-Type: application/json" -d '{"event":"forged"}'
```

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex deployment URL (public) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk browser key (public) |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server key (**secret**) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose JWTs Convex trusts |
| `N8N_WEBHOOK_URL` | Convex | Where loan events are sent |
| `N8N_WEBHOOK_SECRET` | Convex and `.env.n8n` | HMAC key, Convex → n8n (**secret**) |
| `CONVEX_HTTP_SECRET` | Convex and `.env.n8n` | HMAC key, n8n → Convex (**secret**) |
| `CONVEX_SITE_URL` | `.env.n8n` | Base URL of the Convex HTTP endpoints |
| `N8N_ENCRYPTION_KEY` | `.env.n8n` | Encrypts credentials stored in n8n (**secret**) |

Env files are gitignored, and the workflow JSON contains only `$env` references.

## Roles and permissions

All rules are enforced inside Convex functions. Identity comes from the verified JWT, never from an argument, so calling the API directly gains nothing.

| Action | Signed out | Member | Admin |
|---|:-:|:-:|:-:|
| See tool names and categories | ✅ | ✅ | ✅ |
| Browse the full catalogue, list a tool, request a loan | – | ✅ | ✅ |
| Edit a listing | – | own | own |
| Remove a listing | – | own | **any** |
| Approve, decline, mark returned | – | own tools | own tools |
| Cancel a pending request | – | own | own |
| View loans | – | own | **all** |
| Mark Trusted Lenders | – | – | ✅ |

New users are always members. Roles live in the Convex `users` table and change only through `users:setRole`, an internal function that the browser can't call.

Approval re-checks for overlapping loans in the same transaction that approves. Convex transactions are serializable, so two simultaneous approvals can't double-book a tool.

## Integration security

**Signatures in both directions.** Each request carries `X-LendLoop-Timestamp` and `X-LendLoop-Signature: sha256=<hex>`, an HMAC-SHA256 of `timestamp.rawBody`. The receiver checks the raw bytes before parsing and compares in constant time. The GET has no body, so it signs `GET /overdue-loans` instead.

**Replay window.** Timestamps more than 5 minutes off are rejected. A replay inside the window is harmless because of the idempotency keys.

**One secret per direction.** A leaked key can't forge traffic the other way.

**Idempotency.**

| Event | Key |
|---|---|
| Notification | `notify:<loanId>:<status>` |
| Reminder | `reminder:<loanId>:<YYYY-MM-DD>` |

Convex upserts one `automationEvents` row per key and never downgrades a `sent` row. If n8n repeats a write-back after a timeout, it gets `duplicate` and no new row. A second scheduled run on the same day gets an empty list. n8n also remembers sent keys for 7 days, which covers "message sent, but the write-back failed".

**Retries and failures.**

| Failure | What happens |
|---|---|
| Convex can't reach n8n | 3 attempts (immediately, after 30 s, after 2 min), then recorded as `failed`. The loan shows the failure; the reason stays in Convex |
| n8n can't reach Convex | 3 tries, 5 s apart, then the run fails and the error handler runs |
| Bad signature | 401. In n8n the run is also marked failed and the error handler runs; in Convex it is logged |

The error handler lives in n8n, so it can't report that n8n itself is down. Convex records that case.

## Data minimization

| Recipient | Receives | Deliberately left out |
|---|---|---|
| Public page | Tool name, category | IDs, owner, description, availability |
| Other members | Names, tool details, availability | Emails, who has borrowed a tool |
| Admin page | Names, roles, all loans | Emails |
| n8n notification | The recipient's name and email, tool name, dates, status, loan ID | The other person's details, descriptions, user IDs |
| n8n reminder | The borrower's name and email, tool name, due date, days overdue, loan ID | Owner details, descriptions |
| Error handler alert | Workflow, node, error message, link to the run | Request bodies, names, emails |

Return validators on the Convex functions enforce these shapes, so an extra field causes an error instead of a leak. n8n does keep recent execution data, which includes recipient emails; see the production notes.

## Trade-offs

- **Convex schedules the webhook inside the mutation.** A notification goes out only if the change is saved, and a slow n8n never blocks the user.
- **n8n pulls overdue loans instead of Convex pushing them.** The schedule and wording can change in n8n without a deploy.
- **Secrets are read through `$env` in n8n Code nodes.** It is simple and keeps them out of the JSON, but anyone who can edit workflows can read them.
- **Delivery is at least once, not exactly once.** n8n's own memory of sent keys is best effort, and manual test runs don't save it.
- **Dates are UTC calendar days.** "Overdue" can be a few hours off for distant timezones.
- **Lists are capped** (200 rows for most, 100 reminders per run) instead of paginated.

## What I'd change for production

- **Delivery:** a real email provider with templates, bounce handling, unsubscribe, and the idempotency key passed along.
- **n8n hosting:** managed n8n, or queue mode with Postgres, behind a stable domain instead of a tunnel. Restrict who can edit workflows.
- **Secrets:** a secrets manager, and rotation that accepts the old and new key during a changeover.
- **Abuse:** rate limits on both the webhook and the Convex endpoints. Alerts need batching too, because every forged request raises one today.
- **Monitoring:** error tracking, plus an alert when events end up `failed` or when the daily run doesn't happen. A scheduled job should re-send failed notifications.
- **Privacy:** short retention for n8n execution data, and account deletion and export for GDPR.
- **Access:** an audit log of admin actions, and roles managed through an admin screen.
- **Scale and dates:** pagination, and due dates in the community's timezone.
- **Operations:** separate staging and production deployments, CI for types, lint and tests, and tested backups. Remove `seedOverdue`, which is for demos only.

## Tests

`npm test` runs 17 tests against an in-memory Convex backend. They cover who can do what, overlapping approvals, signatures (tampered, stale, wrong key), payload contents, and idempotent write-backs.
