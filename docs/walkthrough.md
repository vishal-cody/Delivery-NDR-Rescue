# Four minutes with the NDR desk

Run `npm run pilot` from the candidate folder. Open [Try scenarios](http://127.0.0.1:8796/#scenarios) in a fresh browser window. Use the [hosted desk](https://relay-ndr-pilot.onrender.com) after the matching release is live and **Try scenarios** appears. Keep the [verification record](verification.md) handy. Each scenario runs against synthetic shipments in this room.

## 0:00–0:50 · Disputed refusal

“Ritu, your 40-person team reaches about 35% of customers by phone. A return costs the brand ₹150–₹200. This courier recorded a refusal. Let’s hear what the customer says.”

Choose **Disputed refusal → Send example**. Read the Hinglish reply. In **Copilot**, point to the original scan, the reported shortage of change, the evening preference and willingness to pay online. The customer still wants the parcel. The discrepancy goes to the desk for independent review. Show the payment lock on this second failure.

## 0:50–1:50 · Second failure & retry

1. Choose **Try scenarios → Second failure & retry → Open chat**. Nila Home requires advance payment from the second failed attempt. Show the amount, brand and demo UPI label.
2. Press **Start demo payment**, then **Fail**. The calendar stays locked. Press **Retry payment → Simulate success**. Expand the receipt to show both attempts. No money moves.
3. Pick a valid future day and **evening**. Read back the proposal. Press **Yes, confirm** once. Return to the desk and show one verified reattempt on the shipment timeline. The simulated payment history lives separately from the courier instruction.

## 1:50–2:45 · Lost TMS response

1. Start **Lost TMS response**. Select an offered delivery day. Send `shaam`, then change the time to `subah`. The proposal should now show morning.
2. Send `haan`. The simulator saves the booking, loses the response and fails the first verification. The case needs review and earns zero rescue credit at this stage.
3. Choose **Recheck TMS**. Read the date, window and key in **Write log**. There is one verified instruction, despite the retry. Show the corresponding sandbox evidence if asked.

## 2:45–3:30 · Ask the agent to interpret an indirect request

In **When work finishes**, select English and use **Send example**. Show local clarification if there is no cached suggestion. A proposed window still needs a day and explicit confirmation.

“In an earlier benchmark with 16 synthetic conversations, the local flow matched seven targets. With Gemini on seven selected turns, Relay matched thirteen overall. One breakfast request produced an evening suggestion. That is why the customer sees the actual time before dispatch.”

## 3:30–4:00 · Ask for the pilot

Open **Insights**. Show the demo payment funnel, one brand’s verified instructions and the editable cost assumptions. Explain that the freight figure assumes every eligible action averted a return. Ask Ritu for a supervised two-brand pilot, a dispatch contact and final scan data.

## If judges want to try another flow

**Address and PIN.** Create an address case in Tamil. Send `முகவரி தவறு. Flat 23, Lake Road, SBI ATM அருகில், பின்கோடு 60002`. Correct only the PIN with `600020`. Check that the house and landmark survived. Confirm with `ஆம், சரி`. The simulator checks a small fixture and the live client asks the TMS about serviceability.

**Conversational call.** Open [Talk to AI Agent](http://127.0.0.1:8796/#call). Keep English and run **Check English input** under **Audio & privacy options**. Read the notice, start the call and wait for **Listening**. Try “Tomorrow evening,” then “Actually, the day after tomorrow in the morning.” Point to the changed date and window. Confirm only the revised offer. Open **View in desk** to show one verified instruction. To demonstrate Hinglish, select it explicitly. See [voice rehearsal and fallback controls](voice.md).

**No reply.** Choose **Multilingual reminder → Simulate no reply**. The reminder stays in the browser. Choose **Use text instead**, correct a delivery date, confirm it and open the timeline. Repeat with **No answer · Send to desk**. Explain why [custom outbound call control remains unverified on the trial](trial.md).

**Keypad reminder.** In **Multilingual reminder**, pick a language and choose **Try keypad**. Press Play to hear the menu. Press **3** for evening, review the second prompt and press **1** to confirm. A chat reply interrupts this reminder. The browser uses device speech when ElevenLabs is unavailable.

**Takeover and STOP.** In **Takeover & STOP**, choose **Take over** and send a desk reply. Check the private chat. Send `STOP` as the customer. Show the disabled composer and opt-out event. The contact stays blocked even if the remote sync fails.

**Brand settings.** Edit Nila Home under **Policies** and move the threshold to three. In **New simulation**, compare failed attempts two and three with the same brand and reason. Use a fresh room to restore all demo presets.

**Evaluation.** Run the 60 challenges in **Eval lab**. The supplied replay passed 300 cases, including 11 invalid PINs. The pack has 130 distinct customer-turn sequences. It provides regression coverage.

## If Ritu asks about a wrong reschedule

On the reconciled morning booking, send `I needed evening. You booked the wrong time.` Select **Check status only** and compare the receipt with the last confirmation.

> Ritu, we booked morning when the customer expected evening. I own the investigation. I’m moving the case to Fatima’s desk and asking dispatch to hold the incorrect run. I’ll compare the last confirmation with the saved instruction and check other bookings from the same flow. I’ll update you in 15 minutes with the scope and dispatch’s response. We won’t issue a second booking. Once dispatch confirms the correction, we’ll update the customer through a permitted channel.

Keep the affected action under manual review. A matched receipt can still encode the wrong customer intent. Compare the customer’s exact turn, the proposal they saw, the consent event and the TMS response. Distinguish a parsing error from a stale confirmation or a later dispatch change. Reproduce it in a test before resuming. The sandbox has no documented cancellation endpoint. Never claim the run is held until dispatch confirms it.

## Scope and week one

| Owner | Decision or measurement |
|---|---|
| Ritu and finance | Agree on the 31% baseline denominator and four-week maturity window. Randomise eligible customers within brand, region and reason to the existing desk or Relay. A customer stays in one arm. |
| Fatima | Review every dispute and a language-stratified sample daily. Track replies, contact within 30 minutes, open cases over two hours, P50 and P90 resolution, escalations and time spent per case. |
| Brand operations | Measure discrepancy flags upheld after independent review, opt-outs, checkout abandonment and COD exceptions by attempt and language. Review every wrong slot and every post-payment booking failure. |
| Karan and dispatch | Check slot mismatches, duplicate attempts, failed reads, pending receipts, 429s, 5xx errors and PIN rejection rates. Pause the affected flow on duplicate dispatch, post-STOP contact or exposed customer data. |
| Analytics | Join mature courier scans by AWB. Target over 70% delivered on the next completed attempt and RTO below 24% in the agreed cohort. Report pending cases and the difference from the control arm. |

Scheduling came first because 757 unreachable cases and 270 requests for a later date covered 51.35% of the 2,000 NDRs. Polling handles missed webhooks. A single writer simplifies recovery within five days. Simulating payments lets us test lock and consent behaviour while the TMS supports one business operation per NDR. Production needs settlement reconciliation, an always-on service, identity-backed operator access, approved messaging and retention policies, and coordinated rate limiting before adding replicas.

**Example for finance.** At ₹0.30 per outbound message, 2,400 messages cost ₹720. Add 80 desk takeovers at ₹12 and ₹320 in fixed costs for ₹2,000 total. With 250 verified rescues, that is ₹8 each. With 70 incremental deliveries, it is ₹28.57 per additional delivery. Both denominators matter. These figures illustrate the decision and do not describe observed savings.
