# Fillament issue pilot

Run one issue against a committed Git checkout with Node 24 on Linux. Start by committing a regression test and reproducing the failure. Keep the acceptance test and any test edits under human review. Local uncommitted changes are excluded.

Create an issue like this in a separate file.

```json
{
  "title": "Keep global graph nodes neutral",
  "acceptance": [
    "Switching the active note never changes the global graph node tint.",
    "The local graph root still uses the focus colour."
  ],
  "files": ["Graph.tsx", "graph.css"]
}
```

Supply trusted local executable adapters as JSON argument arrays. No adapter is installed or selected automatically. The commands below use placeholder paths.

```sh
node pilot/run.mjs --issue /tmp/issue.json \
  --worker '["/opt/local/implement"]' \
  --reviewer '["/opt/local/review"]' \
  --out /tmp/filament-reports
```

Each adapter reads one JSON object on stdin and runs in its own detached worktree in a disposable local clone with its remote removed. The worker receives `role`, `issue`, `base`, `attempt` and `feedback`. Edit only the listed files, leave changes uncommitted and exit zero. The second attempt starts from the original revision and includes the previous patch and failure excerpt. A worker has ten minutes. The runner blocks unexpected paths, deleted files, symlinks, mode changes, binary patches and patches larger than 512 KiB. Keep billing, migrations, permissions and test changes out of this pilot.

The runner constructs a clean candidate and invokes `node factory/verify.mjs --attempts 1` with a separate evidence directory and a 45-minute limit. This stage performs locked npm installs and requires dependency access. Only a clean matching revision with a verified manifest and passing checks advances. Desktop packaging and release review are separate.

The independent reviewer receives `role`, `issue`, `base`, `candidate`, `patch`, `sha256`, `htmlSHA256` and `verification`. Inspect the patch against the acceptance criteria. Review data access, permissions, migrations, network requests and test integrity. Leave the checkout unchanged. Print one JSON verdict to stdout within ten minutes, copying the patch digest from stdin. Use `approve`, `request_changes` or `block`. For example,

```json
{"verdict":"request_changes","reason":"The local root also lost its highlight.","sha256":"<input sha256>"}
```

A failed check or request for changes can trigger one retry. Missing or malformed review, a block verdict, a permission increase or an out-of-scope edit should end the run. Require a block verdict for changes to permissions or billing, including those hidden in otherwise allowed files. Distinct commands are required. The operator is responsible for selecting independent reviewers.

Find the run directory printed on stdout. It contains `result.json`, stage logs, numbered drafts and verification manifests. Only an approved candidate produces `candidate.patch`. Review it manually against the recorded base. The pilot never merges, pushes or deploys. Keep logs private, especially when tools print source code.

## Trust boundary and tests

Worktrees isolate edits for cooperating tools. They do not sandbox subprocesses. Explicitly trusted adapters, npm lifecycle hooks and project tests run with the current user's OS permissions and may have network access. Use a disposable, unprivileged runner with synthetic data, a clean home directory, no release credentials and an external spending limit. Adapter stdout and stderr have a combined limit of two million characters. No hosted AI service is contacted by the runner itself.

Run `node --test pilot/test.mjs` for offline fixture checks. These use a tiny throwaway repository, mock verification and scripted worker and reviewer processes. They cover rejection, retry feedback, digest matching, scope enforcement and preservation of the original checkout.

## Connect local ACP agents

The supplied acp.mjs adapter accepts one trusted absolute executable or JSON profile path. Use two independently configured agents, one for edits and one for review. Given trusted profiles in /opt/filament, run this from the repository root. Use paths without spaces or quotation marks for this shell example.

```bash
node pilot/run.mjs --issue /tmp/issue.json \
  --worker "[\"$(command -v node)\",\"$PWD/pilot/acp.mjs\",\"/opt/filament/worker.json\"]" \
  --reviewer "[\"$(command -v node)\",\"$PWD/pilot/acp.mjs\",\"/opt/filament/reviewer.json\"]"
```

See ai/README.md for the profile format. The adapter supplies the issue and contents of the listed existing files to the selected agent. The worker returns exact text replacements. The reviewer receives the patch and verification summary and must echo the digest. The adapter denies permission requests and supplies no terminal or filesystem RPCs. Agent executables still run with the invoking OS user's privileges and may transmit source to their provider or incur charges. Desktop consent does not configure or launch the pilot. Use synthetic data and separate credentials. Run npm run test:pilot to exercise the adapters offline.
