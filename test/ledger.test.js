import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { appendLedger, readLedger, verifyLedger, resolveLedgerPath } from "../src/ledger.js";

test("ledger appends hash chained records that verify", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    await appendLedger(path, { type: "claim", issueKey: "one" });
    await appendLedger(path, { type: "verdict", issueKey: "one", verdict: "MERGE" });
    const records = await readLedger(path);
    assert.equal(records.length, 2);
    assert.equal(records[1].previousHash, records[0].hash);
    assert.equal(verifyLedger(records).ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ledger verification catches tampering", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    await appendLedger(path, { type: "verdict", verdict: "QUARANTINE" });
    const records = await readLedger(path);
    records[0].verdict = "MERGE";
    await writeFile(path, `${JSON.stringify(records[0])}\n`);
    const reread = await readLedger(path);
    assert.equal(verifyLedger(reread).ok, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("missing ledger reads as empty", async () => {
  assert.deepEqual(await readLedger("runs/no-such-ledger.jsonl"), []);
});

test("ledger rejects path traversal outside repo tree", async () => {
  assert.throws(() => {
    resolveLedgerPath("../outside.jsonl");
  }, /Access denied/);
});

