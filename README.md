# Night Clerk

Every overnight fix stands trial before it merges, and the proof ledger shows the verdict in the morning.

Night Clerk is a small team of AI agents that works the SonarQube issue backlog while nobody watches. It only hears safe, mechanical rule categories overnight. Everything else waits for a human, named in the morning report with a reason.

Built for Night Shift by WeMakeDevs, Sonar, and Future AGI, 17 to 23 December 2026.

## How the court works

1. The **Night Clerk**, an Omega agent, reads open SonarQube issues, picks the first safe and unclaimed one, and claims it in the proof ledger. Claims are idempotent: a claimed issue is never claimed twice, so a restart cannot redo finished work.
2. **Tirion**, Sonar's coding agent, is the only worker allowed to change code. Omega hands it one claimed issue at a time, headless, fenced to one file, with a hard model request cap.
3. The test suite runs. The SonarQube quality gate is read before and after.
4. The **Night Bailiff**, a second Omega agent, records the verdict. The verdict itself is deterministic code, not a model opinion: tests must pass, the diff must stay inside the claimed file, and the gate must not be failing. An unknown gate can only produce a merge candidate, never a merge.
5. Failed or risky fixes are quarantined with reasons. They never reach main.
6. Every step is appended to a hash chained proof ledger in `runs/proof-ledger.jsonl`. Anyone can verify the chain and see exactly what the agents did, claimed, merged, and refused.

The two Omega officers are deterministic by design. The facts come from SonarQube, tests, and the gate. The model proposes the fix through Tirion, and no model can invent a verdict. When the operator sets `GEMINI_API_KEY`, the officers run on Gemini Flash-Lite with the same tools and the same verdict function behind them.

## The disclosed fixture

`fixtures/legacy/` is a small sample legacy module that ships with the repo on purpose, with tests, so the court has real SonarQube issues to hear on its first night and judges can rerun the loop on a fresh clone. It is a fixture, not production debt, and the ledger says so wherever it appears.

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

## Licence

MIT. See `LICENSE`.
