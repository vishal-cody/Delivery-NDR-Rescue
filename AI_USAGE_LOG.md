# How I used AI to build Relay

My priority was to give Dellivery’s desk a reliable answer to a practical question. **When a customer changes their mind, what exactly has the courier been told?** That question connects the chat, the confirmation step, the TMS write and the operator’s view of the shipment.

## Decisions I drove

| What I raised during development | How it shaped the pilot |
|---|---|
| What if another delivery attempt fails because the customer still has no cash? | I wanted brands to have a prepaid option. The [payment rules](src/payments.js) let each brand recommend or require payment after a chosen attempt. With 245 cash-related failures in the pack, this is worth testing. We still need delivery scans to measure the effect. |
| Speech recognition kept dropping out. | I flagged the problem and asked for English by default. The [browser session](public/call-session.js) separates listening from playback. The English input check lets a judge test the recognizer before speaking, and text remains available if the microphone fails. |
| Could we demonstrate voice with a strict ₹0 budget in India? | I asked for a trial feasibility check before introducing Twilio. A status callback alone could not establish that we could control an outbound conversation. I kept the [browser experience](docs/trial.md) clearly labelled and ruled out paid calls. |
| How would a judge verify the result independently? | I asked for a live Render deployment, a public repository and a checklist tied to evidence. The [acceptance script](scripts/acceptance.js) compares the sandbox shipment before and after each action, independently of what the chat says. |

## Where I used Codex

OpenAI Codex assisted with requirements analysis, original implementation, multilingual templates, tests, sandbox verification, the web console and documentation. The brief, transcript, sample data and the public Dhakshin2007/ndr-rescue project were reviewed for requirements and benchmarking. This project uses a separate Node.js implementation.

I used Codex iteratively. I provided the pilot materials, set the deployment and cost constraints, reported problems with speech and asked for changes to the product and documentation. Codex wrote substantial portions of the application and tests, ran checks and helped publish the changes.

## How I would trace a wrong reschedule

Suppose the customer chooses evening, types `subah` (morning), then confirms with `haan`. The TMS saves the booking, but the response disappears. I would trace the case through four places.

1. **What did the customer ask for?** [The parser](src/understand.js) extracts the new window. In [Desk.respond](src/agent.js), a correction clears the old proposal. The selected day can survive the edit, but the customer must confirm the revised time.
2. **What did Relay send?** [Desk.commit](src/agent.js) saves the prepared instruction before making the network request. The [TMS client](src/tms.js) reuses its `Idempotency-Key` on retries. A fresh key could turn a lost response into a second courier run.
3. **What did dispatch save?** The `matches` function checks the status, date and slot. If the read fails, the desk sees an unverified operation. **Recheck TMS** reads the shipment first so a matching booking can be verified without submitting it again.
4. **What if the customer still says it is wrong?** A matching receipt proves what dispatch saved. The customer may still have meant evening. The [dispute tests](test/dispute.test.js) cover “I wanted evening, not morning”. Relay preserves the receipt and routes the case to a person because the sandbox has no documented undo action.

This distinction also affects [reporting](src/operations.js). The dashboard tracks verified instructions, and the cost calculation excludes disputed rescues. A successful delivery needs a final courier scan.

## What the running application uses

Relay handles free-form public chat and the grading hooks with local language detection, a character-trigram classifier, a state machine and predefined reply templates. The [₹0 build](docs/trial.md) can use a cached Gemini suggestion on an eligible turn. A private desk may use the existing same-host Ollama adapter. Remote provider generation and real phone calls are disconnected.

The adapter rejects sensitive turns, keeps approved delivery words and adds categorical context. It excludes customer identifiers, shipment numbers, addresses, raw history and credentials from prompts. Relay validates the output against a restricted schema. Application code owns policy decisions, actual dates, customer confirmation and all transport writes. A live trial produced a plausible window alongside an unsupported missed-visit explanation. The copilot now requires local evidence before using a cause. A regression test covers that example.

In [browser calls](docs/voice.md), compatible browsers can run the packaged English recognizer locally. Browser speech fallback may process audio remotely unless the user selects on-device recognition only. Relay stores no raw microphone audio. Synthetic calls can match filtered indirect timing cues against cached suggestions. Only a slot suggestion can influence the offer. The local desk decides on policy, confirmation and verification. Sensitive address review uses private text.

The server can reuse a cached ElevenLabs clip for the exact approved prompt. Relay uses available timing data for transcript highlighting. Browser speech, keypad and text remain available as fallbacks. The separate demo payment ledger simulates all outcomes. An operator must own a case and record a justification before granting an allowed COD exception.

## What the tests taught me

The [replay](scripts/replay.js) passed 300/300 supplied cases and 60/60 additional challenges. The supplied examples were visible during development and contain only 130 distinct customer-turn sequences. The extra challenges were developer-authored. The automated suite uses provider doubles. I would use these results to catch regressions and ask bilingual reviewers to assess fresh conversations before expanding the pilot.

Earlier live checks used synthetic requests before the ₹0 restriction. The trial rehearsal uses synthetic signed packets and a silent MP3 fixture. It requires no provider credentials. One 16-case diagnostic set was written after the initial implementation. Seven eligible turns went to Gemini in one batch with the targets withheld. The local baseline matched 7/16 expected states. Selective assistance matched 13/16. The three misses and method are recorded in [verification](docs/verification.md). Treat the published examples as regression material going forward. Independent bilingual review and mature courier outcomes are still needed to estimate real-world performance.
