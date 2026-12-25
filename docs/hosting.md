# Deployment checklist

The feature branch is `feature/rescue-pilot`. The service, CI job and smoke tests work without changing the default branch.

## Render judging preview

1. Connect the public GitHub repository in the [Render dashboard](https://dashboard.render.com/blueprint/new). Choose **feature/rescue-pilot** for the Blueprint branch. Review `render.yaml` and check both resources show the free plan before provisioning. The web service and database must share a region.
2. Keep the generated `STORAGE_SECRET` unchanged. It protects encrypted records and stable tenant and operation identifiers. Losing it makes the database unreadable. Use the generated `OPS_TOKEN` in the sign-in dialog and share it privately with reviewers. Never put these credentials in URLs, repository files or screenshots.
3. The Blueprint enables the grading API. The operator console starts with synthetic cases. For the live feed set `TMS_API_KEY` to a separate sandbox tenant in the web service environment. Never use a grader's key as the desk credential.
4. Verify `GET /healthz`, sign in, inspect the transport indicator and use the external acceptance test. A green health response alone does not validate the TMS. Check which branch and revision Render deployed.
5. At the end of judging disable `ENABLE_EVAL`, revoke sandbox credentials as applicable, then follow the agreed retention policy for database removal. No provider secrets should be in build or access logs.

Render's [free service constraints](https://render.com/docs/free) include spin-down after inactivity and a limited database lifetime. A sleeping service cannot deliver a timed reminder while asleep. Timers check persisted deadlines at startup. Use one always-on replica with durable storage for a live pilot. Review the [Blueprint fields](https://render.com/docs/blueprint-spec) when changing plans. The example does not provision paid resources.

## Storage and recovery

To verify a deployed revision, set `RELAY_TEST_ORIGIN` to its approved HTTPS origin without a trailing slash. Use a fresh disposable TMS tenant, set `ALLOW_SANDBOX_WRITES=yes` and run `npm run smoke`. This transmits that disposable credential only to the sandbox and your chosen deployment. Never point it at a third-party submission. This external mode verifies the five persisted results. The default local mode also injects a dropped HTTP response.

With `DATABASE_URL` configured the app stores encrypted rows in PostgreSQL. A memory mirror supplies fast reads. Before a TMS operation, the write intent and stable operation key must be committed. Each incoming request finishes its state flush before returning. A restarted instance loads the persisted state, checks outstanding writes against the shipment and resumes with the same key when safe. A newer process fences out the older process's next flush, so this is a **single-writer** deployment. Keep database access on a private network or use authenticated TLS.

For a durable Docker host, mount a volume at `/data` and use a fixed 32-byte hex `DATA_KEY`. The same setting works for PostgreSQL. The Render path accepts a high-entropy generated `STORAGE_SECRET` instead. Retain the original key when migrating or restoring data. Changing the key breaks access to older records.

## Optional intent model

Set `AI_PROVIDER=gemini`, `AI_MODEL` to a supported GenerateContent model and `GEMINI_API_KEY` only in the host secret manager. Alternatively set `AI_PROVIDER=ollama` and `AI_MODEL` to a locally installed chat model on the same machine. The Ollama endpoint is restricted to loopback. Default `AI_PROVIDER=local` uses no model service. Example API contracts are documented by [Google](https://ai.google.dev/gemini-api/docs/generate-content/structured-output) and [Ollama](https://docs.ollama.com/api/chat).

The model handles ambiguous, low-confidence turns. Recognized requests, confirmations, STOP, address edits, digits and common PII cues never need the model. It sees a closed vocabulary of delivery words, the language code and a fixed instruction. Unknown words are omitted. Invalid output, errors and timeouts lead to local clarification. The provider can suggest a topic or time window only. It has no write tools or authority to confirm. For privacy review, check `src/interpret.js` and `test/model.test.js` before adding vocabulary.
