# Fillament bot computer · single-owner preview
For optional remote Python execution, see computer/MODAL.md. The following limits describe local mode.

This preview runs on a computer you control. No account, subscription, AWS or Neon setup is included. Nothing runs until you start the service. Requires Node.js 24. The prebuilt version has no npm installation step.

## Start privately

From the extracted Fillament-Computer directory on Linux or macOS, run the following once to create a key. Skip this step on subsequent starts. Keep a separate protected backup. Never replace the key while using the same database.

```sh
umask 077
mkdir -p "$HOME/.config/kettle"
(set -C; node -p "require('node:crypto').randomBytes(32).toString('hex')" > "$HOME/.config/kettle/runner.key")
```

Start it from the same directory with this command.

```sh
KETTLE_VAULT_KEY="$(cat "$HOME/.config/kettle/runner.key")" node computer/server.mjs
```

Open http://127.0.0.1:4782/ and go to AI chat → Chat settings → Bot computer. Paste the temporary connection key from the private terminal. Never paste the vault encryption key into the app. Avoid shared terminal logs. The connection key grants owner access to every bot on this runner and rotates on restart. Reloading clears the tab's key. Stop the process with Ctrl+C. If using the source archive, build with npm ci and npm run build first.

## Run a bot

1. Choose or create a bot. Enter an assignment. In Bot vault, add a Markdown checklist such as `- [ ] Review the release`. This working file is independent of Notes. No automatic sync, import, or access to excluded notes occurs.
2. Optionally set a GitHub repository under Secrets. Public issues work without credentials. For private issues use a fine-grained token restricted to that repository with read-only issues permission and a short expiry. Removing access forgets the saved token and pauses this schedule. Revoke the token at GitHub to invalidate it everywhere. Existing reports remain. Use synthetic data for testing.
3. The default digest lists up to 30 open tasks and the issues among the first 20 GitHub results. To interpret free-form assignments, install a local model separately on the same host, disable cloud access in Ollama and enter the model name under Permissions. The model receives the assignment, working file and issue titles. Treat model answers as untrusted.
4. Choose Manual, hourly, every six hours or daily. Save and choose Run now. Open Run history to review the latest 12 reports. Scheduling is interval based. The first scheduled run occurs after the interval. A manual run resets that timer. The server checks every 15 seconds, skips missed repeats and limits each bot to 24 starts per UTC day, two concurrent runs per runner and 60 seconds per attempt. An interrupted attempt can be lost. Pause all bots stops schedules even for profiles missing from this browser. Closing the app does not pause a running host.

## Private cloud use

A single private host can run this process independently of the client. Keep the server bound to loopback. Use a private SSH tunnel from your client, substituting your existing host, and open the same local address above. Never publish port 4782. Keep the host running for background work. Host and model costs are separate. No instance is created by this package.

```sh
ssh -N -L 127.0.0.1:4782:127.0.0.1:4782 user@your-private-host
```

## Limits

One trusted owner, one process, one browser profile recommended. Browser notes and bot profiles stay in that browser's origin. A fresh browser does not restore named profiles automatically. The default profile shares the same runner slot across clients. Each profile has a separate AES-GCM encrypted record in ~/.kettle-computers/bots.sqlite. The process can decrypt records. This does not protect against a compromised host, malicious owner or injected code on the app origin. Use a secret manager for the encryption key on a remote host. Do not run as root.

The worker uses a fixed set of operations. No general terminal, browser control, payment credentials, passkeys, delegated multi-user access, arbitrary tools, or Factory execution approvals are enabled. GitHub and Ollama calls have been tested using simulated responses. This build has not been audited for production use.

Run `node --test computer/*.test.mjs` for offline tests. The full source includes computer/mobile.cjs for the Chromium integration test.
