# Talk to Mira in the browser

Run `npm run pilot` from the source root. On Windows use `npm.cmd run pilot`. Open [Talk to AI Agent](http://127.0.0.1:8796/#call) on that computer. A fresh install needs Node 22.13 or later and `npm ci --ignore-scripts`. The ₹0 pilot can reuse existing eligible cached results without issuing paid requests. No new speech account, phone number or Twilio setup is needed.

This is a browser simulation with fictional shipments, demo UPI and a simulated transport ledger. It cannot call a real customer. The **Multilingual reminder** scenario also offers **Simulate no reply** and **Try keypad**. See the [trial feasibility assessment and manual checklist](trial.md).

## A 60-second demonstration

1. Keep **Reschedule a delivery**, **English** and **Hands-free**. In current Chrome open **Audio & privacy options → Check English input**. This uses silence without opening the mic. Wait for **English ready on this device**. Read the disclosure, choose **Talk to AI Agent** and allow microphone access. Headphones help with echo.
2. Wait for **Listening** and **On-device English**. Say “Tomorrow evening, please.” Wait for Mira to read the proposed date and time.
3. Say “Actually, the day after tomorrow in the morning.” Check that both day and window changed. Say “Yes, I confirm” only if the new offer is right.
4. Check **Verified in simulated TMS**, then **View in desk**. One instruction should show the corrected date and morning window. The first proposed slot has no write. Dates follow India time and exclude Sundays. If either relative day falls on Sunday, pick two available dates from the keypad.
5. For a second case choose **Advance payment required** in English. Request a day and time, start the demo payment, fail it and retry. Simulate success. Check that the saved preference comes back as a question. Confirm once. A payment receipt alone never authorises delivery.

**If the browser cannot listen**, try the same link in a current desktop Chrome window. Check microphone permission for the site. Leave the tab visible. **Hold to talk** lets you decide when the turn ends. **Use text instead** and **Keypad** work without a microphone. **Interrupt** stops audio. **Replay** retries sound if autoplay was blocked. **End call** disconnects and leaves an open case available to the desk. **Opt out**, digit 9 or a clear “STOP” blocks further contact. Press the opt-out button if recognition is paused.

## What happens to speech

- Relay asks for a microphone only after a click. It uses a live audio track for recognition and sound level. It creates no microphone recordings and has no audio upload route. The browser can send speech to its recognition service **before** Relay sees text. Use only fictional, non-sensitive speech. Browser speech processing is independent of the Gemini and ElevenLabs switches. See [MDN on recognition services](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API) and [microphone permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
- For English, a [local worker](../public/speech/worker.js) uses the included [Vosk model](https://alphacephei.com/vosk/models) on browsers with WebAssembly, AudioWorklet and DecompressionStream. The first input check or mic session loads about 46 MB from the same origin. The browser may cache those files. Audio stays in memory. The server receives the submitted text. The desk still needs a connection to Relay.
- **Audio & privacy options → Only use on-device recognition** allows the bundled English model or a compatible installed browser pack. Missing local support leaves text and keypad available. Otherwise, browser recognition can use an online service. Hands-free mode retries an empty network failure twice. A dropped utterance goes to review. An explicit STOP still takes priority. A denied permission or disconnected device closes input.
- New calls default to English. Existing cases keep their language. Speech output and browser recognition use `en-IN`, `hi-IN` for Hindi and Hinglish, or `ta-IN`. The included English model is trained for US English. Test real accents on the judging device. Change the language selector or say “Could you speak in Tamil?” An explicit switch restates a pending offer without accepting it.
- Speech recognition pauses during playback. Optional headset interruption watches sound energy locally. Sustained sound cuts playback and starts a new listening turn. It can miss the first word or trigger on loudspeakers. Wait for **Listening** and repeat if needed. The manual interrupt works without the sound detector.
- Interim text stays in the page. Uncertain final results and incomplete corrections go to an editable draft. A clear STOP bypasses the confidence gate. The browser checks likely contact numbers, payment codes and addresses, and the server repeats the checks. Use **Correct an address** to type fictional street, landmark and postal code. Mira asks for on-screen review and never reads back the address. Never enter a real payment PIN, password or OTP.
- The case contains the submitted text needed for support. Timeline labels omit customer speech. Preview rooms expire after 30 minutes of inactivity or a restart. A local operator rehearsal using `--desk` has persistent storage. The demo recognizer is unsuitable for collecting real customer data without a separate privacy review.

## Conversation controls and authority

[CallSession](../public/call-session.js) coordinates [input](../public/listening.js) and [playback](../public/output.js). Each new turn invalidates earlier callbacks. After roughly 14 seconds of silence in hands-free mode Mira checks once. After another 16 seconds of silence the mic closes and a goodbye plays. Mute, hang-up, hiding the tab, a private address step or a failed connection check release the input track. After a temporary disconnect, re-enable the mic manually.

The browser submits text and controls at `/api/cases/{id}/call`. [The server](../src/calls.js) checks ownership, a synthetic shipment, the current session and turn number, the shipment state, policy revision, calendar day and payment version. A chat edit or human takeover invalidates a pending voice offer. A lost confirmation response requires checking the desk. Clients never retry a booking on their own. Sessions stop after nine minutes in the UI and expire after ten on the server, with a 60-step limit. At the 300-action room limit, the customer can still opt out, close the current session or mark a pending browser reminder unanswered.

The [same desk](../src/agent.js) owns local interpretation, business rules and confirmation. Private addresses, refusals, checkout, STOP and explicit confirmations need no remote inference. On eligible indirect time requests the Gemini adapter can look up an existing suggestion using approved words and categorical context. It can suggest a window. Only the validated, confirmed proposal creates a journal entry. The TMS read-back must match before the [spoken reply](../src/spoken.js) announces success. A missing receipt goes to review. An official prepaid request can be pending, independently of the simulated advance ledger.

The [provider controls](hosting.md#provider-controls) block new Gemini and ElevenLabs requests. When **Reuse cached suggestions and voice clips when available** is checked, the browser can request an exact match for the server’s current safe prompt once per step, at most 12 times per call. A matching clip can include timing information for highlighting. A miss uses browser speech. Running `npm run pilot -- --offline` also disables cache lookups. The browser may independently use online recognition or speech synthesis.

For an explicitly simulated invitation, **Simulate no reply** skips the wait for a single synthetic shipment. Silence or a missed reminder never means refusal. **No answer · Send to desk** closes the invitation and routes the shipment to an operator. **Opt out** blocks further contact. A chat reply or takeover before the invitation is answered invalidates it.

A future phone adapter would supply turns and play validated prompts through the same orchestration. Real outbound consent, caller authentication, media routing and delivery receipts need separate approval. The pilot script disables outbound calls and TMS polling.

## Verification

Run from the project root with the pilot already running.

```powershell
node --test test/call.test.js test/browser-call.test.js test/recognition.test.js test/free.test.js test/trial.test.js
$env:RELAY_TEST_ORIGIN = 'http://127.0.0.1:8796'
npm.cmd run trial:check
npm.cmd run probe -- --calls
Remove-Item Env:RELAY_TEST_ORIGIN
```

The tests exercise the real English model with silence and simulate browser events, permissions, clocks, voices and providers. The HTTP probe exercises the running backend with synthetic transcripts and providers disabled for its call. It checks failed payment, successful retry, correction, stale input, duplicate confirmation, and the verified receipt. [Verification notes](verification.md) separate these checks from real provider requests.

### Rebuild the English files only if needed

Normal builds use the checked-in assets. To reproduce them, put the [vosk-browser 0.0.8 package](https://registry.npmjs.org/vosk-browser/-/vosk-browser-0.0.8.tgz) in `client.tgz`, the [small English model](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip) in `us.zip` and the [Apache license](https://www.apache.org/licenses/LICENSE-2.0.txt) in `apache2.txt` in one local folder. Run `node scripts/prepare-speech.js <folder>` with Node 22.17, then `npm run build`. The script verifies pinned downloads, repacks the original model and replaces dynamic JavaScript wrappers. The static check verifies the resulting bytes. Keep the [notices and license](../public/speech/LICENSE.txt) with the assets.

### Manual device checks before judging

| Check | Expected result |
|---|---|
| Fresh browser window | No prompt before starting. Deny once and finish a text conversation. In a separate trial allow access and check for a live changing waveform. |
| Hands-free in each language | Hear the greeting, speak a day, wait for the next question and correct the time. No extra click is needed. The agent never submits its own audio. |
| Headset and hold mode | Interrupt once by button and once by sustained speech with the option enabled. Hold and release a turn. Check volume, mute, replay and speaker-off. |
| Silence and STOP | Let one call go silent until it ends. In a new call say STOP while listening. The browser microphone indicator should clear and the desk should show suppression. |
| Privacy and interruption | Start by text and inspect the separate mic disclosure. Switch tabs during another call. Re-enable manually. Correct a fictional address and check that the mic is off for every private field. |
| Second device | Test a current mobile browser in portrait with its actual speech packs. Use a separately authorised HTTPS build for another device. A phone's loopback address points at the phone. If recognition is missing, verify text and keypad remain usable. |
