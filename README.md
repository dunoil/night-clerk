# Night Clerk

Every overnight fix stands trial before it merges, and the proof ledger shows the verdict in the morning.

Night Clerk is a small team of AI agents that works the SonarQube issue backlog while nobody watches. It only hears safe, mechanical rule categories overnight, including rules such as S7773 (prefer Number.parseInt) and S3358 (nested ternary), while security and unknown rules always wait for a human, named in the morning report with a reason.

Built for Night Shift by WeMakeDevs, Sonar, and Future AGI, 17 to 23 December 2026.

## How the court works

1. The **Night Clerk**, an Omega agent, reads open SonarQube issues, picks the first safe and unclaimed one, and claims it in the proof ledger. Claims are recorded atomically under a ledger lock (`appendClaimOnce`), so a restart or second runner cannot double claim.
2. **Tirion**, Sonar's coding agent, is the only worker allowed to change code. Omega hands it one claimed issue at a time, headless, fenced to one file, with a hard model request cap.
3. The test suite runs. The SonarQube quality gate is read before and after.
4. The **Night Bailiff**, a second Omega agent, records the verdict. The verdict itself is deterministic code, not a model opinion: tests must pass, the diff must stay inside the claimed file, and the gate must not be failing. An unknown gate can only produce a merge candidate, never a merge.
5. Failed or risky fixes are quarantined with reasons. They never reach main.
6. Every step is appended to a hash chained proof ledger in `runs/proof-ledger.jsonl`. Anyone can verify the chain and see exactly what the agents did, claimed, merged, and refused.

## Crash safety

The system includes several crash safety mechanisms. The hash chained ledger uses sequence numbers and serialized appends with a lock file. Torn final lines are recovered after a crash mid append. Interrupted claims are recovered at restart with a resume record and reheard below an attempt cap of 2. At the cap, they receive a permanent quarantine verdict for human review. Quarantined fixes are retried at most 2 attempts. The runner snapshots the ledger before the Tirion fix and restores it if the code writer touched court bookkeeping.

The two Omega officers are deterministic by design. The facts come from SonarQube, tests, and the gate. The model proposes the fix through Tirion, and no model can invent a verdict. When the operator sets `GEMINI_API_KEY`, the officers run on Gemini Flash-Lite with the same tools and the same verdict function behind them.

## The disclosed fixture

`fixtures/legacy/` (pricing.js and billing.js) is a small sample legacy module that ships with the repo on purpose, with tests, so the court has real SonarQube issues to hear on its first night and judges can rerun the loop on a fresh clone. It is a fixture, not production debt, and the ledger says so wherever it appears.

## Pull the plug test

Judges and operators can verify crash recovery, atomic claims, resume logic, attempt caps, quarantine, and hash chained ledgers using the automated test script. It clones the repository into a temporary directory, runs four scenarios (kill mid fix, restart resume, idempotent no op, and attempt cap quarantine), and verifies the ledger chain.

```sh
git clone <repository url>
cd night-clerk
npm run pull-the-plug
```

All scenarios passing means crash safety and ledger verification succeeded. The script uses fake fix binaries standing in for Tirion so judges without Tirion or model keys can verify Omega claims, ledger continuity, resume behavior, and verdicts. The real overnight run uses real Tirion headless with a model key.

## Night run

One command starts the whole unattended night:

```sh
npm run night -- --project <key> --tirion-bin <absolute path>
```

It defaults to 6 hours, 8 issues max, 45 minute pacing (at least 30 minutes), and a 300 request cap with per session reservation before each Tirion session. Checkpoint resume handles crashes or VM restarts with finished slots never redone and an operator watchdog that only relaunches the runner if it died. Degraded scan-only mode activates when quota or push fails (nothing claimed, nothing merged, honest report). Timestamped logs and morning reports are stored in runs/. Answering an agent question counts as touching it so the runner never asks. Rehearsal mode is labelled REHEARSAL and does not count as the real run.

## Run it

Requires Node.js 22.18 or later, git, and Tirion configured with a model provider.

```sh
npm install
npm test
```

One court session against a SonarQube Cloud project:

```sh
node src/run-once.js --project <sonar project key>
```

Offline, against an issues file:

```sh
node src/run-once.js --issue-file issues.json
```

Verify the proof ledger and print the morning report:

```sh
npm run verify-ledger
npm run report
```

## Model budget

The night queue is capped at 8 issues, paced at least 30 minutes apart, with a 300 request ceiling for the whole run. Each Tirion session is capped with `--max-model-requests`. If the quota runs out or the model route fails, the court keeps scanning, ledgering, and quarantining, merges nothing, and writes an honest report. A night with zero merges and a truthful report beats a crashed run or a faked fix.

## Tools

- Tirion, headless, is the main build tool and the only code writer.
- Omega (`@future-agi/omega-core`, pinned in `package.json`) runs the Clerk and the Bailiff.
- SonarQube Cloud supplies the issues and the quality gate. The gate is never changed or weakened by this project.

## Evidence

- SonarQube Cloud project: https://sonarcloud.io/summary/overall?id=dunoil_night-clerk&branch=main
- 6 hour run log: [runs/night-2026-12-20.log](runs/night-2026-12-20.log)
- Checkpoint: [runs/night-checkpoint.json](runs/night-checkpoint.json)
- Morning report: [runs/morning-report-2026-12-20.md](runs/morning-report-2026-12-20.md)
- Proof ledger: [runs/proof-ledger.jsonl](runs/proof-ledger.jsonl)

Run details: real unattended run 20 Dec 2026 19:55 to 21 Dec 2026 01:55 WITA (11:55 to 17:55 UTC), 8 slots, degraded false, three watchdog resumes with heartbeat gaps 611, 120, 80 seconds, finished slots never redone, morning report 16 merged, 1 candidate awaiting confirmation, 1 quarantined for human review.

## AI assistance disclosure

Tirion headless, running on Gemini Flash-Lite, was the only code writer for entry code. Other AI tools used besides Tirion: Muse (Glint) for planning, orchestration, demo production, and submission preparation. No other AI coding tool wrote entry code.

## Licence

MIT. See `LICENSE`.
