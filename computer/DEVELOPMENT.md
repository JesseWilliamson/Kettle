# Fillament · remote development preview

Start with computer/README.md for the private runner, then computer/MODAL.md for host configuration. The default is local. No VM starts by installing the package. A development run requires a configured Modal account and an Ollama model on the runner host. The runner must stay online for unattended work.

## First assignment

1. Open AI chat → Chat settings → Bot computer → Execution → Remote development. Use a small disposable GitHub repository. For private code use a short-lived fine-grained GitHub token with Contents read access on that repository only. Enter it under Secrets. Never put it in an assignment or source file.
2. Select a branch or full commit SHA. List relevant existing files one per line, including tests, imports and any necessary package.json. Choose Node.js or Python. For example, select sum.js and sum.test.js, then ask the bot to fix addition for negative inputs without changing the tests.
3. Choose an installed, offline Ollama model with enough context for these files. Keep the schedule manual initially. Save, run and open Run history. Review the base revision, test output and patch. Download the patch before the history rotates after 12 runs.
4. Review every change in a clean checkout of the recorded commit. Use git apply --check on the downloaded patch before applying it. Run independent CI in a trusted review workflow. Fillament has no automated push, merge, release or Factory approval in this mode.

## What happens

The runner reads a pinned snapshot through GitHub's read-only Git data endpoints. Up to 24 text files and 96 KiB of source are accepted. Symlinks, hidden paths, submodules, binary content and common credential patterns are rejected. Screening is heuristic. Do not include secrets or unapproved code. The goal and selected files go to the host model, which returns exact edits to existing files. Common test filenames are guarded. The model may still affect test outcomes through other files. Small projects without external dependencies work best.

Each test attempt sends only the suite identifier and edited file set to a fresh Modal microVM. Modal can see the source. The GitHub token, personal vault, assignment text and bot working note are excluded from the guest payload. The guest uses Node 24 with node --test or Python 3.12 with python -m unittest discover. No dependency installation, interactive shell, live preview, network, persistent checkout or shared filesystem is provided. Treat all output as untrusted. A passing result only describes the selected tests.

A failed suite can trigger one further model edit from the log and one more VM. The first slot is reserved up front and the second before retrying. Both count toward the 24 shared daily starts. Test timeout is 18 seconds, VM timeout 45 seconds per attempt and overall runner deadline 200 seconds. Scheduled runs start from the selected Git ref again. They do not build on unmerged patches.

## Verification

Node 24 and Python 3 are required for the offline development tests. Run node --test computer/*.test.mjs. Run python -B computer/test_modal.py with the pinned SDK installed. Only hand-authored fixtures run locally. Never feed untrusted data into guest.py on a host. The source archive adds computer/dev-mobile.cjs for the synthetic mobile workflow. Live GitHub, model and Modal calls have not been validated end to end.
