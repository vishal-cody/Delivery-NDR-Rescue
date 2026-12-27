# Hosting and operations

[Live desk](https://relay-ndr-pilot.onrender.com) · [Health](https://relay-ndr-pilot.onrender.com/healthz) · [Static frontend on Vercel](vercel.md) · [Configuration template](../.env.example)

## Render judging deployment

The Singapore [Blueprint](../render.yaml) uses one free Docker web service and a free private PostgreSQL database on `feature/rescue-pilot`. `PUBLIC_DEMO=true` gives visitors separate synthetic rooms. `ENABLE_EVAL=true` enables the two exact grading POSTs with the grader's own sandbox key. Visitors do not need the operator token. The operator workspace and grading cases persist in PostgreSQL. Public simulations deliberately expire after 30 idle minutes or a restart.

- Check the service’s deployed commit against the branch after CI passes. [Render deploys](https://render.com/docs/deploys) require a connected Git provider for automatic updates. For a public Git URL, manually deploy the latest commit after checking that another deploy is not already running.
- The [free tier](https://render.com/docs/free) sleeps after 15 minutes without traffic. The service checks persisted deadlines after waking. A sleeping instance cannot send a reminder on schedule. The free database has a limited lifetime. The current instance is scheduled to expire on **24 January 2027**. Plan a data migration or retire the demo before expiry. No paid resources are provisioned by this configuration.
- A healthy `GET /healthz` verifies application readiness and exposes the short revision when available. Separately verify TMS reads and writes. For the protected desk, open the profile on the Render origin and use the private `OPS_TOKEN`. Use individual identities and role permissions before a real rollout.
- To reproduce on a separate workspace, create a [Blueprint](https://dashboard.render.com/blueprint/new) from this branch. Confirm the [Blueprint settings](https://render.com/docs/blueprint-spec), database region, access controls and plan before creating resources. Never regenerate `STORAGE_SECRET` against an existing database.

## Public check without live writes

```powershell
$env:RELAY_TEST_ORIGIN = 'https://relay-ndr-pilot.onrender.com'
npm.cmd run probe
```

This tests a synthetic room, both replay suites, an empty evaluator request, a simulated voice decision, a lost response, a failed verification, a read-only dispatch check and a private chat. It does not prove the upstream sandbox is accepting writes.

## Acceptance with actual sandbox writes

Only use a disposable pilot tenant. The following command changes five previously untouched mock shipments through the deployed HTTP hooks. Never point it at an untrusted URL. If the sandbox cannot provision a key, stop and retry later. Do not put the key in source, logs, screenshots or shell history.

```powershell
$ErrorActionPreference = 'Stop'
$base = 'https://d2fx6o52qv8n2b.cloudfront.net'
$tenant = Invoke-RestMethod -Method Post -Uri "$base/v1/sandbox/tenants" -ContentType 'application/json' -Body '{"name":"relay-disposable"}'
if (!$tenant.api_key) { throw 'Sandbox provisioning failed' }
$env:TMS_API_KEY = $tenant.api_key
$env:ALLOW_SANDBOX_WRITES = 'yes'
$env:RELAY_TEST_ORIGIN = 'https://relay-ndr-pilot.onrender.com'
try { npm.cmd run smoke } finally {
  Remove-Item Env:ALLOW_SANDBOX_WRITES,Env:TMS_API_KEY,Env:RELAY_TEST_ORIGIN -ErrorAction SilentlyContinue
  Remove-Variable tenant
}
```

Omit `RELAY_TEST_ORIGIN` in a fresh shell to run both routes on loopback. Local acceptance additionally discards the first successful reattempt response. The script compares each TMS timeline with a read before confirmation. It checks the exact date and slot, invalid and corrected PINs, address fields, payment request, return and opt-out. It can cross the sandbox's one-minute rate window. Treat timeouts or an unverified receipt as unresolved and inspect the same operation before another attempt.

## Private polling and recovery

1. Set `TMS_API_KEY` to a dedicated sandbox tenant for the private desk. This enables paginated polling and hides simulation controls in that workspace. Public rooms remain synthetic. Never use a grader key for polling.
2. Keep the generated `STORAGE_SECRET`, `OPS_TOKEN` and `DATABASE_URL` on the server. A separate local deployment can use a fixed 32-byte hex `DATA_KEY` instead of `STORAGE_SECRET`. Keys must remain stable across restarts. A new key cannot open earlier data.
3. With `DATABASE_URL` the app stores encrypted records in PostgreSQL with an in-memory SQLite mirror. The durable write intent is flushed before calling the TMS. A new process fences older writers. Use one replica and private database networking or verified TLS. For SQLite on a separate Docker host, use a persistent volume at `/data` writable by the container’s node user.
4. In **Write log**, investigate unresolved actions. **Check status only** reads the saved fields. **Recheck TMS** reads first and can replay a pending request under its original key when safe. An acknowledged conflicting action or disputed slot needs dispatch review. STOP keeps blocking locally during a transport outage.
5. Before production add an ingress request budget and authentication appropriate to the channel. Disable body and credential logging. Treat chat links and opaque evaluator IDs as private. At judging close disable `ENABLE_EVAL` and `PUBLIC_DEMO`, retire test credentials and apply the agreed retention schedule.

## Provider controls

The default server uses local classification and browser speech. This build cannot create a Twilio dialer or initiate Gemini or ElevenLabs requests. Do not add provider credentials for a new installation. Keep any existing credentials outside Git, Vercel and all published artifacts.

`npm run pilot` binds to loopback on port 8796. It disables TMS polling and uses separate local storage. `npm run pilot -- --offline` additionally disables cached Gemini and ElevenLabs results. `npm run pilot -- --desk` opens a persistent synthetic operator desk on loopback. Use fictional input only.

| Setting | Effect in this build |
|---|---|
| `AI_PROVIDER` | `local` is the default. Existing `gemini` configurations can read eligible cached suggestions. `ollama` is the existing same-host adapter. |
| `AI_MODEL`, `ELEVENLABS_VOICE_ID` and `ELEVENLABS_MODEL_ID` | Identify matching server cache entries. No fresh audio or remote model request is issued. |
| `PROVIDER_DEMO_ENABLED` | Allows matching cached results in public simulation rooms. Defaults to off under `npm start`. |
| Legacy provider limits | The runtime forces both service and room allowances to zero. Tests can inject a fixture transport to verify the older metering logic. |
| `VOICE_ENABLED` | Cannot enable dialing. Timed reminders on real transport cases remain in chat. |

Only unexpired exact matches in the encrypted cache can be replayed for up to 24 hours. The fixed **When work finishes** example and safe timing requests during a synthetic browser call may retrieve a cached suggestion. Ordinary public chat and evaluator conversations stay local. A call can request audio for the current server-approved prompt once per step, up to 12 steps. A miss uses browser speech. The old live benchmark flag is blocked. See the [account checklist and fixture test](trial.md).

Costs are estimates. Set `MESSAGE_INR`, `TAKEOVER_INR`, `VOICE_INR`, `FIXED_INR` and `SPEECH_PER_1K_INR` to your own prices. Use `MODEL_INR` per request or set `MODEL_INPUT_PER_MILLION_INR` and `MODEL_OUTPUT_PER_MILLION_INR` for token-based pricing. Token rates take precedence. In **Insights**, per-tab edits let judges explore assumptions without changing any server settings. Unknown rates are omitted from the estimate.

Before public use check the voice and account rights. The simulator links to [elevenlabs.io](https://elevenlabs.io). The [ElevenLabs publishing guidance](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform) explains attribution and commercial-use restrictions. Use the browser fallback if the intended use exceeds the available license.

## Conversational browser calls

Serve the [call screen](voice.md) on loopback or HTTPS. Browser recognition may use an external speech service. The user sees the disclosure before enabling a microphone. An installed local pack permits on-device recognition. Browser speech support varies by device. No server audio input, storage permission, new API key or telephony configuration is required. Use only fictional inputs.

For a matching release, set `RELAY_TEST_ORIGIN` to the origin and run `npm run probe -- --calls`. This checks a synthetic call, corrected payment flow, simulated reminders and STOP. The verification uses transcript input and requires no provider credits. Check permission, playback and interruptions separately on the demonstration device.

## Optional voice reminder

In **Multilingual reminder**, choose **Simulate no reply** to offer a synthetic in-browser reminder, or **Try keypad** for the original menu. A chat reply or takeover withdraws a pending invitation. Neither path dials a phone. See [the trial checklist](trial.md) for the distinction between an outbound instruction URL and a Status Callback.

The legacy DTMF adapter is tested with an injected double. No environment setting can construct a network client in this build. Run `npm run trial:check` for signed, synthetic Gather and Play fixtures.
