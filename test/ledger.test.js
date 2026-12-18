import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { appendLedger, readLedger, verifyLedger, resolveLedgerPath, appendClaimOnce } from "../src/ledger.js";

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

test("seq stamping and continuity verification", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    await appendLedger(path, { type: "one" });
    await appendLedger(path, { type: "two" });
    const records = await readLedger(path);
    assert.equal(records[0].seq, 0);
    assert.equal(records[1].seq, 1);
    assert.equal(verifyLedger(records).ok, true);

    // Tamper seq
    records[1].seq = 99;
    const res = verifyLedger(records);
    assert.equal(res.ok, false);
    assert.equal(res.reason, "seq does not match record index");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("concurrent appends produce valid chain with unique seq values", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    const promises = [];
    for (let i = 0; i < 8; i++) {
      promises.push(appendLedger(path, { type: "concurrent", index: i }));
    }
    await Promise.all(promises);
    const records = await readLedger(path);
    assert.equal(records.length, 8);
    const seqs = records.map((r) => r.seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.equal(verifyLedger(records).ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("torn final line is recovered on read and truncated on next append", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    await appendLedger(path, { type: "first" });
    await writeFile(path, (await readFile(path, "utf8")) + "{invalid-json-torn-tail\n", "utf8");

    const recovered = await readLedger(path);
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].type, "first");

    await appendLedger(path, { type: "second" });
    const records = await readLedger(path);
    assert.equal(records.length, 2);
    assert.equal(records[1].type, "second");
    assert.equal(records[1].previousHash, records[0].hash);
    assert.equal(verifyLedger(records).ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("appendClaimOnce claims once and refuses the second time", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    const isSettled = (records, entry) => {
      return records.some((r) => r.issueKey === entry.issueKey);
    };

    const res1 = await appendClaimOnce(path, { type: "claim", issueKey: "bug-1" }, isSettled);
    assert.equal(res1.claimed, true);
    assert.equal(res1.record.seq, 0);

    const res2 = await appendClaimOnce(path, { type: "claim", issueKey: "bug-1" }, isSettled);
    assert.equal(res2.claimed, false);
    assert.equal(res2.records.length, 1);

    const records = await readLedger(path);
    assert.equal(records.length, 1);
    assert.equal(verifyLedger(records).ok, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("duplicate hash detection in verifyLedger", async () => {
  const dir = await mkdtemp(join(process.cwd(), "runs", "ledger-test-"));
  const path = join(dir, "ledger.jsonl");
  try {
    await appendLedger(path, { type: "one" });
    const records = await readLedger(path);
    records.push({ ...records[0] });
    const res = verifyLedger(records);
    assert.equal(res.ok, false);
    assert.equal(res.reason, "duplicate record hash");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
