# Dellivery NDR pilot | Discovery note

**Decision for Friday.** Give the Gurugram team a chat queue for missed COD deliveries. Start with shipments that can still be rescued before dispatch. Keep a person responsible for disputed changes, unclear requests and uncertain writes.

## Where the workflow breaks

Ritu owns returns and retention across 2,000 brands. Fatima’s 40-person desk calls from a spreadsheet and reaches about 35%. The courier may mark a return before the desk gets through. Customers need a quick way to correct a problem in their own language. Couriers need one accurate instruction on the next run. Karan’s TMS is the system of record. Brand finance bears ₹150–₹200 for each return.

The brief puts first-attempt COD failures at 18%. That is distinct from the stated 31% RTO baseline. Confirm the latter’s denominator with Ritu before using it for savings projections. The pack has 985 first attempts and 1,015 second attempts, all failures. It cannot establish either population rate.

| Pilot evidence from 2,000 NDRs | Product decision |
|---|---|
| 757 unreachable and 270 deferred | Cover 51.35% with a shared scheduler and different openings. |
| 462 address problems | Retain partial corrections, check six digits and TMS coverage, then read back the full proposal. |
| 266 refusals | Clarify once and confirm return. A courier’s refusal code alone cannot prove customer intent. |
| 245 cash unavailable | Offer a new slot or a TMS-issued payment request. Payment remains pending. |
| 613 missing language preferences | Offer language choices, follow the reply and support Hindi and Tamil scripts. |

## Pilot workflow and limits

Poll the open feed, create one thread per tenant and NDR, and post to the web chat immediately. Confirm material changes in the thread. Offer today through day three in India, excluding Sundays, with morning, afternoon and evening slots. For address corrections require a house identifier, street or locality, landmark and serviceable PIN. Keep the existing city. Verify the saved fields before reporting success. A lost response must never create another courier run.

Send one reminder after 60 minutes of silence, then route to the desk after another 60. These timings are assumptions. A consented test call may replace the reminder. STOP suppresses the contact across that tenant and calls the opt-out API. Acknowledge once per the sample contract. Close abuse calmly. Never negotiate discounts, refunds or free delivery. Keep addresses and phone numbers out of logs and model prompts.

**Excluded from five days.** Broad outbound calling, production WhatsApp delivery receipts, payment processing, intercity rerouting and automatic reversal of a committed booking. The sandbox has no documented undo action. Escalate a wrong booking to dispatch.

## Scorecard and safeguards

| Measure | Definition and decision |
|---|---|
| Speed and reach | Target every eligible NDR messaged within 30 minutes of failure. Measure replies separately. Separate pre-existing backlog, new arrivals and opt-outs. |
| Resolution | Median NDR ingestion to verified business action under 2 hours. Also publish unresolved ages and P90 to avoid hiding hard cases. |
| Reattempt success | Above 70% delivered on the next attempt among completed reattempts. Count outstanding attempts separately. |
| RTO | Four-week goal below 24% from 31%, using the same matured shipment cohort and denominator as the baseline. Compare by brand and failure reason with a concurrent holdout. |
| Economics | Keep channel, infrastructure and desk cost under ₹10 per verified rescue. Also report cost per incremental delivery after courier outcomes mature. |

A verified instruction is an intermediate signal. Delivery and RTO require downstream courier scans. Start with a supervised cohort, review wrong changes daily, and pause the affected action immediately on any duplicate dispatch, post-STOP contact or personal-data leak. Before ramping, confirm dispatch cutoffs, who can correct a booking, opt-out scope across brands and the true contact cost with ops and finance.
