import { summarizeLedger } from "./court.js";
import { readLedger, verifyLedger } from "./ledger.js";

const path = process.argv[2] ?? "runs/proof-ledger.jsonl";
const records = await readLedger(path);
const summary = summarizeLedger(records);
const chain = verifyLedger(records);

const lines = [
  "# Night Clerk morning report",
  "",
  `Ledger: ${records.length} records, chain ${chain.ok ? "valid" : "BROKEN"}.`,
  `Claims: ${summary.claims}. Merged: ${summary.merges}. Merge candidates awaiting gate confirmation: ${summary.candidates}. Quarantined: ${summary.quarantines}.`,
  "",
  "## Verdicts",
  "",
];
for (const verdict of summary.verdicts) {
  const testStatus = verdict.testsPassed === true ? "passed" : verdict.testsPassed === false ? "failed" : "not run";
  lines.push(
    `- ${verdict.verdict} ${verdict.issueKey} (${verdict.rule}) in ${verdict.file}: ${verdict.reasons.join("; ")}. Tests ${testStatus}, gate ${verdict.gateBefore} to ${verdict.gateAfter}.`,
  );
}
if (summary.verdicts.length === 0) lines.push("- No verdicts yet. The court heard no cases.");
lines.push("", "Quarantined fixes never reach main. They wait here, with reasons, for a human.");
console.log(lines.join("\n"));
