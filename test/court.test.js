import assert from "node:assert/strict";
import test from "node:test";
import { decideVerdict, isSafeIssue, pickSafeIssue, summarizeLedger } from "../src/court.js";

test("only allowlisted rules are safe overnight", () => {
  assert.equal(isSafeIssue({ rule: "javascript:S3358" }), true);
  assert.equal(isSafeIssue({ rule: "javascript:S2068" }), false);
});

test("pickSafeIssue skips unsafe and already claimed issues", () => {
  const issues = [
    { key: "a", rule: "javascript:S2068" },
    { key: "b", rule: "javascript:S3358" },
    { key: "c", rule: "javascript:S1128" },
  ];
  assert.equal(pickSafeIssue(issues, new Set(["b"])).key, "c");
  assert.equal(pickSafeIssue(issues, new Set(["b", "c"])), null);
});

test("verdict merges only with green tests, scoped diff, and passing gate", () => {
  const base = { testsPassed: true, changedFiles: ["src/a.js"], claimedFile: "src/a.js" };
  assert.equal(decideVerdict({ ...base, gateStatus: "OK" }).verdict, "MERGE");
  assert.equal(decideVerdict({ ...base, gateStatus: "UNKNOWN" }).verdict, "MERGE_CANDIDATE");
  assert.equal(decideVerdict({ ...base, gateStatus: "ERROR" }).verdict, "QUARANTINE");
});

test("verdict quarantines failed tests, stray files, and empty diffs", () => {
  assert.equal(
    decideVerdict({ testsPassed: false, changedFiles: ["src/a.js"], claimedFile: "src/a.js", gateStatus: "OK" }).verdict,
    "QUARANTINE",
  );
  assert.equal(
    decideVerdict({ testsPassed: true, changedFiles: ["src/b.js"], claimedFile: "src/a.js", gateStatus: "OK" }).verdict,
    "QUARANTINE",
  );
  assert.equal(
    decideVerdict({ testsPassed: true, changedFiles: [], claimedFile: "src/a.js", gateStatus: "OK" }).verdict,
    "QUARANTINE",
  );
});

test("summary counts claims and verdicts", () => {
  const summary = summarizeLedger([
    { type: "claim" },
    { type: "verdict", verdict: "MERGE" },
    { type: "verdict", verdict: "QUARANTINE" },
  ]);
  assert.deepEqual(
    { claims: summary.claims, merges: summary.merges, quarantines: summary.quarantines },
    { claims: 1, merges: 1, quarantines: 1 },
  );
});
