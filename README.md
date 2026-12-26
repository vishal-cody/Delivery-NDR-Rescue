# Relay · Delivery NDR Rescue

[Open the live desk](https://relay-ndr-pilot.onrender.com) · [Four-minute demo](docs/walkthrough.md) · [Discovery](docs/discovery.md) · [Verification](docs/verification.md) · [Manual Vercel setup](docs/vercel.md)

Relay helps Dellivery’s NDR team resolve failed cash-on-delivery attempts before a courier returns the parcel. The customer can choose another delivery slot, fix an address, request a prepaid link or confirm a return in English, Hinglish, Hindi or Tamil. Operators can take over, inspect the exact instruction saved in the transport management system (TMS) and investigate disputed bookings.

The release is on [`feature/rescue-pilot`](https://github.com/vishal-cody/Delivery-NDR-Rescue/tree/feature/rescue-pilot). The public desk opens a private simulation with 36 synthetic cases. It needs no login. Public rooms expire after 30 minutes of inactivity or a restart. The grading routes use the actual [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) and the key supplied per tenant.

## Try the hardest failure first

1. Select **New simulation → Unreachable**. Enable **Lose the first write response** and **Fail the first verification read**. Open the private **Open chat** link.
2. Choose an offered date, then an evening slot. Type `subah` to change it to morning. Check the read-back before confirming with `haan`. No instruction is sent before confirmation.
3. Both simulated failures leave the case in review. **Recheck TMS** reads the saved instruction first. Inspect the single verified entry in **Write log**.
4. Say `I wanted evening, not morning` after the booking. Use **Check status only** to see what dispatch has. A disputed booking goes to a person. The agent cannot create another run to correct it.
5. In a new untouched case, **Try voice** plays the reminder flow with a keypad. **Eval lab** runs the official sample replay or 50 additional challenges. **Insights** separates verified actions from delivery outcomes and lets you edit unit costs.

## Run locally

Use Node.js 22.13 or newer. The built-in SQLite driver can emit an experimental warning on Node 22.

```sh
git clone --branch feature/rescue-pilot --single-branch https://github.com/vishal-cody/Delivery-NDR-Rescue.git
cd Delivery-NDR-Rescue
npm ci --ignore-scripts
npm start
```

Open [localhost](http://127.0.0.1:8787). On Windows use `npm.cmd` if PowerShell blocks npm scripts. Local mode uses a persistent SQLite simulator. Set `DEMO_PACK` to an external `ndr_events.jsonl` path and `DATA_DIR` to a fresh directory to open the full pilot cohort. Keep the raw pack, secrets, transcripts and databases out of Git.

## Run checks

```sh
npm run build
npm test
npm run challenge
npm run eval -- ../sample_conversations.jsonl
npm run cohort -- ../ndr_events.jsonl
```

The build checks seven browser assets with no dependencies. The test suite exercises HTTP hooks, confirmation, rate limiting, failures after commit, privacy controls, multilingual turns, callbacks, isolation and embedded PostgreSQL. CI also restarts the production Docker image against PostgreSQL 16. The last two commands read files from the [v1.1 pilot archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip). The hosted lab checks the archive digest before extracting the sample conversations. See the [verification record](docs/verification.md) for evidence and limitations.

## Evaluator contract

The base URL is `https://relay-ndr-pilot.onrender.com`. The grading service has `ENABLE_EVAL=true`. This flag is off by default locally. Send JSON with `Content-Type: application/json`.

| POST path | Body | Response |
|---|---|---|
| `/api/eval/conversations` | `{"awb":"<awb>","tms_api_key":"<sandbox key>"}` | `{"conversation_id":"<id>","messages":[{"text":"…"}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"kal shaam"}` | `{"messages":[{"text":"…"}]}` |

The first request looks up the open NDR by AWB. The second waits for any write and verification attempts. A failed verification routes to review. An empty message array can mean the contact has opted out, the desk owns the thread or a duplicate confirmation required no response. Grader conversations stay separate from public rooms. Pass only disposable sandbox credentials to a deployment you control.

## How the pilot works

```mermaid
flowchart LR
  A[Open NDR pages or evaluator lookup] --> B[Deduplicate by tenant and NDR]
  B --> C[Intent classifier and policy checks]
  C <--> D[Private web chat]
  C --> E[Confirmed instruction and durable key]
  E --> F[TMS write and shipment read]
  F --> G[Verified receipt or human review]
  G --> H[Ops queue and timeline]
  H --> D
  C --> I[One reminder or consented test call]
  I --> H
```

| Component | Behaviour |
|---|---|
| [Transport](src/tms.js) | Follows `next_page`. Limits each key to 29 attempts per rolling minute, with background work capped at 20. Retries transient failures with jitter, respects `Retry-After` and preserves the operation key. |
| [Orchestrator](src/agent.js) | Serialises turns by contact, checks the India delivery calendar and PIN serviceability, replaces edited proposals and requires explicit confirmation. STOP blocks immediately. Abuse closes politely. |
| [Language model](src/understand.js) | A local character-trigram classifier and multilingual parsers propose actions. Templates keep promises bounded. Optional [Gemini or Ollama suggestions](src/interpret.js) receive only approved vocabulary and cannot author a TMS write. |
| [Privacy and recovery](src/store.js) | Encrypts stored case records and credentials. The operator desk retains the conversation for handling. Logs and model inputs exclude raw chats, phone numbers and addresses. PostgreSQL supports a single active writer. |
| [Brand policy](brands.json) | Tone, language and action permissions have per-brand defaults and tenant-scoped edits in **Policies**. |
| [Reporting](src/operations.js) | Rescue rate is verified reattempts, address changes or prepaid requests divided by contacted shipments. Returns count as resolved. Disputes stay visible. Costs include messages, desk time, model requests, voice attempts and fixed costs. |

## Hosting and limits

[Render and sandbox setup](docs/hosting.md) covers private polling, persistence, voice consent, provider options and external acceptance. [Vercel](docs/vercel.md) can serve only the frontend and forward API traffic to Render. The free Render service sleeps when idle. Wake it before a demo. Production reminders require always-on compute and durable storage.

This pilot cannot prove a courier delivered a parcel or a payment settled. The web chat has no WhatsApp delivery receipt. Production use needs approved channels, identity-backed roles, a retention policy, bilingual review, dispatch escalation procedures and a controlled cohort with final courier scans. See the [AI use disclosure](AI_USAGE_LOG.md).
