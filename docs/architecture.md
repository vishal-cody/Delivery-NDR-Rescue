# How Relay decides what to write

See the [system architecture](../ARCHITECTURE.md) for the data model, transport recovery and design trade-offs.

Relay runs one Node process with an encrypted case store. The transport management system (TMS) owns dispatch state. An operator can inspect a booking and route a correction to dispatch. The agent cannot reverse a saved booking on its own.

## Turn processing

```mermaid
flowchart TD
  A[Poll open NDRs or look up a grader AWB] --> B[Deduplicate by tenant and NDR]
  B --> C[Open in an allowed language]
  C --> D[Chat, synthetic call transcript or keypad]
  D --> E{STOP or blocked contact?}
  E -->|Yes| F[Block contact and journal opt-out]
  E -->|No| G{Desk has control?}
  G -->|Yes| H[Record incoming reply without automation]
  G -->|No| I[Local language, safety and preference checks]
  I --> J{Indirect and safe to classify?}
  J -->|No| K[Apply current policy and calendar]
  J -->|Yes| L[Bounded model suggestion or local clarification]
  L --> K
  I --> M[Compare customer account with original report]
  M --> N[Copilot and desk review]
  K --> O{Ready to propose?}
  O -->|Missing information| D
  O -->|Payment lock| P[Demo checkout or official payment route]
  P -->|Eligible again| K
  O -->|Allowed| Q[Read back exact proposal]
  Q -->|Edit| D
  Q -->|Explicit confirmation| R[Recheck permissions and journal one instruction]
  R --> S[Idempotent write and independent TMS read]
  S -->|Conflict or unavailable| N
  S -->|Match| T[Verified instruction and timeline]
```

[Desk](../src/agent.js) serialises actions per tenant and contact. Message counts reject stale quick replies. STOP still works on a stale turn and while a person owns the case. It ends a simulated call, cancels a pending demo payment, suppresses further outbound contact and records a separate opt-out operation. Customer abuse closes the automated thread. A discount or refund request never reaches a generative reply.

## Authority and privacy

| Boundary | Allowed data and effects |
|---|---|
| Operator console | The protected workspace requires its server token outside local simulation. It contains chat text needed for handling. Public rooms use separate in-memory stores and opaque tokens. Each customer link requires the matching case ticket. |
| Gemini cache | Sensitive turns are rejected. The cache key uses approved words and categorical context. Grading conversations bypass this path. An eligible synthetic turn may reuse a matching suggestion. A miss triggers local clarification. |
| Model output | Exact category schema for topic, secondary topic, time window, relative day, possible cause and uncertainty. Relay also accepts the legacy two-field adapter. No generated text, dates, acceptance, prices, addresses or executable writes are accepted. The local calendar supplies actual dates. A cause needs corroboration in local evidence. |
| Voice | The browser owns the microphone and can use a browser speech service after disclosure. Relay receives text and stores no microphone audio. An exact server-generated prompt may match an existing ElevenLabs clip. Otherwise the browser speaks the safe text. Private address review stays on screen. |
| Review | A possible mismatch raises a flag. Only an operator in control can record a finding or policy-permitted exception. Justifications are stored in the encrypted case. Event labels omit the reason text. The original courier report never changes. |
| Persistence | The existing AES-GCM vault holds case data, configuration, provider counters and bounded caches. SQLite is the local store. PostgreSQL is authoritative when configured. A generation check fences old writers after restart. Public cases remain ephemeral. |

The single operator token is suitable for this pilot. Its operator name is a desk label. Production needs individual identity, role-based approval, access audit, data retention and independent dispatch evidence. A model’s interpretation alone is insufficient to exempt a shipment.

## Browser calls

The [call coordinator](../public/call-session.js) alternates listening, processing and playback. The [call service](../src/calls.js) validates a synthetic case, room, session and current turn inside the same per-contact queue as chat. The previous proposal expires on a correction, policy change, calendar rollover, payment change, takeover or competing channel edit. A voice request contains only an action, session and step. The server checks the current template again after cache lookup. A terminal success requires an independent match in the simulated TMS.

The [voice guide](voice.md) covers device support. The [trial assessment](trial.md) covers the disconnected phone adapter, signed fixtures and browser reminders. The production TMS and grading tenants cannot open this browser channel.

## Payment and exactly one retry

```mermaid
sequenceDiagram
  participant Customer
  participant Desk as Relay
  participant Case as Encrypted case
  participant TMS as Transport simulator
  Desk->>Case: Read brand, attempt_no, exceptions and current payment
  Customer->>Desk: Suggest evening and online payment
  Desk->>Case: Save preference without consent
  Customer->>Desk: Start demo UPI with current revision
  Desk->>Case: Record pending, clear old proposal
  alt Simulated failure or cancellation
    Desk->>Case: Record result and re-evaluate COD eligibility
    Customer->>Desk: Start a new demo attempt
  end
  Customer->>Desk: Simulate success
  Desk->>Case: Record success only on demo ledger
  Desk->>Customer: Read back eligible day and window
  Customer->>Desk: Confirm this proposal
  Desk->>Case: Persist one prepared operation with stable key
  Desk->>TMS: Submit reattempt using that key
  TMS--xDesk: Response lost after success
  Desk->>TMS: Read shipment or retry identical operation
  TMS-->>Desk: Compare status, date and window
  Desk->>Case: Mark verified or route to reconciliation
```

- The default permits COD. Each brand can recommend or require payment starting at failure 1, 2 or 3. The threshold is inclusive. Address exemptions use the original reason. Courier exemptions need a recorded desk finding. Justified manual exceptions are tied to the policy version.
- A pending checkout pauses scheduling even when advance is optional. A failed or cancelled mandatory checkout stays locked. A successful simulation unlocks booking but cannot schedule it. The revision combines policy version, payment revision and message count. Duplicate or stale submissions are rejected. Retrying is bounded to 15 attempts per case.
- Only simulation cases can use this ledger. A transport tenant never accepts a demo receipt. An official payment-link request uses the original one-business-operation contract. A pending link is not proof of payment. Real settlement and a subsequent booking on the same NDR would require a new provider contract and reconciliation flow.
- Reconciliation reads first. If an existing instruction matches, Relay verifies it. Otherwise, a replay uses the saved key and rechecks current permissions, calendar and lock. Conflicting receipts go to the desk. A dispute on a verified booking permits a read-only check and a manual dispatch escalation.

## Measurement

A verified rescue is a recorded reattempt, address update or prepaid request with a matching TMS read. The headline percentage uses contacted shipments. Cost and assisted counts exclude disputed instructions. A model-assisted booking must use the suggested slot and have a verified receipt. Returned parcels count as resolved, and never as rescues.

Payment stages count shipments once per stage. Failed and retried sets can overlap. Brand rescue share uses that brand’s NDRs. Repeat means attempt number above one. Risk indicators list the evidence for review or a watch condition, without assigning probabilities. The freight illustration multiplies undisputed verified reattempts and address changes by ₹150–₹200. Measure realised impact against a concurrent control after final courier scans.
