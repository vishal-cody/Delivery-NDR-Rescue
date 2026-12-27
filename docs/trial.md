# ₹0 voice demo and Twilio feasibility

**Decision on 27 December 2026** — Use Relay’s browser conversation for judging. Leave telephone dialing disconnected. Twilio lists India for trials, but its outbound trial instructions specify provider templates. A Status Callback reports events. It gives Relay no control over the next spoken prompt. Custom outbound call control remains unverified for this account.

## What the trial allows

| Check | Evidence and consequence |
|---|---|
| Eligibility | [Twilio trial overview](https://www.twilio.com/docs/usage/trials#supported-countries) lists India, a 30-day period and a 75-minute Voice allowance. Calls are limited to verified destinations in the sign-up country. Use the remaining balance shown in Console. A trial quota does not establish that a particular route will connect. |
| India | [Twilio’s India voice guidelines](https://www.twilio.com/en-us/guidelines/in/voice) require an international originating number for a call into India and prior consent. Voice OTP and 2FA are prohibited. A verified +91 destination cannot serve as [the outbound caller ID](https://support.twilio.com/hc/en-us/articles/57566259695003-Using-Verified-India-91-Caller-ID-for-Twilio-Outbound-Calling). A verified trial device gives no consent to contact pilot customers. |
| Call control | [Try out Voice](https://www.twilio.com/docs/usage/trials/try-out-voice) lists four outbound template URLs for speech recognition, text-to-speech, keypad input and audio. The same guide allows a subset of custom TwiML when execution is permitted. The initial instructions must be under Relay’s control to start a dynamic conversation. Status events alone cannot do that. The trial blocks Media Streams and ConversationRelay. |
| Recognition | [Gather](https://www.twilio.com/docs/voice/twiml/gather) supports speech and DTMF with an action URL. A turn can return `SpeechResult`, optional `Confidence` or `Digits`. The local exercise uses one digit, a one-second speech pause, a five-second input timeout and an explicit empty-input callback. Recognition language and model support vary. Hinglish uses `hi-IN` as an approximation. |
| Playback | [Play](https://www.twilio.com/docs/voice/twiml/play) can fetch a supported file such as an MP3. A real deployment would require a reachable, temporary HTTPS media URL for the exact safe prompt. Browser blobs, local paths and provider keys are unsuitable. The trial allows Play or Say inside Gather. A live retrieval and recognition round trip has not been tested. |
| Bounds | [Voice trial limits](https://www.twilio.com/docs/usage/trials/try-out-voice) include ten URL hops, five seconds for TwiML retrieval, 64 KB per TwiML response and ten minutes per call. The local exercise conservatively counts the opening response toward ten. Its processing time excludes transport and carrier latency. |

## Read-only Console checklist

1. Confirm that the selected project still says **Trial** and shows unexpired Voice minutes. Check that the account sign-up country is India.
2. In **Try out Voice → Outbound**, verify the non-Indian trial From number is [paired to the verified +91 sign-up destination](https://support.twilio.com/hc/en-us/articles/53086410432539-Programmable-Voice-Why-Do-Test-Calls-on-New-Trial-Accounts-Fail-With-HTTP-401-Unauthorized). Check the destination’s consent and any geographic restriction warning. Keep all fields unchanged.
3. Inspect the initial **call instructions**. Four sample templates and a **Status Callback** field only establish the template path. Look for explicit permission to supply a custom outbound instruction URL or inline TwiML and use a custom Gather action. An inbound number configuration screen does not establish outbound permission.
4. Stop before saving or dialing. Do not buy a number, attach billing, change geographic permissions, upgrade, call an international test line or attempt to redirect a restricted template.
5. If permission remains uncertain, use the browser demo below. Do not share screenshots with numbers, credentials, full request URLs or shipment data. Never test with graders or real customers.

The project owner confirmed an active trial, minutes remaining and the paired destination. Only Status Callback was identifiable with confidence. The read-only account lookup returned [401 / 20003](https://www.twilio.com/docs/api/errors/20003). This prevents independent account verification. It does not resolve whether custom outbound instructions are enabled. No call was attempted.

## Judge walkthrough

1. Run `npm run pilot` and open [Try scenarios](http://127.0.0.1:8796/#scenarios). Choose **Multilingual reminder**, a language, **Start scenario**, then **Simulate no reply**. This synthetic case skips the waiting period. No number is used.
2. **Answer with mic** asks for browser permission after Relay accepts the invitation. **Use text instead** skips the microphone. Browser speech services can process audio outside Relay. Use fictional details and review the [manual device checks](voice.md#manual-device-checks-before-judging).
3. Ask for tomorrow evening. Change it to the next available morning. Check the read-back and confirm once. Choose **View in desk** and inspect the timeline and the one verified simulated receipt.
4. Start another reminder and select **No answer · Send to desk**. Check the review queue. A missed reminder never authorizes a return. A waiting invitation also expires after three minutes when the desk next processes timers. Try **Opt out** in a fresh case to demonstrate suppression.
5. **Try keypad** is a separate, single-reminder alternative. A normal unanswered shipment still receives one chat reminder and follows the existing escalation policy. The grader and private transport tenants cannot initiate a browser simulation.

## What the build enforces

- Server startup has no Twilio dialer, even with old voice settings. The legacy adapter can run with an injected test double. There is no network route to the trial fixture.
- Gemini and ElevenLabs have no default outbound transport. Only matching, unexpired server cache entries can be reused. Cache misses use local interpretation or browser speech, and the live benchmark flag exits before any provider request. The optional `--offline` pilot flag skips cache lookup as well. Browser speech recognition and synthesis have their own network behavior.
- The reminder shares the single reminder marker, per-contact lock and current policy checks. Answering requires a current invitation. A chat reply, takeover, STOP, expiry or policy change invalidates it. The desk counts real phone attempts separately. Simulations add none.
- All booking authority stays with the same desk, including payment locks, explicit customer confirmation and the TMS read-back. The TwiML exercise hands off private details and payment steps to chat.

## Offline fixture checks

```powershell
npm.cmd run trial:check
node --test test/free.test.js test/trial.test.js
```

[The rehearsal](../scripts/trial.js) feeds synthetic signed form fields into an [in-process fixture](../scripts/trial-fixture.js) with an in-memory ledger and a random secret. The callback and media URLs use the reserved `.invalid` domain and are never requested over the network. An eight-frame silent MP3 checks media handling and expiry. The fixture never synthesizes speech, records audio, posts to Twilio or measures real call quality. The tests cover duplicate approvals, low or missing confidence, changed details, private fields, handoff, opt-out, silence and time limits.

The ₹0 claim concerns additional Twilio, Gemini and ElevenLabs use by this build. Operating costs entered in **Insights** are estimates. No carrier delivery, final RTO reduction or new live provider accuracy is claimed.
