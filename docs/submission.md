# Relay · Dellivery NDR Rescue

## Submission summary

Relay helps a delivery desk recover failed cash-on-delivery shipments. Customers can correct an address, choose another slot, request a prepaid link or confirm a return in English, Hinglish, Hindi and Tamil. The operator sees what the courier reported, what the customer said and which facts still need verification. A customer who disputes a refusal can keep the order while a person checks the attempt.

The extended prototype demonstrates policy-driven advance payment with simulated UPI. After a successful demo payment, a customer still confirms the day and time. Relay verifies the courier instruction by reading the shipment back, including when the first successful write response is lost.

| Submission item | Where to find it |
|---|---|
| Project | [Public feature branch](https://github.com/vishal-cody/Delivery-NDR-Rescue/tree/feature/rescue-pilot) |
| Local candidate | From the local source, run `npm run pilot` and open [Talk to AI Agent](http://127.0.0.1:8796/#call) or [Try scenarios](http://127.0.0.1:8796/#scenarios). [Review the ₹0 controls](trial.md). The `--offline` flag also disables cache reuse. |
| Hosted pilot and evaluator base | [Render](https://relay-ndr-pilot.onrender.com) · [Health check](https://relay-ndr-pilot.onrender.com/healthz) |
| Problem and decisions | [Discovery](discovery.md) · [Architecture](../ARCHITECTURE.md) · [AI use](../AI_USAGE_LOG.md) |
| Presentation | [Four-minute walkthrough and Q&A](walkthrough.md) · [Verification results and limitations](verification.md) |

**Release check** — Compare the hosted revision with the first 12 characters of the feature branch commit. Open [Talk to AI Agent](https://relay-ndr-pilot.onrender.com/#call) and [Try scenarios](https://relay-ndr-pilot.onrender.com/#scenarios) in a fresh window. Public rooms use synthetic cases. The evaluator routes use the supplied sandbox tenant.

The handoff includes `Relay-judging-source.zip` for the application, tests and documentation. Extract it into a clean directory and run `npm ci --ignore-scripts` before starting the pilot. The matching `Relay-english-vercel.zip` contains the unchanged static client and its build files. Neither archive contains credentials, local databases or the original pilot data. Keep the two archives separate.

## A short judging path

1. In **Disputed refusal**, send the fixed Hinglish reply. Check the Copilot account of the payment issue and the original refusal scan.
2. Open **Second failure & retry** in a new case. Use **Open chat** to fail a demo UPI payment, retry and confirm one slot. Inspect the shipment timeline.
3. In **Lost TMS response**, choose and confirm a slot. Press **Recheck TMS** and inspect the key and receipt in **Write log**.
4. In **Talk to AI Agent**, try a [spoken correction](voice.md) in Hinglish. Confirm the revised offer and check the desk. Use text or keypad on unsupported devices. **Takeover & STOP** demonstrates suppression while a person owns the conversation.
5. For the [₹0 reminder](trial.md), open **Multilingual reminder → Simulate no reply** and choose **No answer · Send to desk**. Check the review reason in the shipment timeline.

Local checks covered 163 automated tests, 300 supplied conversations, 60 additional challenges and 2,000 events ingested twice. Earlier live sandbox checks added one timeline event per action. A separate 16-case test matched 13 expected states with selective Gemini assistance and seven using local interpretation alone. The automated microphone checks use simulated input. These tests measure software behaviour. A controlled pilot with final courier scans is needed to measure delivery lift and net savings.

## Release order for the project owner

1. **Review the candidate.** Run `git status --short --branch`, `git diff --check`, `npm run build` and `npm test`. Include the intended new files under `src/`, `public/`, `scripts/`, `test/` and `docs/`. Keep personal handoff notes, local databases, provider keys and the private pilot pack outside the published source.
2. **After explicit release approval**, publish the reviewed commit on `feature/rescue-pilot`. Check [GitHub Actions](https://github.com/vishal-cody/Delivery-NDR-Rescue/actions) and the existing Render service. Its blueprint requests deployment when checks pass. Check for an existing deploy before triggering one manually.
3. **Verify Render.** Keep the same PostgreSQL connection and storage key. Enable the two grader hooks and private previews with `ENABLE_EVAL=true` and `PUBLIC_DEMO=true`. Keep the [zero-spend settings](hosting.md#provider-controls). No new provider keys are needed. Match the short commit reported by `/healthz` with the release. Open a new private room and run the [public probe](hosting.md#public-check-without-live-writes).
4. **Verify the evaluator** on a fresh disposable sandbox tenant. Check each before/after timeline for a single event. Keep the Render origin as the grader base. See [acceptance steps](hosting.md#acceptance-with-actual-sandbox-writes) and the [exact request and response shapes](../README.md#evaluator-contract).
5. **Publish Vercel manually** from the same revision after backend verification. Configure zero frontend secrets. Verify private chat, payment and both rewrites on the resulting URL. See [Vercel instructions](vercel.md).

If a provider is unavailable, use local clarification and device speech. For a disputed verified booking, take over and inspect the saved fields. Ask dispatch to correct the original instruction. Count any open reconciliation as pending until a matching receipt is available.
