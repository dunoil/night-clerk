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
  const reasonsVal = verdict.reasons ?? verdict.reason;
  const reasonsText = Array.isArray(reasonsVal)
    ? reasonsVal.join("; ")
    : (typeof reasonsVal === "string" ? reasonsVal : "no reason");

  const tp = verdict.testsPassed ?? verdict.tests;
  let testStatus = "not run";
  if (typeof tp === "boolean") {
    testStatus = tp ? "passed" : "failed";
  } else if (tp && typeof tp === "object") {
    const pass = Number(tp.pass) || 0;
    const fail = Number(tp.fail) || 0;
    testStatus = (fail === 0 && pass > 0) ? "passed" : (fail > 0 ? "failed" : "not run");
  } else if (tp === true) {
    testStatus = "passed";
  } else if (tp === false) {
    testStatus = "failed";
  }

  lines.push(
    `- ${verdict.verdict} ${verdict.issueKey} (${verdict.rule}) in ${verdict.file}: ${reasonsText}. Tests ${testStatus}, gate ${verdict.gateBefore} to ${verdict.gateAfter}.`,
  );
}
if (summary.verdicts.length === 0) lines.push("- No verdicts yet. The court heard no cases.");
lines.push("", "Quarantined fixes never reach main. They wait here, with reasons, for a human.");
console.log(lines.join("\n"));
