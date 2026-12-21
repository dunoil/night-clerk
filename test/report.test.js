import assert from "node:assert/strict";
import test from "node:test";
import { buildMorningReport } from "../src/morning-report.js";

test("latest verdict wins over superseded MERGE corrected to QUARANTINE", () => {
  const records = [
    { type: "claim", issueKey: "issue-1" },
    { type: "verdict", issueKey: "issue-1", verdict: "MERGE", testsPassed: true, rule: "javascript:S3358", file: "src/a.js", reason: "looks good" },
    { type: "verdict", issueKey: "issue-1", verdict: "QUARANTINE", testsPassed: false, rule: "javascript:S3358", file: "src/a.js", reason: "reverted" },
  ];
  const chain = { ok: true, count: 3, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /Merged: 0/);
  assert.match(report, /Quarantined: 1/);
  assert.match(report, /superseded: 1/);
  assert.match(report, /## Superseded verdict history/);
  assert.match(report, /SUPERSEDED MERGE issue-1/);
});

test("rejected section names unsafe refusal with no claim recorded and tests not run", () => {
  const records = [
    { type: "verdict", issueKey: "issue-2", verdict: "QUARANTINE", rule: "javascript:S5443", file: "src/b.js", reasons: ["outside allowlist"], testsPassed: null },
  ];
  const chain = { ok: true, count: 1, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /QUARANTINE issue-2.*attempts: no claim recorded/);
  assert.match(report, /Tests not run/);
});

test("MERGE with gateAfter PENDING_ANALYSIS carries the pending note", () => {
  const records = [
    { type: "claim", issueKey: "issue-3" },
    { type: "verdict", issueKey: "issue-3", verdict: "MERGE", rule: "javascript:S3358", file: "src/c.js", reason: "passed", testsPassed: true, gateBefore: "OK", gateAfter: "PENDING_ANALYSIS" },
  ];
  const chain = { ok: true, count: 2, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /gate confirmation was still pending when this verdict was recorded \(gateAfter: PENDING_ANALYSIS\)/);
});

test("broken chain warning appears", () => {
  const records = [];
  const chain = { ok: false, count: 0, head: null };
  const report = buildMorningReport(records, chain);

  assert.match(report, /WARNING: proof ledger chain is BROKEN/);
});

test("gate_block and interrupted claim sections appear", () => {
  const records = [
    { type: "gate_block", issueKey: "issue-4", rule: "javascript:S3358", file: "src/d.js", reason: "dirty tree" },
    { type: "claim", issueKey: "issue-5", rule: "javascript:S3358", file: "src/e.js" },
  ];
  const chain = { ok: true, count: 2, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /## Blocked before claim/);
  assert.match(report, /dirty tree/);
  assert.match(report, /## Interrupted claims/);
  assert.match(report, /issue-5/);
});

test("empty ledger report", () => {
  const records = [];
  const chain = { ok: true, count: 0, head: "0".repeat(64) };
  const report = buildMorningReport(records, chain);

  assert.match(report, /Ledger: 0 records, chain valid/);
  assert.match(report, /The court heard no cases\./);
});

test("legacy reason string and tests object shapes do not crash", () => {
  const records = [
    { type: "claim", issueKey: "issue-6" },
    { type: "verdict", issueKey: "issue-6", verdict: "MERGE", rule: "javascript:S3358", file: "src/f.js", reason: "single reason string", tests: { pass: 5, fail: 0 } },
  ];
  const chain = { ok: true, count: 2, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /single reason string/);
  assert.match(report, /Tests passed/);
});

test("gate_confirmation reconciling MERGE_CANDIDATE to confirmed MERGE", () => {
  const records = [
    { type: "claim", issueKey: "issue-7" },
    { type: "verdict", issueKey: "issue-7", verdict: "MERGE_CANDIDATE", rule: "javascript:S3358", file: "src/g.js", reason: "candidate", gateAfter: "PENDING_ANALYSIS" },
    { type: "gate_confirmation", issueKey: "issue-7", gateStatus: "OK" },
  ];
  const chain = { ok: true, count: 3, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /Merged: 1/);
  assert.match(report, /Merge candidates awaiting gate confirmation: 0/);
  assert.match(report, /- MERGE issue-7/);
});

test("verdict_correction updates verdict and retains superseded history", () => {
  const records = [
    { type: "claim", issueKey: "issue-8" },
    { type: "verdict", issueKey: "issue-8", verdict: "QUARANTINE", rule: "javascript:S3358", file: "src/h.js", reason: "initial quarantine" },
    { type: "verdict_correction", issueKey: "issue-8", verdict: "MERGE", reason: "manual review corrected" },
  ];
  const chain = { ok: true, count: 3, head: "1234567890abcdef" };
  const report = buildMorningReport(records, chain);

  assert.match(report, /Merged: 1/);
  assert.match(report, /Quarantined: 0/);
  assert.match(report, /superseded: 0/);
  assert.match(report, /SUPERSEDED QUARANTINE issue-8/);
});

