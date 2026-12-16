import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { appendLedger, readLedger, verifyLedger } from "../src/ledger.js";

test("ledger appends hash chained records that verify", async () => {
  const dir = await mkdtemp(join(tmpdir(), "night-clerk-"));
  const path = join(dir, "ledger.jsonl");
  await appendLedger(path, { type: "claim", issueKey: "one" });
  await appendLedger(path, { type: "verdict", issueKey: "one", verdict: "MERGE" });
  const records = await readLedger(path);
  assert.equal(records.length, 2);
  assert.equal(records[1].previousHash, records[0].hash);
  assert.equal(verifyLedger(records).ok, true);
});

test("ledger verification catches tampering", async () => {
  const dir = await mkdtemp(join(tmpdir(), "night-clerk-"));
  const path = join(dir, "ledger.jsonl");
  await appendLedger(path, { type: "verdict", verdict: "QUARANTINE" });
  const records = await readLedger(path);
  records[0].verdict = "MERGE";
  await writeFile(path, `${JSON.stringify(records[0])}\n`);
  const reread = await readLedger(path);
  assert.equal(verifyLedger(reread).ok, false);
});

test("missing ledger reads as empty", async () => {
  assert.deepEqual(await readLedger("/tmp/night-clerk-no-such-ledger.jsonl"), []);
});
