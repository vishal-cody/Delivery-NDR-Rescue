# <img src="public/mark.svg" width="32" height="32" alt=""> Relay · Dellivery NDR Rescue

**A multilingual AI agent for failed cash-on-delivery orders.** Relay asks the customer what went wrong in a WhatsApp-style web chat, confirms the fix and writes it back to Dellivery’s transport system. The operations team can follow every conversation and take over when needed.

[**Try the live demo · No login**](https://relay-ndr-pilot.onrender.com/#scenarios) · [Four-minute walkthrough](docs/walkthrough.md) · [Architecture](ARCHITECTURE.md) · [AI and voice](#how-relay-uses-gemini-elevenlabs-and-twilio) · [Run locally](#local-setup) · [Evaluator API](#evaluator-contract) · [Evaluation checklist](#evaluation-checklist)

## The problem at Dellivery

Dellivery ships for 2,000 D2C brands. About **18% of cash-on-delivery orders fail on the first attempt**. The 40-person Gurugram desk calls customers from a spreadsheet and reaches about **35%** of them, often after the courier has marked the parcel for return. Each return to origin (RTO) costs the brand **₹150–₹200** in freight.

For the five-day pilot, we focused on the window between a non-delivery report (NDR) and the next courier run. Dellivery wants to contact each eligible customer within **30 minutes of the failed attempt** and give the courier one accurate instruction.

### A customer marked “refused” still wants the parcel

> **Courier report** · Delivery refused
>
> **Customer** · “Bhai maine order cancel nahi kiya, delivery wale ke paas change nahi tha. Kal evening mein aana, main online payment kar dunga.”
>
> **In English** · “I didn’t cancel my order. The rider didn’t have change. Come tomorrow evening. I’ll pay online.”

Relay keeps the original scan, flags the disagreement and shows the desk that the customer wants an evening delivery and prefers to pay online. **The message alone triggers no return, booking or payment request.**

[Try it without a login](https://relay-ndr-pilot.onrender.com/#scenarios) → **Disputed refusal** → **Start scenario** → **Send example** → **Copilot**.

## What we built from 2,000 delivery reports

Relay polls the transport management system (TMS) for open reports and starts a different conversation for each reason. We [prioritised scheduling](docs/discovery.md) because unreachable customers and later delivery requests accounted for **1,027 of 2,000 reports (51.35%)**.

| Reason in the pilot pack | Reports | What Relay does |
|---|---:|---|
| Customer unreachable | 757 | Offers a new day and time. After silence, sends one reminder and routes the case to the desk. |
| Address issue | 462 | Collects house and street, landmark and PIN. Keeps the partial address while the customer fixes an invalid or unserviceable PIN. |
| Later delivery requested | 270 | Offers morning, afternoon or evening from today through three days ahead, excluding Sundays. Reads back the latest choice. |
| Customer refused | 266 | Checks whether the customer still wants the order. Asks once for clarification and confirms a return only if the customer agrees. |
| Cash unavailable | 245 | Offers another slot or asks the TMS to send a prepaid link. The desk sees a payment request, with settlement still pending. |

**613 reports lacked a language preference.** Relay offers English, Hinglish, Hindi (हिन्दी) and Tamil (தமிழ்), then follows the customer’s replies.

A [local classifier](src/understand.js) identifies intent. The [agent](src/agent.js) checks brand rules, collects missing details and asks the customer to confirm the exact change. Relay then sends the instruction and checks what the TMS actually saved. See the [AI usage log](AI_USAGE_LOG.md).

## How Relay uses Gemini, ElevenLabs and Twilio

Customers can describe a time in their own words, hear the proposed slot or respond to a reminder. **Only the customer can confirm a delivery change.** Relay checks the brand policy and verifies the saved instruction with the TMS.

The ₹0 demo can reuse cached Gemini suggestions and ElevenLabs clips. It makes no new requests to either service and places no phone calls. The evaluator uses local interpretation.

### Gemini helps interpret indirect requests

In an earlier test, Gemini interpreted “Could you come by after work please?” as a request for **evening**. Relay kept the time suggestion but [discarded an unsupported claim](src/assist.js) that the courier had missed the visit. The [interpreter](src/interpret.js) filters out sensitive messages and passes only approved words and delivery context to the model.

In a [16-case experiment](docs/verification.md#unfamiliar-synthetic-conversations), Relay matched **7/16** expected outcomes locally and **13/16** when Gemini assisted on seven selected turns. The sample was too small to estimate production accuracy.

**Try it** · In [Try scenarios](https://delivery-ndr-rescue-ruddy.vercel.app/#scenarios), start **When work finishes** and select **Send example**. Without a matching suggestion, Relay asks the customer to choose a window.

### ElevenLabs gives customers a spoken read-back

In an earlier Hindi test, the [ElevenLabs text-to-speech integration](src/providers.js) turned a confirmation into audio with word highlighting. Customers could replay it to check the day and time before agreeing. The demo reuses a clip only when the voice, model, language and prompt match exactly. Otherwise, it falls back to [browser speech](public/output.js).

**Try it** · Open [Talk to AI Agent](https://delivery-ndr-rescue-ruddy.vercel.app/#call) → **Use text instead**. Choose an available day, request evening, change it to morning and select **Replay**. The audio label shows **Cached · ElevenLabs** or **Browser voice**. See the [voice and privacy guide](docs/voice.md).

### Twilio prototype for unanswered chats

We prototyped a single phone reminder so customers could respond by speaking or pressing a key. We [couldn’t verify custom outbound call control](docs/trial.md) on the trial account, so the live reminder runs in the browser.

**Try it** · In [Try scenarios](https://delivery-ndr-rescue-ruddy.vercel.app/#scenarios), start **Multilingual reminder** → **Simulate no reply** → **No answer · Send to desk**. The desk receives the case for review.

**Test the Twilio prototype** · After [local setup](#local-setup), run `npm run trial:check`. The [offline test](scripts/trial.js) uses [signed callbacks](scripts/trial-fixture.js), simulated speech and keypad input for `<Gather>`, and a silent MP3 for `<Play>`. In each of the four languages, it rejects a stale confirmation and verifies one corrected booking.

## How brands can use prepayment to reduce repeat delivery failures

In the pilot pack, **245 deliveries failed because the customer didn’t have cash ready**. Sending a rider back at a different time can leave the same problem unresolved. Relay lets each brand decide when to offer online payment before another trip.

In [Policies](https://relay-ndr-pilot.onrender.com/#policies), brands can keep cash on delivery (COD) available, recommend prepayment while still accepting cash, or require prepayment before another attempt. They can start the rule after the **first, second or third failed attempt** and exempt address issues or verified courier errors.

**Try it** · Open [Second failure & retry](https://relay-ndr-pilot.onrender.com/#scenarios) for Nila Home. Fail the demo payment and the calendar stays locked. Retry successfully and the customer can choose and confirm a new slot. Payment alone never books a courier.

The demo simulates checkout. The TMS sandbox sends a payment link. To test whether the [policy](src/payments.js) helps, we would compare the share of eligible orders delivered on the next attempt against a group that keeps COD. We would also track how many customers abandon checkout.

## Try to book the same shipment twice

At kick-off, Dellivery described a retry that put the same shipment on a courier’s run twice. To test our fix, open [Try scenarios](https://relay-ndr-pilot.onrender.com/#scenarios) → **Lost TMS response** → **Start scenario**.

| Your action | What to check |
|---|---|
| In **Open chat**, pick a future day. Send `shaam` (evening), then `subah` (morning). | The proposal changes to morning. This shipment still has **zero writes**. |
| Send `haan` (yes). | The simulator saves the booking, drops the response and fails the first verification read. The case goes to review and earns **zero rescue credit**. |
| On the desk, select **Recheck TMS**, then repeat `haan` in chat. | The **Write log** in the same desk tab shows **one verified morning booking** for this shipment. |
| Send `I wanted evening, not morning`. | Relay flags a dispute. **Check status only** lets the desk inspect the existing booking and escalate to dispatch without creating another run. |

### Test access and feature status

- **Public demo** · No login. Each room has 36 synthetic cases and 11 scenarios. **Open chat** creates a customer view for one shipment. Use fictional data. Rooms expire after 30 minutes of inactivity or a restart.
- **Sandbox** · Only the [evaluator API](#evaluator-contract) and configured private desk use the TMS sandbox. Public rooms simulate writes and PIN checks. Private operators use `OPS_TOKEN` where configured.
- **Voice and payments** · The [browser voice demo](#how-relay-uses-gemini-elevenlabs-and-twilio) simulates a call. Demo UPI moves no money.
- **Render Free** · Sleep can delay reminders. If the first request returns 502, allow a minute for the [health check](https://relay-ndr-pilot.onrender.com/healthz) to respond and reload.

## What we verified

| Test | Result | What the result means |
|---|---:|---|
| [Hosted TMS acceptance](docs/verification.md#sandbox-acceptance) | **5/5** | Independent reads found exactly one new event per shipment for reattempt, address update, prepaid link, return and opt-out. |
| [Supplied conversations](docs/verification.md#offline-replay) | **300/300** | The replay checks outcomes and saved fields, including 11 invalid PIN rejections. The pack contains 130 distinct customer-turn sequences. |
| [Additional challenges](docs/verification.md#reliability-and-operator-checks) | **60/60** | Developer-written cases cover conditional consent, conflicting dates and colloquial Tamil. |
| [Duplicate ingestion](scripts/cohort.js) | **2,000** | Processing the same 2,000 events twice produced 2,000 threads and 2,000 first messages. |
| [Indirect phrasing](docs/verification.md#unfamiliar-synthetic-conversations) | **7/16** | The offline agent struggled with requests such as “after work”. These cases show why customers see a specific time before confirming. |

We used the supplied conversations during development. These checks measure regressions. Hidden-test accuracy and delivery lift remain unmeasured.

## What success would mean for Dellivery

[Insights](https://relay-ndr-pilot.onrender.com/#insights) counts a **verified rescue** when the TMS confirms a reattempt, address change or prepaid request. Rescue rate is that count divided by contacted shipments. A confirmed return counts as resolved but earns no rescue credit.

- **Week one** · Track outreach within 30 minutes, actual replies and median resolution time against a two-hour target. Review disputes daily. Pause the affected action on a duplicate dispatch or contact after STOP.
- **Cost** · Divide operating cost by undisputed verified rescues. For example, ₹2,000 for 250 rescues would cost **₹8 each**, below the desk’s ₹10 threshold.
- **Four weeks** · Compare final courier scans for Relay and a control group using the existing desk. Target **over 70% successful reattempts** and **RTO below 24%**, after confirming how operations calculated its 31% baseline.

[Walkthrough and wrong-reschedule role-play](docs/walkthrough.md#if-ritu-asks-about-a-wrong-reschedule) · [Design trade-offs](ARCHITECTURE.md#trade-offs) · [Week-one plan](docs/walkthrough.md#scope-and-week-one)

## Local setup

Use the [submission branch](https://github.com/vishal-cody/Delivery-NDR-Rescue/tree/feature/rescue-pilot), Node.js 22.13 or newer and npm. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

```sh
git clone --branch feature/rescue-pilot --single-branch https://github.com/vishal-cody/Delivery-NDR-Rescue.git
cd Delivery-NDR-Rescue
npm ci --ignore-scripts
npm run pilot -- --offline
```

Open [local scenarios](http://127.0.0.1:8796/#scenarios). No credentials are needed. See [`.env.example`](.env.example) for optional settings. Keep credentials, raw data, chats and databases out of Git.

<details>
<summary>Environment, deployment and voice settings</summary>

- `npm run pilot` reads an optional ignored `.env.local`, clears external TMS, database and telephony settings and uses `data/phase2`. Add `-- --desk` for a persistent operator simulation. The `--offline` option skips provider cache reuse. Sample downloads and browser speech may still need a network connection.
- `npm start` uses shell variables on [port 8787](http://127.0.0.1:8787). To load an existing file, use `node --env-file=.env.local src/server.js`. For the full simulator cohort, point `DEMO_PACK` to `ndr_events.jsonl` and set a fresh `DATA_DIR`.
- See [hosting](docs/hosting.md) for `TMS_API_KEY`, `OPS_TOKEN`, `DATA_KEY` and `DATABASE_URL`, plus the [optional Vercel frontend](docs/vercel.md) and [submission checklist](docs/submission.md).
- English is the [voice](docs/voice.md) default. Under **Audio & privacy options**, choose **Check English input** to test with silence. Compatible browsers load about 46 MB on first use. Select **Only use on-device recognition** to prevent browser speech service fallback, or **Use text instead**.

</details>

## Evaluator contract

Send JSON with `Content-Type: application/json` to `https://relay-ndr-pilot.onrender.com`. The hosted pilot and `npm run pilot` enable `ENABLE_EVAL=true`. For `npm start`, set the flag explicitly. Use a disposable [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) key and an air waybill (AWB) with an open NDR.

| POST path | Body | Response |
|---|---|---|
| `/api/eval/conversations` | `{"awb":"<awb>","tms_api_key":"<sandbox key>"}` | `{"conversation_id":"<id>","messages":[{"text":"…"}]}` |
| `/api/eval/conversations/{id}/messages` | `{"text":"kal shaam"}` | `{"messages":[{"text":"…"}]}` |

Use the returned `conversation_id` as `{id}`. The second request waits for any resulting write and verification attempts. A failed check goes to review. Replies can be empty after STOP, during takeover or on a repeated confirmation.

## Verification

<details>
<summary>Reproduce the build, tests and pilot replay</summary>

```sh
npm run build
npm test
npm run challenge
npm run holdout
npm run eval -- ../sample_conversations.jsonl
npm run cohort -- ../ndr_events.jsonl
```

The last two commands expect files from the [pilot pack v1.1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) one directory above the repository. Adjust the paths if needed.

</details>

## Evaluation checklist

The checklist maps the **100 core points** and **up to 30 bonus points** to the implementation and evidence.

| Area | Points | What we shipped | Where to check |
|---|---:|---|---|
| M1 · Discovery and scoping | 10 | Mapped the call queue, prioritised five failure reasons and defined RTO, reattempt and cost targets. | [Discovery note](docs/discovery.md) |
| M2 · TMS integration | 15 | Polls 50 records per page. Limits each key to 29 attempts per minute, backs off on failures and reuses the same `Idempotency-Key` on retries. | [TMS client](src/tms.js) · [Outage tests](test/transport-outage.test.js) |
| M3 · Conversation agent | 20 | Four language choices, reason-specific openings, slot corrections, address and landmark collection, prepaid requests, one reminder and a polite close on abuse or refusal. | [Agent](src/agent.js) · [Language tests](test/language.test.js) |
| M4 · Write-back | 15 | Records consent, saves one instruction, reads back the shipment and exposes the timeline for each case. | [Recovery design](ARCHITECTURE.md#write-recovery) · [Sandbox checks](scripts/acceptance.js) |
| M5 · Ops console | 15 | Operators filter the live queue, read chats and take over. Insights tracks contacted, resolved, rescue rate and time to resolve. | [Inbox](https://relay-ndr-pilot.onrender.com/#inbox) · [Metrics](src/operations.js) |
| M6 · Safety | 10 | Keeps phone numbers and addresses out of model prompts and logs. Never promises refunds, discounts or free delivery. STOP blocks contact even during takeover or a TMS outage. | [Privacy controls](docs/architecture.md#authority-and-privacy) · [Takeover & STOP](https://relay-ndr-pilot.onrender.com/#scenarios) |
| Engineering | 15 | Deployed Node service, Docker and PostgreSQL restart checks, documented API and 163 passing automated tests. | [CI](https://github.com/vishal-cody/Delivery-NDR-Rescue/actions) · [Verification record](docs/verification.md) |
| Bonus | Up to 30 | Hindi and Tamil script replies plus PIN serviceability checks against the sandbox. Browser voice is a separate simulation. | [Replies](src/words.js) · [PIN check](src/tms.js) |

**G1 · Evaluation and cost.** [Eval lab](https://relay-ndr-pilot.onrender.com/#lab) replays the supplied conversations. [Insights](https://relay-ndr-pilot.onrender.com/#insights) lets operators change cost assumptions.

**G2 · Brand configuration.** Each brand controls tone, languages, permitted actions and [when to recommend or require prepayment](#how-brands-can-use-prepayment-to-reduce-repeat-delivery-failures). [Nila Home requires prepayment after two failures, while Mango Market keeps COD available](brands.json).

### Why Relay stands out

Dellivery’s spreadsheet tells the desk whom to call. Relay also shows **where the courier report, the customer’s instructions and the saved booking disagree**. That difference matters when a refusal would send back a wanted parcel or a retry would send a rider twice.

The lost-response demo shows why timing matters. **Before confirmation**, a correction changes the offer. **After a timeout**, Relay checks the original instruction. **After a verified booking**, a correction opens a [dispute for a person to review](test/dispute.test.js). The operator can show dispatch the customer’s words, the confirmed slot and the saved receipt without booking another run.
