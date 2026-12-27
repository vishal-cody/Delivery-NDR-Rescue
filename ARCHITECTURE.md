# Relay architecture

[README](README.md) · [Turn and payment sequence diagrams](docs/architecture.md) · [Deployment](docs/hosting.md) · [Verification](docs/verification.md)

The transport management system (TMS) owns dispatch state. Relay owns the conversation, customer consent, outbound instruction journal and evidence shown to operators. A customer can change a proposal freely until confirmation. After a verified write, a correction goes to a human.

## System diagram

```mermaid
flowchart TD
  TMS["Sandbox TMS"] -->|Open NDR pages| Poll["Poller"]
  Judge["Evaluator with sandbox key"] -->|AWB lookup and turns| API["Node HTTP server"]
  Poll --> Desk["Desk · per-contact queue"]
  API <--> Desk
  Web["Ticketed customer chat"] <--> API
  Ops["Ops console"] <-->|Timeline, takeover, recheck| API
  Room["Isolated preview and browser voice"] <--> API
  Tick["Reminder and recovery timer"] --> Desk
  Desk <--> Rules["Language, safety, calendar and brand rules"]
  Desk <--> Vault["Case store and instruction journal"]
  Desk -->|Confirmed action or opt-out| Adapter{"Tenant transport"}
  Adapter -->|Sandbox| Client["Rate-limited TMS client"]
  Client -->|Write and read back| TMS
  Adapter -->|Preview| Sim["Room simulator and fault injection"]
  Sim -->|Receipt| Desk
  Client -->|Receipt or uncertainty| Desk
```

### Entry points and isolation

- **Operations.** [The server](src/server.js) can poll open NDRs with the configured key. It follows `next_page` in batches of 50, guards against repeated pages and flushes progress between pages. A repeat NDR in the same tenant reuses its case.
- **Evaluation.** `POST /api/eval/conversations` reads the requested AWB with the supplied key. `POST /api/eval/conversations/{id}/messages` processes a turn and waits for any resulting write and verification attempts. See the [JSON contract](README.md#evaluator-contract).
- **Preview.** Public visitors receive separate in-memory rooms. Chat, browser calls and the desk share a room’s simulated shipments. Fault injection and the [demo payment ledger](src/payments.js) stay inside simulation. A demo receipt has no authority in a sandbox tenant.

## Data model

These are logical records. The [store](src/store.js) saves encrypted values by key in a vault. Each case carries its conversation and operation history. SQLite serves local runs and PostgreSQL supports a durable hosted writer. A preview disappears when its room expires or the process restarts.

| Record | Identity and relationships | Purpose |
|---|---|---|
| Tenant | Transport context associated with a sandbox key or simulator | Separates credentials, policies, shipments and opt-outs. |
| Shipment and NDR | AWB identifies the shipment. Tenant plus NDR identifies the failure. | Preserve the original reason, attempt number and brand across edits. |
| Contact | Tenant-scoped contact reference, potentially shared by several cases | Serialise turns and suppress outreach after STOP. |
| Conversation | Conversation ID for a case, with a separate customer ticket | Track language, owner, messages, reminder state, current proposal and resolution timestamps. |
| Brand policy | Tenant, brand and policy version | Bound permitted actions, language, tone, payment thresholds and exceptions. |
| Instruction | Stable reference derived from tenant, NDR, action and payload | Keep the prepared request, retry identity and verification outcome together. |
| Timeline | Ordered events within a case | Explain a proposal, takeover, write, failed check or subsequent dispute. |
| Demo payment | Case and payment revision | Keep simulated checkout attempts distinct from dispatch and invalidate stale submissions. |

## How a turn becomes an instruction

1. [Desk](src/agent.js) serialises turns per contact. STOP takes precedence over stale replies and human takeover. It suppresses contact locally, cancels pending simulation activity and journals the opt-out. A desk-owned case records other incoming messages without an automated reply.
2. [Local interpretation](src/understand.js) combines character trigrams with multilingual parsing. [Templates](src/words.js) handle missing details, abuse, unsupported promises and confirmation in English, Hinglish, Hindi and Tamil. One reminder is eligible on an unanswered case.
3. [Policy checks](src/policies.js) constrain the action. The calendar supplies eligible Indian delivery dates. Address correction uses a serviceability lookup and collects the address and landmark. An edit replaces the previous proposal.
4. The customer confirms the exact read-back. Relay rechecks eligibility and persists the prepared instruction before sending it. The TMS response and subsequent read determine what the customer and desk see.

## Write recovery

[Transport](src/tms.js) limits each key to 29 attempts in a rolling minute. Background work stops taking capacity at 20, leaving room for chat. Retries count against the same budget. Requests have an eight-second timeout and up to five attempts. Network failures, HTTP 408 and server errors use backoff with jitter. HTTP 429 honours `Retry-After`. Permanent client errors stop the retry loop.

| Internal action | TMS route suffix | Evidence expected in the shipment or timeline |
|---|---|---|
| `reattempt` | `/reattempt` | `REATTEMPT_SCHEDULED` with the intended date and window |
| `address_update` | `/address` | `ADDRESS_UPDATED` and matching address fields including PIN and landmark |
| `prepaid` | `/payment-mode` | `PAYMENT_LINK_SENT`, with settlement still unknown |
| `rto` | `/rto` | `RTO_CONFIRMED` |
| `opt_out` | `/opt-out` | `CUSTOMER_OPTED_OUT` |

**Lost response.** Every retry of a prepared operation carries the same `Idempotency-Key`. Relay independently reads the shipment and compares action-specific fields. A matching read verifies the instruction even if the original acknowledgement never arrived. If verification is unavailable, the case stays visible for review.

**Restart or manual recheck.** Read first. A match finishes recovery. A conflicting instruction requires operator review. An eligible retry reuses the saved key after checking current constraints. This depends on the TMS honouring idempotency and the journal surviving restart.

**Wrong slot after verification.** Preserve the original receipt, flag the dispute and route it to dispatch. A status check is read-only. See the [dispute regression tests](test/dispute.test.js) and [detailed recovery sequence](docs/architecture.md#payment-and-exactly-one-retry).

## Trade-offs

| Decision | Benefit | Cost and next step |
|---|---|---|
| One Node writer and per-contact queues | Chat, takeover and recovery share a consistent order. A generation check fences stale writers. | Multiple active replicas would need shared coordination and distributed rate limits. A sleeping host delays timers. |
| Local decisions and bounded templates | The ₹0 pilot needs no fresh provider generations. Model suggestions cannot grant consent or write to dispatch. | Indirect phrasing can require clarification. Review misses with native speakers before expanding coverage. |
| Protected case history and restricted model inputs | Operators can investigate disputes. Raw conversations, addresses and phone numbers stay out of logs and model prompts. | Individual operator identity, retention limits and access audits remain rollout work. See [privacy boundaries](docs/architecture.md#authority-and-privacy). |
| Browser speech and simulated checkout | Judges can exercise corrections, failures and retries without calling a phone or moving money. | Browser recognition may use an external speech service unless restricted. Real channel delivery, calling consent and payment settlement need separate integration. |
| Verified instructions as the pilot metric | [Insights](src/operations.js) can report results immediately with a traceable denominator. | Compare final courier scans against a control cohort before claiming delivery lift or ₹ savings. See [week-one measurement](docs/discovery.md). |
