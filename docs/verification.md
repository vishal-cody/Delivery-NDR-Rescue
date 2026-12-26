# Verification record

Checked on 25–26 December 2026 with Node 22.17.0. Results below distinguish live sandbox writes, local fault injection and regression checks. No customer messages, API keys or addresses appear in this report.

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

**After recovery on 26 December**, both the loopback evaluator and the [public Render evaluator](https://relay-ndr-pilot.onrender.com) passed all five actions on distinct fresh tenants. Hinglish reattempt, Tamil address correction after an unserviceable PIN, Hindi prepaid link, English refusal and STOP each produced the expected receipt and one new event. The [acceptance harness](../scripts/acceptance.js) also runs against an [offline contract fixture](../test/acceptance.test.js). See [deployment checks](hosting.md) to repeat the live run.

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

Total **300/300**, split into English 94, Hinglish 88, Hindi 69 and Tamil 49. There are only **130 distinct customer-turn arrays** including silence. The samples informed development. These numbers measure regression coverage, not expected unseen performance. Text quality and the correctness of every translation still need bilingual review.

## Reliability and operator checks

- `npm run cohort -- ../ndr_events.jsonl` ingested the supplied 2,000 rows twice through one in-memory desk. Observed 2,000 distinct AWBs, 2,000 cases and 2,000 first messages.
- `npm run challenge` passed **60/60** developer-authored cases with 36 simulated writes and two invalid PINs rejected. The set includes full-sentence confirmations, conflicting weekday and relative dates, conditional consent and colloquial Tamil. These are separate from the 300 provided cases.
- `npm test` passed **54/54** tests. The offline contract fixture sent six write requests for five instructions, including an identical retry, and recorded one event per instruction. The outage suite simulated successful reads during repeated write failures and verified recovery under the original key, including a suppressed STOP contact.
- `npm run build` checked seven public browser assets. The configuration validated against the [Vercel schema](https://openapi.vercel.sh/vercel.json). Local tests exercised the rewrite paths, forwarded origin, chat ticket, bearer token and both evaluator POSTs. Vercel publication is a separate manual step.
- `npm test` covers injected 429, 500 and transport errors, concurrency, restart after commit, mismatched read-back, language switches, opt-out during takeover, permission checks, address recovery, unsafe prompts, date policy, pagination, timer behaviour and both evaluator routes.
- In the browser, took over a simulated case and verified the manual message appeared in the private customer chat. A separate Hindi voice simulation required a second keypad confirmation, went to review after a failed verification, then recovered under the same key. A subsequent customer dispute triggered a read-only dispatch check. No live customer was contacted.

## What remains unproven

No production rollout, conversion uplift, realised saving, successful payment or actual delivery is claimed. Provider calls and optional model responses used test doubles. An opt-out whose remote write cannot be verified still blocks locally. A pending or mismatched action needs investigation. A courier-side correction requires dispatch involvement because the sandbox provides no documented undo endpoint.
