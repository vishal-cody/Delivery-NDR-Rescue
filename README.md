# Relay · Delivery NDR Rescue

[Hosted pilot](https://relay-ndr-pilot.onrender.com) · [Judge walkthrough](docs/walkthrough.md) · [Discovery](docs/discovery.md) · [Architecture](docs/architecture.md) · [Verification](docs/verification.md) · [Release checklist](docs/submission.md)

Relay helps Dellivery’s NDR team resolve failed cash-on-delivery attempts before a courier returns the parcel. The customer can choose another delivery slot, fix an address, request a prepaid link or confirm a return in English, Hinglish, Hindi or Tamil. Operators can take over, inspect the exact instruction saved in the transport management system (TMS) and investigate disputed bookings.

The working branch is [`feature/rescue-pilot`](https://github.com/vishal-cody/Delivery-NDR-Rescue/tree/feature/rescue-pilot). Public visitors get isolated simulations with 36 synthetic cases. Rooms expire after 30 minutes of inactivity or a restart. The grading routes use the actual [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) with each grader’s own key.

**Try the browser demo** — Open [Talk to AI Agent](https://relay-ndr-pilot.onrender.com/#call) or [Try scenarios](https://relay-ndr-pilot.onrender.com/#scenarios). To check which revision is running, compare the [health response](https://relay-ndr-pilot.onrender.com/healthz) with the first 12 characters of the feature branch commit.

## Rehearse the ₹0 build

**No telephone dialing or new Gemini or ElevenLabs requests.** The [Twilio assessment and read-only checklist](docs/trial.md) explain the India trial restrictions. Relay uses local interpretation and browser speech. An existing matching cached result may be reused until it expires.

In a fresh copy of the source, run `npm ci --ignore-scripts` once. Then run `npm run pilot` and open [Talk to AI Agent](http://127.0.0.1:8796/#call) or [Try scenarios](http://127.0.0.1:8796/#scenarios). On Windows use `npm.cmd` if needed. No payment account or phone number is required.

**Try a correction.** Choose Hinglish and allow the microphone after reading the notice. Say “Kal shaam,” then “Nahi, parso subah.” Check the revised day and window before saying “Haan, confirm kar do.” Open **View in desk** to inspect the single verified instruction. Sundays are excluded. Use the keypad to choose another available date if needed.

New calls start in English. Open **Audio & privacy options → Check English input** to test with silence and keep the microphone off. Compatible browsers load about 46 MB of English recognition files from Relay on first use. Wait for **Listening** before speaking. For other languages or if the local model is unavailable, browser recognition may send audio to a speech service. Select **Only use on-device recognition** to prevent that fallback. Use fictional details only. **Use text instead** skips the microphone. The `--offline` option disables provider cache reuse. See the [voice guide and manual checks](docs/voice.md).

| Start here | What to verify |
|---|---|
| **Talk to AI Agent** | Try hands-free conversation, corrections, language switching or an interruption. In **Advance payment required**, simulate a failure and a successful retry. A fresh confirmation still precedes booking. |
| **Disputed refusal** | Send the Hinglish example. Copilot separates the refusal scan from the customer’s report that the rider lacked change. It keeps the desired evening and flags the case for independent review. |
| **Second failure & retry** | Nila Home locks scheduling after two failed attempts. Fail a demo UPI payment, retry, unlock the calendar and confirm once. Check the timeline for one verified reattempt. |
| **When work finishes** | Try an indirect request. Review an available cached suggestion or choose the window when asked. The customer still confirms the exact proposal. |
| **Multilingual reminder** | Choose **Simulate no reply** to skip the wait. Answer the browser reminder using a microphone or text, or mark it unanswered and inspect desk review. **Try keypad** is an alternative. |
| **Lost TMS response** | Confirm a booking, then reconcile. The first verification fails on purpose. The saved operation key survives the retry. |

Change thresholds, language, tone and exceptions in **Policies**. Use **New simulation** to compare attempts 1–3 on the same brand. **Insights** reports simulated conversions, discrepancies, verified actions and editable cost assumptions. The [evidence](docs/verification.md) includes the unfamiliar multilingual probe and its misses.

## Try the hardest failure first

1. Select **New simulation → Unreachable**. Enable **Lose the first write response** and **Fail the first verification read**. Open the private **Open chat** link.
2. Choose an offered date, then an evening slot. Type `subah` to change it to morning. Check the read-back before confirming with `haan`. No instruction is sent before confirmation.
3. Both simulated failures leave the case in review. **Recheck TMS** reads the saved instruction first. Inspect the single verified entry in **Write log**.
4. Say `I wanted evening, not morning` after the booking. Use **Check status only** to see what dispatch has. A disputed booking goes to a person. The agent cannot create another run to correct it.
5. In a new untouched case, **Try voice** plays the reminder flow with a keypad. **Eval lab** runs the official sample replay or 60 additional challenges. **Insights** separates verified actions from delivery outcomes and lets you edit unit costs.

## Run locally

Use Node.js 22.13 or newer. The built-in SQLite driver can emit an experimental warning on Node 22.

```sh
git clone --branch feature/rescue-pilot --single-branch https://github.com/vishal-cody/Delivery-NDR-Rescue.git
cd Delivery-NDR-Rescue
npm ci --ignore-scripts
npm start
```

Open [localhost](http://127.0.0.1:8787). The standard server uses environment variables provided by the shell and a persistent SQLite simulator. Set `DEMO_PACK` to an external `ndr_events.jsonl` path and `DATA_DIR` to a fresh directory to open the full pilot cohort. Keep the raw pack, secrets, transcripts and databases out of Git.

The rehearsal command reads ignored `.env.local`, clears any ambient TMS, telephony and hosted database configuration, and uses `data/phase2`. It defaults to private judging rooms. Add `-- --desk` for a persistent loopback operator simulation. See [provider controls](docs/hosting.md#provider-controls) before enabling paid requests.

## Run checks

```sh
npm run build
npm test
npm run challenge
npm run holdout
npm run trial:check
npm run eval -- ../sample_conversations.jsonl
npm run cohort -- ../ndr_events.jsonl
```

The build checks 18 browser assets without dependencies. The automated tests use provider and microphone doubles. They exercise HTTP hooks, turn taking, confirmation, retries, privacy, multilingual turns, callback safety, policy isolation, checkout races and embedded PostgreSQL. CI also restarts the Docker image against PostgreSQL 16. The last two commands read files from the [v1.1 pilot archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip). The hosted lab checks the archive digest before extracting the sample conversations. See the [verification record](docs/verification.md) for evidence and limitations.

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
  B --> C[Local language and policy checks]
  C -. Approved vocabulary .-> J[Cached suggestion or local clarification]
  J -. Validated categories .-> C
  C <--> D[Private web chat]
  C --> K{Booking permitted?}
  K -->|Demo checkout required| L[Separate simulated ledger]
  L -->|Success or authorised exemption| K
  K -->|Yes| E[Customer confirmation and durable key]
  E --> F[TMS write and shipment read]
  F --> G[Verified receipt or human review]
  G --> H[Ops queue and timeline]
  H --> D
  C --> I[One reminder or voice simulation]
  I --> H
  C --> M[Copilot compares reports]
  M --> H
```

| Component | Behaviour |
|---|---|
| [Transport](src/tms.js) | Follows `next_page`. Limits each key to 29 attempts per rolling minute, with background work capped at 20. Retries transient failures with jitter, respects `Retry-After` and preserves the operation key. |
| [Orchestrator](src/agent.js) | Serialises turns by contact, checks the India delivery calendar and PIN serviceability, replaces edited proposals and requires explicit confirmation. STOP blocks immediately. Abuse closes politely. |
| [Language model](src/understand.js) | A local character-trigram classifier and multilingual parsers propose actions. Templates keep promises bounded. [Cached Gemini or same-host Ollama suggestions](src/interpret.js) use only approved vocabulary and cannot author a TMS write. |
| [Privacy and recovery](src/store.js) | Encrypts stored case records and credentials. The operator desk retains the conversation for handling. Logs and model inputs exclude raw chats, phone numbers and addresses. PostgreSQL supports a single active writer. |
| [Brand policy](src/policies.js) | Versioned rules per brand and tenant. COD stays available by default. Advance policies can start at failure one, two or three. |
| [Payment simulation](src/payments.js) | Ticket-scoped simulated payments have their own encrypted history. They never write a payment state to transport. A successful retry still needs delivery confirmation. |
| [Ops copilot](src/copilot.js) | Shows the courier record, possible cause, open questions and reasons for review. A model-only explanation cannot create a courier discrepancy. |
| [Browser calls](src/calls.js) | Speech, text and keypad use the same desk and booking checks. Server-generated prompts use a cached clip when available and fall back to browser speech. The existing keypad reminder remains available. |
| [Reporting](src/operations.js) | Rescue rate is verified reattempts, address changes or prepaid requests divided by contacted shipments. Returns count as resolved. Disputes stay visible. Costs include messages, desk time, model requests, voice attempts and fixed costs. |

## Hosting and limits

[Render and sandbox setup](docs/hosting.md) covers private polling, persistence, zero-spend controls and external acceptance. [Vercel](docs/vercel.md) can serve only the frontend and forward API traffic to Render. The free Render service sleeps when idle. Wake it before a demo. Production reminders require always-on compute and durable storage.

This pilot cannot prove a courier delivered a parcel or a payment settled. The web chat has no WhatsApp delivery receipt. Production use needs approved channels, identity-backed roles, a retention policy, bilingual review, dispatch escalation procedures and a controlled cohort with final courier scans. See the [AI use disclosure](AI_USAGE_LOG.md).
