# Relay · Delivery NDR Rescue

[**Open the live pilot**](https://relay-ndr-pilot.onrender.com/#scenarios) · [Health check](https://relay-ndr-pilot.onrender.com/healthz) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/walkthrough.md) · [Test evidence](docs/verification.md) · [AI usage log](AI_USAGE_LOG.md)

About 18% of cash-on-delivery orders in the brief miss their first delivery. Each return to origin (RTO) costs the brand ₹150–₹200. Relay turns a non-delivery report (NDR) into a multilingual chat, asks the customer to confirm a specific change and checks what the transport management system (TMS) actually saved.

**The critical case is a lost reply.** If dispatch saved a booking but the network dropped the response, booking again could send a second rider. Relay keeps the original instruction, checks the shipment and gives unresolved cases to the desk.

## Try the lost-response case in three minutes

1. Open [Try scenarios](https://relay-ndr-pilot.onrender.com/#scenarios) and choose **Lost TMS response**. Alternatively, use **New simulation → Unreachable** and enable both **Lose the first write response** and **Fail the first verification read**.
2. In **Open chat**, choose an offered day and an evening slot. Send `subah` (morning). Check that the new proposal says morning and the **Write log** is still empty.
3. Send `haan` (yes). The simulated TMS saves the change, loses its response and fails the first verification read. The desk should show a case for review.
4. Select **Recheck TMS**. Look for one verified instruction in **Write log**. Repeat `haan` and check that there is still only one booking.
5. Send `I wanted evening, not morning`. The desk should see a dispute. **Check status only** lets an operator inspect the booking while dispatch handles the correction.

## Test access

| Who | How to get in | Data and permissions |
|---|---|---|
| Judge or visitor | [Open Relay](https://relay-ndr-pilot.onrender.com/) without a login | An isolated room with 36 synthetic cases. It expires after 30 minutes of inactivity or a restart. |
| Test customer | Select a case and use **Open chat** | The ticket in the link grants access to that case. Use fictional details. |
| Evaluator | Use the [two POST routes](#evaluator-contract) with a disposable sandbox key | Reads and writes the supplied sandbox tenant, separate from preview rooms. |
| Private operator | Use the deployment’s `OPS_TOKEN` where configured | No shared admin password. Keep the token and customer links private. |

Render Free can take a minute to wake. If the first request returns 502, wait for the [health check](https://relay-ndr-pilot.onrender.com/healthz) and reload. The submission branch is [`feature/rescue-pilot`](https://github.com/vishal-cody/Delivery-NDR-Rescue/tree/feature/rescue-pilot).

## Evaluation guide and feature status

| Criterion | What to verify | Implementation or evidence |
|---|---|---|
| M1 · Discovery · 10 | Follow a failed delivery from the manual call queue to dispatch. Check the scope, risks, RTO and reattempt metrics. | [Discovery note](docs/discovery.md) |
| M2 · TMS integration · 15 | Inspect paginated polling, per-key rate limits and retries. Reproduce the lost response above. | [Transport client](src/tms.js) · [Recovery design](ARCHITECTURE.md#write-recovery) |
| M3 · Conversation · 20 | Try unreachable, address, refusal and disputed orders. Change the slot, add a landmark, correct a PIN or request prepaid. Check one reminder, language switching and abuse handling. | [Decision logic](src/agent.js) · [Understanding](src/understand.js) · [Templates](src/words.js) |
| M4 · Write-back · 15 | Compare the conversation, shipment timeline and verified operation. Check the five recorded sandbox outcomes. | [Hosted checks](docs/verification.md) · [Acceptance script](scripts/acceptance.js) |
| M5 · Ops console · 15 | Filter the queue, take over a case and reply as an operator. Inspect contacted, resolved, rescue rate and resolution time in **Insights**. | [Metrics](src/operations.js) · [Operator demo](docs/walkthrough.md) |
| M6 · Safety · 10 | Request a discount or refund, then send `STOP` during takeover. Check suppression and the restricted model vocabulary. | [Privacy boundaries](docs/architecture.md#authority-and-privacy) · [Interpreter](src/interpret.js) |
| Engineering · 15 | Run the [local checks](#verification), inspect CI and compare the deployed revision with the evidence record. | [Hosting](docs/hosting.md) · [GitHub Actions](https://github.com/vishal-cody/Delivery-NDR-Rescue/actions) |

**G1 and G2.** Run the supplied conversations in **Eval lab**. Edit message, operator, model, voice and fixed costs in **Insights** to estimate ₹ per undisputed verified rescue. In **Policies**, change a brand’s tone, languages, permitted actions and advance threshold. [Brand rules](src/policies.js) apply independently by tenant.

**Bonus features.** Try Hindi and Tamil script in chat. Submit an invalid PIN and correct it. The evaluator uses the sandbox serviceability lookup while preview rooms use fixtures. [Talk to AI Agent](https://relay-ndr-pilot.onrender.com/#call) is a browser simulation. It places no outbound telephone calls. Demo UPI moves no money. [Trial constraints](docs/trial.md) explain the ₹0 scope.

## Local setup

Use Node.js 22.13 or newer and npm. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

```sh
git clone --branch feature/rescue-pilot --single-branch https://github.com/vishal-cody/Delivery-NDR-Rescue.git
cd Delivery-NDR-Rescue
npm ci --ignore-scripts
npm run pilot -- --offline
```

Open [local scenarios](http://127.0.0.1:8796/#scenarios). No environment file, API keys or payment account are required. The pilot reads an optional ignored `.env.local`, clears external TMS, database and telephony settings and uses `data/phase2`. The offline flag also skips provider cache reuse. Browser speech services and sample downloads can still require network access.

| Configuration | When to use it |
|---|---|
| [`.env.example`](.env.example) | Reference for optional settings. Keep real values in an ignored local file or host secrets. Never commit the pilot pack, credentials, transcripts or databases. |
| `npm run pilot -- --desk` | Persistent local operator simulation on port 8796. |
| `npm start` | Standard server on [port 8787](http://127.0.0.1:8787) using shell variables. To load an existing local file explicitly, run `node --env-file=.env.local src/server.js` instead. |
| `DATA_DIR` and `DEMO_PACK` | Use a fresh data directory and an external path to `ndr_events.jsonl` for the full simulator cohort. |
| `TMS_API_KEY`, `OPS_TOKEN`, `DATA_KEY`, `DATABASE_URL` | Private polling, operator access, encryption and PostgreSQL. Follow the [hosting guide](docs/hosting.md) before connecting a shared service. |

**Voice check.** English is the default. Under **Audio & privacy options**, choose **Check English input** to test with silence. Compatible browsers load about 46 MB on first use. Wait for **Listening**. Select **Only use on-device recognition** to prevent browser speech service fallback, or **Use text instead**. See [voice checks](docs/voice.md).

## Evaluator contract


The base URL is `https://relay-ndr-pilot.onrender.com`. The grading service has `ENABLE_EVAL=true`. This flag is off by default locally. Send JSON with `Content-Type: application/json`.

| POST path | Body | Response |
|---|---|---|
| `/api/eval/conversations` | `{"awb":"<awb>","tms_api_key":"<sandbox key>"}` | `{"conversation_id":"<id>","messages":[{"text":"…"}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"kal shaam"}` | `{"messages":[{"text":"…"}]}` |

The first request looks up the open NDR by AWB. The second waits for any write and verification attempts. A failed verification routes to review. An empty message array can mean the contact has opted out, the desk owns the thread or a duplicate confirmation required no response. Grader conversations stay separate from public rooms. Pass only disposable sandbox credentials to a deployment you control.

## Verification

```sh
npm run build
npm test
npm run challenge
npm run holdout
npm run eval -- ../sample_conversations.jsonl
npm run cohort -- ../ndr_events.jsonl
```

The last two commands expect files from the [pilot pack v1.1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) one directory above the repository. Adjust the paths if needed.

| Check | Recorded result | Interpretation |
|---|---|---|
| Automated suite | 163 passed | Includes provider and microphone doubles. |
| Supplied outcome replay | 300/300 across 130 unique sequences | Repeated examples limit how much this says about unseen customers. |
| Additional challenges | 60/60 | Authored regression cases. |
| Indirect-language probe | 7/16 offline | Unfamiliar phrasing remains a weakness. See [misses and conditions](docs/verification.md). |
| Duplicate ingestion | 2,000 events replayed twice → 2,000 threads | Checks deduplication. |

A **verified rescue** means a matching TMS reattempt, address change or prepaid request. The dashboard divides these by contacted shipments. A confirmed return counts as resolved. Only downstream delivery scans and a comparable control cohort can establish actual RTO savings.

## Walkthrough and release

Use the [walkthrough](docs/walkthrough.md) for the wrong-reschedule role-play, [architecture trade-offs](ARCHITECTURE.md#trade-offs) for design questions and [discovery metrics](docs/discovery.md) for week one. Check the [submission checklist](docs/submission.md) before judging. Render hosts the API and reminder loop. [Optional Vercel setup](docs/vercel.md) covers the frontend proxy. A sleeping free instance can delay reminders.
