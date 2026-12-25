# Relay · Dellivery delivery desk

A multilingual NDR agent with a browser-based customer channel, an operator inbox and verified TMS writes. Designed for one five-day pilot. Requires **Node.js 22.13+** with built-in SQLite. Optional PostgreSQL, Gemini and Ollama support. See [hosted setup](docs/hosting.md).

**Start here** · [Discovery](docs/discovery.md) · [Verification](docs/verification.md) · [Sandbox contract](https://d2fx6o52qv8n2b.cloudfront.net/)

## Run the desk

```powershell
npm.cmd ci --ignore-scripts
npm.cmd start
```

Open [the desk](http://127.0.0.1:8787). Default mode uses 36 synthetic cases and a local transport simulator. Data persists between starts. For the complete pilot file, use a fresh data directory and set `DEMO_PACK` to the path of `ndr_events.jsonl` before starting. The data files belong outside the repo.

1. Choose **New simulation**, select an unreachable customer, enable **Lose the first write response**, then open the private **Open chat** link. Each link grants access to one case. Use synthetic data only.
2. Send a day and slot, for example `kal shaam`. If Sunday is rejected, pick an offered ISO date and append `shaam`. Change to `subah` before confirming with `haan`. Inspect the proposal, retry and verified receipt in the timeline.
3. Start an address case. Send `Flat 21, Garden Road, near Metro Gate, PIN 56003` then `560038`. Check that the street and landmark survived. Confirm or correct.
4. **Take over** from the inbox, send a desk reply and verify that the agent stays quiet. **Release** clears any stale proposal. Send STOP from chat to suppress future messages. **Needs desk** includes uncertain writes. **Recheck TMS** reads the shipment first and uses the saved operation key if replay is needed.

## Tests

```powershell
npm.cmd test
npm.cmd run eval -- ../sample_conversations.jsonl
```

Use `npm` on Linux or macOS. Run `npm ci --ignore-scripts` first. The automated tests include embedded PostgreSQL and require no live credentials. The sample harness needs the supplied v1.1 file. Never commit the customer pack. Run the sandbox check on a **fresh disposable tenant** only. It changes five shipments.

```powershell
$tenant = Invoke-RestMethod -Method Post -Uri 'https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants' -ContentType 'application/json' -Body '{"name":"relay-disposable"}'
$env:TMS_API_KEY = $tenant.api_key
$env:ALLOW_SANDBOX_WRITES = 'yes'
npm.cmd run smoke
```

## Live sandbox and judging

Use a separate data directory and sandbox key for the desk. Generate these secrets **once** and keep them in the deployment secret store. Reusing the same DATA_KEY is required to reopen a database. The .env example lists options. Node can load a local file via `node --env-file=.env src/server.js`.

```powershell
$env:OPS_TOKEN = node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"
$env:DATA_KEY = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
$env:DATA_DIR = 'data/live'
$env:ENABLE_EVAL = 'true'
$env:TMS_API_KEY = (Invoke-RestMethod -Method Post -Uri 'https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants' -ContentType 'application/json' -Body '{"name":"relay-desk"}').api_key
npm.cmd start
```

Use the configured OPS_TOKEN in the desk sign-in dialog. With a TMS key the app polls open NDRs page by page and disables simulation controls. The key supplied by the grader always selects its own tenant. The operator view is scoped to the configured tenant. Grader tenants are isolated from it. The operator profile name helps coordinate handoffs within a trusted team sharing the desk token. It is not independent identity verification.

The evaluator flag defaults to false. Set `ENABLE_EVAL=true` on the judging deployment. The two JSON POST routes use the real sandbox even if the desk is running the simulator.

| Route | Request | Response |
|---|---|---|
| `/api/eval/conversations` | `{"awb":"<awb>","tms_api_key":"<key>"}` | `{"conversation_id":"<id>","messages":[{"text":"..."}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"kal shaam"}` | `{"messages":[{"text":"..."}]}` |

Message requests await write and read-back attempts. An empty reply list is normal after opt-out or during manual control. The hooks are intentionally accessible without an ops token. Limit requests at the ingress, disable request-body logging, use a dedicated judging database and switch off the flag after evaluation.

### Deploy

Use a single always-on Node web service or build the included Dockerfile. Mount a persistent volume writable by the container's node user at `/data`. Host behind HTTPS with a request timeout long enough for 429 recovery. Set HOST to `0.0.0.0`, use the platform PORT, inject secrets and check `GET /healthz`. The health check means the process responds. Check the sync indicator separately. Do not use multiple replicas or ephemeral serverless functions. Processes hold per-contact locks and rate windows in memory.

```sh
docker build -t relay-ndr .
docker run --rm -p 127.0.0.1:8787:8787 --env-file .env -e HOST=0.0.0.0 -e DATA_DIR=/data -v relay-data:/data relay-ndr
```

## How it works

```mermaid
flowchart LR
  A[TMS open NDR pages] --> B[Deduplicate by tenant and NDR]
  B --> C[Agent and local intent model]
  C <--> D[Private web chat]
  C --> E[Policy, PIN and date checks]
  E --> F[Customer confirmation]
  F --> G[Durable write intent]
  G --> H[TMS idempotent POST]
  H --> I[Shipment read-back]
  I -->|match| J[Confirm and measure]
  I -->|uncertain| K[Desk review]
  C <--> K
  K <--> D
```

- [Agent](src/agent.js) uses a local [character-trigram nearest-neighbour model](src/understand.js), explicit entity parsers and [reviewable replies](src/words.js). The classifier proposes topics. Only an explicit confirmation can authorize a business action. STOP bypasses confirmation and human mode. Customers receive one acknowledgment before suppression. No LLM prompts, third-party inference, access logs or transcript logging.
- [Transport](src/tms.js) follows next_page, limits each tenant to 29 attempts per rolling minute with a lower ceiling of 20 for scans, honours Retry-After and retries transient errors with jitter. A scan restarts from page one 60 seconds after completion. A moving paginated feed can skip a row until the next scan. Every page is ingested immediately.
- [Storage](src/store.js) seals case snapshots, transcripts, keys and pending operations with AES-GCM. Keyed hashes identify contacts. Phone numbers and original address lines are discarded at ingestion. Corrected addresses remain visible in sensitive chat history for authorised verification. Do not log request bodies, chat URLs or database keys. The generated local demo key is for development only.
- [Rules](brands.json) vary tone, permitted actions and languages. Restart after editing. The restricted Trial brand illustrates denial without altering the supplied pilot brands. Reminder and subsequent handoff delays default to 60 minutes each and are configurable. The web channel records messages as posted, with no carrier delivery receipt.
- [Metrics](src/server.js) count verified reattempt, address and prepaid requests as operational rescues. Verified returns count as resolved. Cost per rescue is `(outbound messages × MESSAGE_INR + cases taken over × TAKEOVER_INR + FIXED_INR) / verified rescues`. Supply costs for the same reporting period. Without configured rates, Insights labels its editable example using ₹0.30 per message and ₹12 per takeover as illustrative. A paid order, avoided return or incremental delivery requires downstream evidence.

## Pilot limits

The local model is small. It can misunderstand unseen paraphrases, mixed intentions or unusual addresses. A human reviews unclear cases. The simulator checks a small set of PIN prefixes while live mode checks the TMS. The web chat is a channel prototype. Voice calling, a production WhatsApp provider, dispatch reversal, individual operator authentication, automatic retention limits and final-mile outcomes are outside this build. Before real use add identity-backed roles, approved retention and deletion, monitoring and merchant escalation procedures.
