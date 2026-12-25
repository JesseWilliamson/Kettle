# Fillament · Build app preview

Fillament can now work on an entire small web project in one disposable Modal Linux VM per run. The installed app and browser run inside the VM. The single-owner scheduler, encryption key, GitHub access and Ollama model stay on the private runner. The runner must remain online while you close the client. No live deployment, public URL, paid sandbox or new account is included.

## Start

1. Extract the runnable package. Follow computer/README.md for Node 24, the local vault key and private runner. Install Python 3.12 and follow computer/MODAL.md to install the pinned Modal client and configure the host environment. The 45-second limit in that guide applies to the earlier single-command mode only.
2. Before enabling remote jobs set a budget in the provider account. Configure a local Ollama coding model that supports JSON and a 16K context. Start with a synthetic project and keep other credentials off the host. Set KETTLE_ENABLE_MODAL=1 and KETTLE_ENABLE_APPS=1 on the runner alongside the Modal credentials and Python interpreter path. Restart the private runner. The flags indicate configuration only.
3. Open the runner address and choose AI chat → Chat settings → Bot computer. Connect with the terminal key. In Execution choose Build app. Select New app, GitHub or Continue. Enter the model name, describe the outcome and how to verify it, then Save and Run now. Builds are manual. Once started the browser can close. Pause stops the run and requests VM termination. Check the provider dashboard if a shutdown is unconfirmed.
4. Inspect the build log and enlarge the screenshot. Download your workspace before switching projects. Continue project restores the latest exported files, excluding installed dependencies, build folders and common secret files. Reinstall dependencies as needed. One saved archive per bot is retained. An incomplete build can save partial progress. Cancellation or abrupt VM loss can discard unsaved changes.

## Example assignment

Build a small Kanban app with Node's built-in HTTP server and a vanilla JavaScript interface. Persist tasks locally. Give each task a move button. Write an API integration test and a build check. Use npm run build and npm test. Start the server, create a task through Chromium, move it and assert the task is visible. Do not use external packages.

## Scope and costs

- Host limits are two app starts per UTC day per runner database within the existing 24 shared remote attempts. A failed start consumes a slot. One owner and one runner process only. Each app gets up to 32 model replies and a 15-minute VM timeout. CPU request/limit 0.5/2 physical cores, memory 1/4 GiB. Individual shell commands time out after 90 seconds. These limits are not a bill cap. Model, host, image builds, traffic and VM usage may cost extra.
- The VM image includes Node 24, Python 3.12, Git, npm, Chromium and Playwright. The agent can write files and run arbitrary commands in the disposable guest. Outbound network access is off by default. Enabling Internet access grants full outbound traffic for the run, including to untrusted dependencies. Use it only on projects suitable for that exposure. No public preview port, push, merge or deployment permission is provided.
- GitHub imports pin a commit and fetch its tarball. Use a fine-grained Contents read token restricted to one repository for private projects. The full repository archive goes to Modal before filtering. Do not import secrets. Files and command output can reach Ollama. Secret filters are heuristic. No personal Notes vault, bot notes, GitHub token or host credentials are intentionally mounted in the guest.
- Archives are limited to 6 MiB compressed, 40 MiB expanded and 15,000 entries. Git history, submodules, symlinks, large monorepos, binary dependencies and production databases are outside this preview. Treat exported files and all logs as untrusted. Inspect downloads in isolation. The workspace is encrypted at rest on the runner, not inside the VM.
- Checks passed means separate build, test and browser actions reported success. The model can write the tests. Run independent review before trusting results. A screenshot is available after the VM stops. There is no persistent interactive desktop or hosted preview URL.

## Validation

The local end-to-end test uses fixed replies and only the trusted, bundled Trailboard fixture. The actual guest tools install a local npm dependency offline, build and test the Node API, launch the server, exercise the browser, save the project, restore into a fresh directory and verify a subsequent edit. No live GitHub import, model inference, registry install inside Modal, or paid VM was exercised. The Python SDK contract test uses a simulated provider.

From the source root, install the app dependencies and build the web client. With the pinned Python package installed, run node --test computer/*.test.mjs and python -B -m unittest discover -s computer. Browser checks require KETTLE_CHROMIUM and KETTLE_PLAYWRIGHT_PATH pointing to local executables and the playwright-core module respectively if the defaults are unavailable. The integration driver is computer/app-mobile.cjs. Never substitute untrusted code into local fixture tests.

## Trailboard demo

The separate demo download is the actual exported project from the first offline build, including its test task. Extract into an empty directory. Run npm install --offline --no-audit --no-fund, npm run build, npm test and npm start. Open http://127.0.0.1:4173/ to use the board.
