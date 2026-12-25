# Fillament computer · optional Modal microVM

Local mode is the default. Nothing is provisioned by unpacking the archive, building Fillament or running the tests. The preview is for one trusted owner. Run one scheduler process per database.

## Set up the host

Follow computer/README.md for the Node 24 runner and encryption key. For remote execution, create a separate Python environment on the runner host from the extracted project root.

```sh
python3.12 -m venv .modal-env
.modal-env/bin/python -m pip install -r computer/requirements.txt
export KETTLE_PYTHON="$PWD/.modal-env/bin/python"
```

Use a dedicated Modal workspace with its own provider budget. Inject MODAL_TOKEN_ID and MODAL_TOKEN_SECRET through the host secret manager. Never put them in the working file, chat or browser. Set KETTLE_ENABLE_MODAL=1 only when ready for billed work. Restart the runner. Install an Ollama model on the runner host and disable Ollama cloud features. The UI checks host configuration flags, not credentials or VM availability.

In AI chat → Chat settings → Bot computer → Execution, select Modal microVM. Enter the installed model name. Start with a synthetic checklist and an assignment such as “Count unfinished tasks by project”. Leave the schedule on Manual, save, then choose Run now. The first run may create the kettle-computers Modal app and build the Python image. Check Run history and the Modal dashboard for termination before enabling a schedule. If provisioning takes too long the job may fail. No automatic local fallback occurs.

## What crosses the boundary

The trusted host fetches optional GitHub issue titles with a scoped token. Ollama translates the assignment into a Python program. Only the generated program, assignment, explicitly supplied working file, repository name, issue titles and truncation flag go to Modal. Keep sensitive content out of these fields. Modal can process this input in plaintext. No personal vault mount, GitHub token, Modal secret, persistent volume or Factory approval is granted to guest code. The worker uses the VM runtime, outbound network blocking, no exposed ports, and a fresh filesystem per run. The guest can run arbitrary Python and subprocesses inside that VM. The host stores the printed report as untrusted text in the encrypted bot record.

## Cost and shutdown

Each remote attempt reserves a slot before calling the model, including failures. One runner database permits 24 remote attempts per UTC day shared across all bots. Local jobs retain the existing per-bot limit. VM lifetime is set to 45 seconds and command timeout to 25 seconds. CPU request and limit are 0.5 and 1 physical core. RAM request and limit are 512 and 1024 MiB. Reports are limited to 32,000 bytes and 16,000 characters. Pause all bots cancels outstanding work and stops schedules. The bridge requests termination in a finally block. If it loses contact, check the provider for outstanding resources. Never rely on a local counter as a dollar cap.

To disable, pause all bots, stop the host, remove the enable flag and provider credentials, and verify shutdown in Modal. Switching off the host stops scheduling. Only job execution runs remotely. This does not deploy a cloud scheduler, persistent desktop or browser. Use the private-host instructions for unattended scheduling. Do not expose the HTTP listener publicly.

## Offline verification

Run node --test computer/*.test.mjs and .modal-env/bin/python -B computer/test_modal.py. The Python test checks the installed SDK signature and uses simulated VM responses. No live Modal calls, end-to-end network isolation tests or billing measurements have been made.

References: https://modal.com/docs/guide/sandbox-security-and-isolation and https://modal.com/docs/guide/sandbox-resources
