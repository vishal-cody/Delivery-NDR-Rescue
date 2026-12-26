# Four minutes with the NDR desk

Open [Relay](https://relay-ndr-pilot.onrender.com) before the meeting so the free server can wake up. Use a private browser window and synthetic cases. Test the browser’s speech voices ahead of time. Keep the [verification record](verification.md) ready if the external sandbox is unavailable.

## 0:00–0:30 · Show the operational problem

“Ritu, your 40-person desk reaches about 35% of customers by phone. We lose the opportunity to fix the delivery when the courier starts a return first. In the 2,000 failures you gave me, 757 customers were unreachable and 270 had asked for another day. Those 1,027 cases made scheduling the first workflow to build.”

## 0:30–1:45 · Lose a response on purpose

1. Start **New simulation → Unreachable**. Check **Lose the first write response** and **Fail the first verification read**. Open **Open chat**.
2. Select an offered future delivery day. Send `shaam` for evening. Change your mind with `subah`. Point to the updated morning proposal. Nothing has been written yet.
3. Send `haan`. The simulator saves the booking, loses the response and fails the first verification. The case needs review. It earns no rescue credit.
4. Choose **Recheck TMS**. Read the date and slot in **Write log**. There is one verified operation, with the same key and a retry. The agent can now confirm.
5. Send `I wanted evening, not morning`. Open **Check status only**. The agent routes the dispute to a person and never creates a second run. This check reads the current shipment and cannot write.

## 1:45–2:40 · Repair an address, then hand off

Create an address case in Tamil. Send `முகவரி தவறு. Flat 23, Lake Road, SBI ATM அருகில், பின்கோடு 60002`. Correct only the PIN with `600020`. Check that the house and landmark survived. Confirm with `ஆம், சரி`. Explain that the simulator checks a small fixture and the live client asks the TMS about serviceability.

On a separate case choose **Take over** and send a desk reply. The customer can see it in chat. Send `STOP` as the customer. Show the disabled composer and opt-out event. No further outreach is allowed, even after a failed opt-out sync.

## 2:40–3:15 · Show a silent customer

Choose **Try voice** on an untouched unreachable simulation. Play the prompt or read the transcript. Press **3** for the next eligible evening. Show that a second confirmation is required, then press **1**. The browser simulates the call. In the provider integration, only an approved, unexpired test destination can receive the one reminder. No phone call is placed in the public demo.

## 3:15–4:00 · Ask for the pilot

Open **Eval lab** and run 60 additional checks. The supplied replay passed all 300 cases, including 11 invalid PINs. There were 130 distinct customer-turn sequences. Describe this as regression evidence. Open **Insights** and edit the cost assumptions. Ask Ritu for a supervised two-brand pilot, a dispatch contact who can correct a booking and final delivery scans.

## If Ritu asks about a wrong reschedule

> Ritu, we booked morning when the customer expected evening. I own the investigation. I’m moving the case to Fatima’s desk and asking dispatch to hold the incorrect run. I’ll compare the last confirmation with the saved instruction and check other bookings from the same flow. I’ll update you in 15 minutes with the scope and dispatch’s response. We won’t issue a second booking. Once dispatch confirms the correction, we’ll update the customer through a permitted channel.

Keep the affected action under manual review. A matched receipt can still encode the wrong customer intent. Compare the customer’s exact turn, the proposal they saw, the consent event and the TMS response. Distinguish a parsing error from a stale confirmation or a later dispatch change. Reproduce it in a test before resuming. The sandbox has no documented cancellation endpoint. Never claim the run is held until dispatch confirms it.

## Scope and week one

| Owner | Decision or measurement |
|---|---|
| Ritu and finance | Agree on the 31% baseline denominator and four-week maturity window. Randomise eligible customers within brand, region and reason to the existing desk or Relay. A customer stays in one arm. |
| Fatima | Review every dispute and a language-stratified sample daily. Track replies, contact within 30 minutes, open cases over two hours, P50 and P90 resolution, escalations and time spent per case. |
| Karan and dispatch | Check slot mismatches, duplicate attempts, failed reads, pending receipts, 429s, 5xx errors and PIN rejection rates. Pause the affected flow on duplicate dispatch, post-STOP contact or exposed customer data. |
| Analytics | Join mature courier scans by AWB. Target over 70% delivered on the next completed attempt and RTO below 24% in the agreed cohort. Report pending cases and the difference from the control arm. |

Polling handles missed webhooks. A small local model plus confirmations keeps unverified decisions out of dispatch. One writer simplifies recovery for five days. Production needs an always-on service, identity-backed operator access, approved messaging and retention policies, and coordinated rate limiting before adding replicas.

**Example for finance.** At ₹0.30 per outbound message, 2,400 messages cost ₹720. Add 80 desk takeovers at ₹12 and ₹320 in fixed costs for ₹2,000 total. With 250 verified rescues, that is ₹8 each. With 70 incremental deliveries, it is ₹28.57 per additional delivery. Both denominators matter. These figures illustrate the decision and do not describe observed savings.
