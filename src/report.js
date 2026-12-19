import { readLedger, verifyLedger } from "./ledger.js";
import { buildMorningReport } from "./morning-report.js";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
let ledgerPath = "runs/proof-ledger.jsonl";
let outPath = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out" && args[i + 1]) {
    outPath = args[i + 1];
    i++;
  } else if (!args[i].startsWith("--")) {
    ledgerPath = args[i];
  }
}

const records = await readLedger(ledgerPath);
const chain = verifyLedger(records);
const report = buildMorningReport(records, chain);

if (outPath) {
  const resolvedOut = resolve(process.cwd(), outPath);
  await mkdir(dirname(resolvedOut), { recursive: true });
  await writeFile(resolvedOut, report, "utf8");
  console.log(`Morning report written to ${outPath}`);
} else {
  console.log(report);
}

if (!chain.ok) {
  process.exitCode = 1;
} else {
  process.exitCode = 0;
}
