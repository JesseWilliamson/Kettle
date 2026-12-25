# Fillament verification

Run in a trusted Linux checkout with Node 24, npm, Git and a working browser runtime. There is no service to operate. This runner installs and executes the checkout's code. Use disposable machines, synthetic notes and no production credentials. Isolated directories protect against accidental interference, not malicious code. Dependencies are shared within the run. The process environment is filtered, but this is not an OS sandbox.

```sh
# Inspect the available jobs without installing dependencies
node factory/verify.mjs --list

# Iterate on a change with existing dependencies, build once, run two suites
node factory/verify.mjs --reuse-deps --only test-search,divider-test --diagnostics

# Check an existing offline build without rebuilding it
node factory/verify.mjs --prebuilt --only local-graph-test --attempts 1

# Full verification in a clean snapshot, including account checks
node factory/verify.mjs --diagnostics --out /tmp/filament-run-001

# Include desktop checks and build a release candidate on Linux x64
node factory/verify.mjs --package --headless --diagnostics

# Test the runner itself with local fixtures and simulated npm and Electron
node --test factory/test.mjs
```

Use a new directory for each `--out`. Otherwise the first line prints a generated path under the system temporary directory. Copy evidence you want to keep to access-controlled storage. Never publish browser traces containing private data.

## Verification and evidence

- Test names come from the root test and desktop scripts, the accounts test script and accounts browser check. For example, `sync/app-test.cjs` becomes `sync-app-test`. Only simple Node and Electron commands separated by `&&` are supported. Complex shell expressions fail before execution.
- Normal runs copy the relevant application files and fixtures, install both projects with `npm ci`, and build once in that copy. Source snapshots exclude generated builds, dependency directories, symlinks, hidden files and arbitrary root directories. Keep project inputs in the listed directories in verify.mjs. A clean checkout should be used for sign-off. The manifest records Git revision when available, working tree state, source digest, lock digests, HTML digest, commands, timing, exit status and log paths.
- Every attempt gets its own source tree, home, temp directory and read-only copy of the same HTML. The runner compares its SHA-256 before and after each attempt. The original checkout's dist directory can be rebuilt independently after the snapshot. `--prebuilt` reads the existing file once and cannot establish its provenance.
- The defaults are two concurrent jobs, two attempts and a 150-second timeout per check. Use `--workers 1`, `--attempts 1` or `--timeout 300` to adjust. Setup and packaging have at least five minutes per stage. A successful retry is marked flaky and blocks packaging. Ctrl+C and SIGTERM cancel active process groups. Configure cancellation of superseded runs in your CI scheduler.
- `--diagnostics` adds a Playwright hook for launched Chromium contexts. On normal close it saves the last available screenshot, warnings, errors and trace ZIP per context. Passing attempts discard captures. Abrupt process death or timeout can leave incomplete diagnostics. Command logs are always retained for started attempts. Tracing affects timing and is opt-in.
- `--desktop` adds Electron checks. Run as a non-root user on a sandbox-capable machine. Use a graphical session or try `--headless` to add Electron headless Ozone and software graphics flags. Neither option turns off Electron sandboxing. Existing Chromium tests may explicitly request unsandboxed Chromium, so isolate the runner.
- `--package` requires a complete locked run and enables all Electron jobs. It extracts the Linux tarball, compares its HTML to the tested build and invokes the packaged runtime in Node mode to check the main entry point. It emits the archive, offline HTML and identical client.html for the hosting build. This is a runtime check. Open the packaged UI and test the final hosted shell separately before release.

## Review

Open REVIEW.md and manifest.json in the output directory. A targeted or cached run reports `partial-pass`. A complete locked verification reports `verified`. A packaged candidate reports `review-required`. Failures, retries that recovered, and interrupted work report `blocked` with a nonzero exit code. Only a reviewer can approve promotion. This command never pushes, merges, deploys, pays for compute or starts a background agent.
