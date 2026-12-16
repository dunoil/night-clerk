import { readLedger, verifyLedger } from "./ledger.js";

const path = process.argv[2] ?? "runs/proof-ledger.jsonl";
const records = await readLedger(path);
const result = verifyLedger(records);
console.log(JSON.stringify({ path, ...result }, null, 2));
if (!result.ok) process.exitCode = 1;
