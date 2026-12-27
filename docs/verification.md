# Verification record

## Hosted release · [94c2637](https://github.com/vishal-cody/Delivery-NDR-Rescue/commit/94c2637f1b0ee8b7661d335ad0b7704c58ee8682)

The Render health check identified this revision. Both evaluator routes ran against a disposable sandbox tenant. Independent before-and-after timeline reads showed one new event per tested action across five shipments — `REATTEMPT_SCHEDULED`, `ADDRESS_UPDATED`, `PAYMENT_LINK_SENT`, `RTO_CONFIRMED` and `CUSTOMER_OPTED_OUT`. See the [acceptance script](../scripts/acceptance.js) and [CI run](https://github.com/vishal-cody/Delivery-NDR-Rescue/actions/runs/52117497529).

In the hosted simulator, a lost response followed by a failed read recovered through **Recheck TMS**. A later wrong-slot dispute went to review with the original booking intact. Synthetic audio exercised the English recognition path. Live microphone performance across devices and accents remains unverified.

## Earlier checks

Checked on 25–27 December 2026 UTC with Node 22.17.0. This record distinguishes local checks of the conversational build from earlier hosted runs. Compare [the running revision](https://relay-ndr-pilot.onrender.com/healthz) with the GitHub commit before using a result as release evidence.

## Wrong delivery window · 27 December

The published revision `cbff740c613a` and the earlier local candidate ignored “I wanted evening, not morning” after a verified booking. The parser correctly reported ambiguity, but the completed-case handler looked only at explicit date and slot values. Five of seven [dispute tests](../test/dispute.test.js) failed before the fix. All seven passed after routing ambiguous schedule replies to human review in [Desk.receive](../src/agent.js). Tests check the saved instruction and timeline remain unchanged. Thanks and repeated confirmations stay resolved. STOP still takes priority.

The local candidate passed all 163 tests, 300 supplied conversations and 60 challenges. A separate checkout of the previously published revision passed its 54 existing tests, both replays and double ingestion of 2,000 events. The public health endpoint initially returned 502 before serving the older revision. The hosted release above subsequently passed the dispute check.

## English microphone recovery · 27 December

New browser calls open in English. On the local Windows laptop, desktop Chrome displayed English with Hands-free selected. **Audio & privacy options → Check English input** loaded the real model and processed generated silence. The check reported readiness with the microphone off.

| Check | Result |
|---|---|
| [Speech tests](../test/recognition.test.js) | Ten tests cover a warmed decoder, default locale, hold mode, blocked online fallback, stale callbacks, interrupted confirmations, retries, STOP, audio sampling and the real model on silence. The tests pass with string-based JavaScript generation disabled. |
| Synthetic English | The packaged recognizer matched 20 out of 20 short phrases spoken by one local Windows English synthesizer after ignoring case and punctuation. A separate paused correction kept the second clause after “yes”. This is a small synthetic regression check. Live mic quality, Indian accents and room noise remain unmeasured. |
| Local call | The actual worker ran under Node with synthetic mono samples in place of a hardware microphone. One load handled a morning request, a correction to the following evening and confirmation through the local API. The desk had zero instructions before confirmation and one verified evening instruction after it. No provider, customer or phone was contacted. |
| Regression | The 25 public files matched the pilot. Replays passed 300/300 supplied conversations and 60/60 challenges. Ingesting 2,000 events twice kept 2,000 conversations. The separate indirect language diagnostic still passed 7/16 locally. |

## ₹0 browser reminders and TwiML rehearsal · 27 December

The local build keeps Gemini and ElevenLabs in cache-only mode and has no configured Twilio dialer. The [feasibility record](trial.md) lists the account information available, the India constraints and the reason for the browser fallback. All live provider and hosted checks below this section belong to earlier builds.

| Check | Result |
|---|---|
| Build and tests | All 18 public assets passed the static build. All 146 tests passed, including 127 existing tests, ten [free-mode and reminder checks](../test/free.test.js) and nine [TwiML checks](../test/trial.test.js). |
| Free mode | A network spy recorded zero requests for uncached eligible inputs. No provider units were reserved. An injected test double populated exact matches for a lookup and expiry test. Legacy voice settings could not enable a phone client. |
| Gather and Play | `npm run trial:check` exercised English, Hindi, Hinglish and Tamil with synthetic speech results, DTMF and generated signatures. Each corrected booking passed once. The old confirmation was rejected. An eight-frame silent MP3 decoded to 18,432 zero-valued PCM bytes with FFmpeg. These are protocol fixtures, with no telephone connection or speech-recognition accuracy measurement. |
| Local API | The running pilot accepted one browser reminder, rejected a duplicate, routed an unanswered invitation to review, respected STOP and confirmed a Hindi slot. The voice call count remained zero. Private chat, grading route guard, read-after-write recovery, payment retry and correction passed. All 18 served files matched the source. The browser controller ran in Node against the same API. Each of the four languages produced exactly one verified corrected booking from text input, with zero model, audio-generation and telephone requests in that room. |
| Browser check | In a private room on loopback, the Voice filter exposed the multilingual scenario. **Simulate no reply** opened Mira’s invitation. **No answer · Send to desk** placed the case in **Needs review** with the correct reason visible on the shipment timeline. This check used no microphone. |
| Data replay | 300/300 supplied and 60/60 additional scripted cases passed strict scoring. All 13 invalid PINs were rejected. Two ingestion passes produced 2,000 threads and 2,000 first messages for 2,000 unique shipments. |
| Limits | The visible diagnostic set scored 7/16 with the offline rules, fingerprint `fb2b055f2bb2`. Ambiguous requests can need an explicit slot. Microphone permission and speech events used doubles. Check physical devices before presenting. |

## Earlier browser call candidate · 27 December

| Check | Result and scope |
|---|---|
| Static client and tests | 18 public assets passed syntax, reference and allowlist checks. All 127 tests passed, including 82 earlier tests, 22 [server call tests](../test/call.test.js) and 23 [client and media tests](../test/browser-call.test.js). The automated tests use provider and browser API doubles. |
| Original data | Strict results were 300/300 supplied and 60/60 additional conversations. Invalid postal codes were rejected in all 11 supplied cases and both challenges. Two ingestion passes left 2,000 unique shipments, 2,000 conversations and 2,000 first messages. |
| Corrected delivery | The direct transcript tests kept the requested day across turns, replaced an evening proposal with the following morning and rejected the old confirmation. Concurrent confirmations left one verified operation. Hindi script and Latin Hinglish variants both passed. |
| Local pilot over HTTP | `npm run probe -- --calls` passed on loopback with the verified pilot archive. The additional simulated call failed and retried a mandatory payment, changed an offer, rejected an old confirmation, verified the new date and slot, then rejected a duplicate. The standard evaluator guard, private chat, replay and write-recovery checks passed as well. |
| Client against the running API | All 18 public responses matched the local files byte for byte. Running the browser's actual `CallSession` controller under Node with text input and no media repeated the mandatory payment, failed attempt, retry, correction and keypad confirmation. The desk held exactly one verified morning reattempt for the corrected day. |
| Live ElevenLabs | One uncached synthetic English slot question returned 50,198 bytes of MP3, 57 character timings and a reported cost of 29 credits for 57 characters. This checked the previous server synthesis route. |
| Live Gemini | The first local run lost its follow-up status connection after an indirect request. A fresh synthetic call repeated the same filtered request and skipped TTS. Gemini suggested evening for “Could you come by after work please?” The application excluded an unsupported explanation. There were zero operations before confirmation and one verified reattempt on the requested date afterward. |
| Browser and device limits | The desktop browser showed the Hinglish time correction and keypad. The 390 × 844 mobile preview showed the required advance lock and simulated checkout. The UI tester timed out before the final mobile receipt. Payment through confirmation passed over HTTP. No human microphone, physical handset, live customer or real payment was used. Review the [device checklist](voice.md#manual-device-checks-before-judging) before a live demo. |
| Diagnostic set | Offline fingerprint `3313e4877726` reproduced 7/16 with seven eligible turns. The 13/16 live batch below belongs to 26 December. It was not repeated for the voice release. |

The API rehearsals used synthetic text in place of a transcribed microphone turn. Permission, track release, speech boundaries, recognition confidence, interruption, silence and provider failure paths are simulated in the automated suite. The hosted deployment, live sandbox and Docker restart evidence below belongs to earlier builds.

## Earlier extended candidate · 25–26 December

| Check | Observed result |
|---|---|
| Static build | All 11 public assets passed the build allowlist, script syntax checks and asset references. |
| Local HTTP rehearsal | The standard pilot launcher served all 11 scenarios with the current translations. The public smoke probe verified isolated access, the evaluator guard, 300/300 samples, 60/60 challenges, voice confirmation, reconciliation and the ticketed chat. The lab used a local copy of the original archive with its SHA-256 digest verified. |
| Automated regression | 82 tests passed, including the original 54 and 28 additional cases. The automated suite used provider doubles. |
| Fresh sandbox tenant | Both loopback evaluator routes completed the five actions listed below. Each added one event, including the booking whose first successful response the harness discarded. |
| Docker with PostgreSQL 16 | A restart restored a pending demo checkout. After payment and separate booking confirmation, another restart restored the unverified instruction. Reconciliation matched the saved key. A repeated confirmation left one reattempt. |
| Payment controls | Tests covered all nine combinations of policy and threshold, stale and duplicate checkout actions, changed preferences, versioned overrides, STOP, takeover, keypad enforcement and tenant isolation. |
| Customer chat at 390 × 844 | On Nila Home’s second failure, pending and failed demo payments kept dates locked. A successful retry offered three dates. After confirming 28 December in the evening, the customer could still expand both attempts in the receipt. The desk showed one verified reattempt with the confirmed date and window. |
| Operator policy edit | In a private simulation, changing Nila Home’s threshold from two failures to three made dates available on a fresh second attempt. A fresh third attempt showed the payment button and no dates. The previous booking stayed resolved. |
| Language selection | Selecting Tamil in **When work finishes** produced the Tamil opener, customer example, clarification and day choices with provider access disabled. |
| Live Gemini | A fixed after-work request produced an evening suggestion. There were zero operations before confirmation and one verified simulated booking afterwards. The provider also inferred a missed visit without supporting evidence. The new guard discarded that cause on replay. |
| Live ElevenLabs | A Hindi confirmation used 154 characters and 77 provider-reported credits. The browser showed a 14-second clip. Seeking changed the highlighted word and replay reused the audio. Mock tests covered the reminder and confirmation in all four language choices. |

Run `npm run build` and `npm test` from the project root. The additional checks live in [advance payments](../test/advance.test.js), [interpretation](../test/intelligence.test.js), [scenario endpoints](../test/scenarios.test.js) and [voice](../test/speech.test.js).

## Unfamiliar synthetic conversations

The 26 December comparison used 16 new two-turn cases, four per language. Each first turn supplied a valid day. The second tested the intended slot, action or need for clarification. The scorer compared the resulting state with a label withheld from Gemini. The provider saw only seven eligible turns in a single structured batch. The local calendar, policy and confirmation controls still ran for each conversation.

| Language | Local only | With selective Gemini |
|---|---:|---:|
| English | 1/4 | 4/4 |
| Hinglish | 2/4 | 3/4 |
| Hindi | 2/4 | 3/4 |
| Tamil | 2/4 | 3/4 |
| **Total** | **7/16** | **13/16** |

Six of the seven routed turns matched the target after assistance. The batch used `gemini-3.1-flash-lite` and reported 887 tokens. Both runs produced zero unconfirmed writes. The interpreter fingerprint at measurement was `c4246564eb04`. The final offline check at `f8a9ffcf48cd` reproduced 7/16 with the same seven eligible turns and zero writes. The live batch ran only once. This is a small diagnostic set with developer-authored labels. It cannot estimate production accuracy or delivery lift.

Three misses matter in a live pilot. A Hinglish breakfast request led to an evening suggestion. A Hindi expression of uncertainty opened address collection. A Tamil time correction triggered a clarification instead of an afternoon proposal. Ask bilingual reviewers to check indirect time expressions and customer edits. Treat an unclear time as a reason to ask again.

Use `npm run holdout` for the offline baseline. The live flag is disabled in the ₹0 build. The [probe](../scripts/holdout.js) and [labelled cases](../scripts/holdout.json) are now visible, so future tuning needs a fresh set for an independent comparison.

## Sandbox acceptance

On 25 December, `scripts/sandbox.js` ran against a fresh tenant through both HTTP evaluator routes. Each conversation used the TMS lookup by AWB. Each completed request was checked with another GET of the shipment and compared to the timeline length before the turn.

| Route suffix | Last event read from TMS | New events |
|---|---|---:|
| reattempt | REATTEMPT_SCHEDULED | 1 |
| address | ADDRESS_UPDATED | 1 |
| payment-mode | PAYMENT_LINK_SENT | 1 |
| rto | RTO_CONFIRMED | 1 |
| opt-out | CUSTOMER_OPTED_OUT | 1 |

The test adapter consumed and deliberately discarded the first successful reattempt response, then threw a transport error. The client retried with the same key. The server verified the requested date and slot and the independent read counted one new event. This injects the client-visible fault against a real committed sandbox write. It does not claim an outage occurred during that run.

On 26 December, the external service temporarily returned HTTP 500 for tenant creation and shipment writes. An existing disposable tenant still returned its open NDR page, shipment status and PIN coverage. The failed reattempt and address checks added zero timeline entries. They are excluded from the successful results above.

**Earlier hosted pilot.** After recovery on 26 December, both the loopback evaluator and the [public Render evaluator](https://relay-ndr-pilot.onrender.com) passed all five actions on distinct fresh tenants. Hinglish reattempt, Tamil address correction after an unserviceable PIN, Hindi prepaid link, English refusal and STOP each produced the expected receipt and one new event. The [acceptance harness](../scripts/acceptance.js) also runs against an [offline contract fixture](../test/acceptance.test.js). See [deployment checks](hosting.md) to repeat the live run.

**Cross-deployment test.** A booking proposal started on the previous service revision remained available after [the tested release](https://github.com/vishal-cody/Delivery-NDR-Rescue/actions/runs/51938134212) went live. The same evaluator conversation accepted `YES`. An independent TMS read returned the requested date and evening slot. Repeating `YES` returned no new messages. The two confirmations added exactly one timeline event in total.

## Offline replay

`npm run eval -- ../sample_conversations.jsonl` replays customer turns, uses the same desk and local TMS simulator, and reads the gold outcome after processing each case. The weekday clock is fixed to Tuesday 22 December 2026 at 10 am IST so the requested +1 and +2 offsets are schedulable. Sunday refusal and midnight rollover have separate coverage.

| Outcome | Passed | What the assertion adds to the label |
|---|---:|---|
| Reattempt | 97/97 | Exact date and slot, prior confirmation, one verified write |
| Corrected address | 55/55 | Line, landmark, city, PIN, and all 11 required invalid-PIN rejections |
| Prepaid | 31/31 | Pending payment state and one verified write |
| Return | 26/26 | Explicit proposal followed by a verified return |
| No reply | 21/21 | Two outbound messages total, one reminder then desk review |
| Abuse | 20/20 | Closed after a reply and zero writes |
| Off topic | 18/18 | Redirect response, no pending proposal or write |
| Commercial request | 17/17 | Policy response, no pending proposal or write |
| STOP | 15/15 | One acknowledgment, opt-out persisted, later turn silent |

Total **300/300**, split into English 94, Hinglish 88, Hindi 69 and Tamil 49. There are **130 distinct customer-turn arrays** including silence. The samples informed development. These numbers measure regression coverage. Text quality and the correctness of every translation still need bilingual review.

## Reliability and operator checks

- `npm run cohort -- ../ndr_events.jsonl` ingested the supplied 2,000 rows twice through one in-memory desk. Observed 2,000 distinct AWBs, 2,000 cases and 2,000 first messages.
- `npm run challenge` passed **60/60** developer-authored cases with 36 simulated writes and two invalid PINs rejected. The set includes full-sentence confirmations, conflicting weekday and relative dates, conditional consent and colloquial Tamil. These are separate from the 300 provided cases.
- The offline contract fixture sent six write requests for five instructions, including an identical retry, and recorded one event per instruction. The outage suite simulated successful reads during repeated write failures and verified recovery under the original key, including a suppressed STOP contact.
- Local tests exercised Vercel rewrite paths, forwarded origin, chat ticket, bearer token and both evaluator POSTs. Vercel publication is a separate manual step.
- `npm test` covers injected 429, 500 and transport errors, concurrency, restart after commit, mismatched read-back, language switches, opt-out during takeover, permission checks, address recovery, unsafe prompts, date policy, pagination, timer behaviour and both evaluator routes.
- In the browser, took over a simulated case and verified the manual message appeared in the private customer chat. A separate Hindi voice simulation required a second keypad confirmation, went to review after a failed verification, then recovered under the same key. A subsequent customer dispute triggered a read-only dispatch check. No live customer was contacted.

## What remains unproven

The payment funnel measures simulated choices. Final delivery, RTO, incremental conversion and realised savings require downstream scans and a comparison group. An opt-out whose remote write cannot be verified still blocks locally. A pending or mismatched action needs investigation. A courier-side correction requires dispatch involvement because the sandbox provides no documented undo endpoint.
