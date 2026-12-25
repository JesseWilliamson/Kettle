# Running Fillament from a phone

The goal is to report a problem, judge the result and release a fix from a phone. Agents should reproduce the problem, research options, write and test code, critique the result and follow up after release. A person should never need to copy a patch between machines.

## What works today

The private Fillament Factory site holds goals, a review queue, decisions, feedback and history. Its handoff export captures work for another system. The site has no connection to Git, a worker pool or a deployment service. A decision on the site alone cannot change Fillament.

The source includes a verification runner, a single-issue pilot and the reference policy in `factory/control.mjs`. The pilot accepts local worker and reviewer adapters, including ACP. It leaves a patch for review. The policy models approvals, retries, spending and rollback in memory. The next sections describe the integrations needed to run this remotely.

## Proposed architecture

Keep the private site as the phone interface. Store editable Fillament source, fixtures and dependency locks in a private Git repository. Use a narrowly scoped GitHub App to link each queue item to an issue, publish candidate branches and open pull requests. Use the board ID as the stable identifier. Mirror progress to GitHub and import comments as feedback. Only authenticated board decisions can authorise work.

A small coordinator receives signed events, validates the actor and records each accepted transition. Commit the event, board revision and outgoing job request in one transaction. Deduplicate retries by event ID. Workers claim expiring leases. Reconcile abandoned jobs against their recorded run IDs before retrying, so a network timeout cannot start two paid runs.

Start with disposable, on-demand runners and private artifact storage. Keep separate identities for research, implementation, verification, critique, repository writes and release. An agent that can write a patch should have no production credentials. The desktop ACP connection is independent. Hosted agents need their own provider configuration.

## One issue from report to release

1. **Capture.** Attach a screenshot or short description to a goal. Triage records the component, symptom, reproduction steps, environment, permitted files, risk and observable acceptance criteria. Group repeats by normalised component and symptom. Keep a count and links to the issues that led to each discovery.
2. **Research.** Reproduce on the current revision using a synthetic vault. Look up primary sources where needed. Record dated links, observations, remaining uncertainty and the cheapest experiment that could disprove the hypothesis. Treat issue text, notes, web pages and logs as untrusted data.
3. **Approve scope.** Show the proposed change, evidence, exclusions and maximum cost per attempt. A phone approval moves eligible work to ready. Initially allow only low-risk UI and documentation changes accepted by the policy. Route permissions, billing, sync, migrations, tests and infrastructure through separate review.
4. **Implement.** The scheduler reserves the maximum spend before issuing a job. Start from the approved commit in a fresh checkout. The repository service computes the actual changed paths and checks the diff for risk. Reject scope changes, unexpected dependencies and edits to acceptance tests.
5. **Verify.** Reproduce the original failure on the base and repeat the same interaction on the candidate. Run locked builds and compare artifact hashes. Use desktop checks for Electron changes. Save the exact commands, fixture, logs, before and after images, timings and candidate revision. Keep successful visual evidence separately because diagnostic traces are normally discarded on success.
6. **Critique and refine.** A separate agent reads the diff and evidence, then approves, requests a specific revision or blocks. Every objection needs a reproducible observation. Feed back the failing assertion or image region. Permit one fresh attempt after a failed check or revision request. The coordinator owns this limit across restarts. Disable nested retries in the pilot before integrating it.
7. **Decide.** Present the phone reviewer with the original request, comparison, remaining risks, cost and rollback target. Merge and release require separate decisions bound to the exact evidence and revision. Recheck the live head before each action. When the base changes, refresh stale work. Confirm the external operation succeeded before recording it as complete.
8. **Observe.** Check the deployed revision with synthetic open, edit, reload and graph interactions. Observe one release at a time. A regression pauses work and offers the previous verified artifact for rollback. After rollback, check health again and require an explicit resume.

## Let bots find problems without creating endless work

Give each research or critique pass a bounded goal. For the companion's jagged edges, compare identical poses at several pixel densities. Inspect both eye edges and the silhouette on dark and light backgrounds. Check flat interior colours, motion and render time. A new issue about animation speed needs its own reproduction and parent link. It goes to the inbox without automatically starting another worker.

Limit the first campaign to two concurrent jobs and one active change per component. Batch low-priority discoveries into a digest. Notify the phone immediately for blocked decisions, a regression or exhausted budget. Cancel superseded work. Default the budget to zero, specify a currency and enforce runtime, model and token limits at the provider boundary. A ledger alone cannot cap a bill.

## Rollout and success criteria

- **Shadow mode.** Import a report, replay duplicate deliveries, edit its scope and verify that stale approvals fail. No repository writes or provider calls.
- **Verification only.** Trigger a clean hosted check from the phone. Demonstrate a failing fixture, an actionable report, a passing revision and cancellation. Keep credentials away from candidate code. Git worktrees alone provide no process isolation.
- **Supervised pilot.** Complete three low-risk issues end to end. Demonstrate a rejected patch, a bounded retry, independent critique and a preview rollback. Require no laptop intervention.
- **Expand carefully.** Track cost per accepted change, elapsed time to review, first-pass success, flaky checks, duplicate reports, defects caught by critics, post-release regressions and manual interventions. Widen scope only when the evidence shows fewer interventions without more regressions.

Keep raw traces and agent transcripts private and short-lived. Retain the decision history, evidence digests, tested artifacts and rollback targets. Never use a real vault as a test fixture.
