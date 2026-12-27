# Publish the desk on Vercel

The [live Render desk](https://relay-ndr-pilot.onrender.com) works on its own. The optional Vercel deployment serves the same desk and private chat on a second URL. Keep the API, timers, PostgreSQL connection and tenant credentials together on Render. The evaluator should use the Render URL directly to avoid an extra proxy timeout during a slow TMS retry.

## Deploy this branch manually

Release the matching backend on Render first. The conversational frontend expects the scenario list, decision controls, payment ledger, server-side speech and `/api/cases/{id}/call` routes. A fresh clone will contain this build only after the authorised push. Vercel publication remains a separate manual step.

Use Node 22.13 or newer. For the prepared `Relay-english-vercel.zip`, extract into a clean folder, open the directory containing `vercel.json` and run `node scripts/check-static.js`. After the matching backend is live, run `npx vercel@latest --prod` in that directory. The archive includes the static client, its English speech assets and build configuration. Run backend tests and the public probe from the full source. On the final HTTPS origin, open `/#call` in a top-level tab, run **Audio & privacy options → Check English input** and repeat the [manual device checks](voice.md#manual-device-checks-before-judging). Keep the files under `public/speech/` together. The model is compressed internally and the browser decompresses it once.

For a fresh checkout after release, use these commands.

```powershell
git clone --single-branch --branch feature/rescue-pilot https://github.com/vishal-cody/Delivery-NDR-Rescue.git
cd Delivery-NDR-Rescue
git branch --show-current
node scripts/check-static.js
npx vercel@latest --prod
```

If you already have the feature branch checked out, start with `git branch --show-current` inside the folder containing `vercel.json`. Confirm it says `feature/rescue-pilot`. The [Vercel deploy command](https://vercel.com/docs/cli/deploy) publishes the checked-out files. Choose your own account, a new project and the current directory `./`. Use a free personal project if eligible. Keep the repository separate from the folder containing the private pilot pack.

| Setting | Value |
|---|---|
| Framework | Other |
| Root | Repository root, containing `vercel.json` |
| Installation | Skipped. The build only needs Node built-ins. |
| Build | `node scripts/check-static.js` |
| Output | `public` |
| Environment variables | None |

The [project configuration](https://vercel.com/docs/project-configuration/vercel-json) supplies these settings. With a Git import, check the selected branch before promoting a deployment. The default `main` branch contains an earlier version. Never copy the operator token, TMS keys, storage key, database URL or provider credentials into a Vercel build.

## Verify the URL

1. Open the assigned `https://…vercel.app` URL in a private browser window. Allow Render to wake up. Open **Try scenarios → Second failure & retry** and **Open chat**. Fail a demo payment, retry and select a slot. Check that only the confirmed booking appears in the write log. Inspect **Insights** for the simulated conversion. Open **Multilingual reminder**, choose **Simulate no reply** and verify the ₹0 browser simulation label.
2. Visit `/healthz` on both hosts. Confirm that `ok` is true and both show the same backend revision. Open `/api/desk` in a new tab with no credentials. A 401 response containing `preview: true` is expected.
3. For a full check, run the commands below from the checkout with your actual URL. Omit the trailing slash. This creates an isolated simulation, checks that evaluation is enabled with an invalid empty request, and runs the two replay suites. It sends no SMS, payment request or phone call.

```powershell
$env:RELAY_TEST_ORIGIN = 'https://YOUR-PROJECT.vercel.app'
node scripts/probe.js
Remove-Item Env:RELAY_TEST_ORIGIN
```

## How routing works

[External rewrites](https://vercel.com/docs/routing/rewrites#rewrites-to-external-origins) forward `/api/*` and `/healthz` to `https://relay-ndr-pilot.onrender.com`. The browser always requests relative paths. Chat tickets stay in the URL fragment until the chat sends them in a POST body. Use the default `.vercel.app` hostname for the public simulation. Sign in to the protected workspace only on Render. There is no cross-origin browser API or second worker to configure.

If the static page opens but the queue is empty, check the Render health route first. A cold start can take around a minute. For a 404 check the project root, branch and rewrite destinations. A custom frontend domain needs an explicit origin rule and a new integration test before use. If the Render hostname changes, update both destinations and the routing test before publishing again.
