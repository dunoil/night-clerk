import assert from "node:assert/strict";
import test from "node:test";
import { decideVerdict, isSafeIssue, pickSafeIssue, quarantineReason, settledIssueKeys, summarizeLedger, unsafeIssues, MAX_ATTEMPTS, attemptCounts, quarantineCounts, interruptedClaims, resumePlan, parseChangedFiles } from "../src/court.js";

test("only allowlisted rules are safe overnight", () => {
  assert.equal(isSafeIssue({ rule: "javascript:S3358" }), true);
  assert.equal(isSafeIssue({ rule: "javascript:S7773" }), true);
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

test("settled keys cover merges and in flight claims, not quarantines", () => {
  const settled = settledIssueKeys([
    { type: "claim", issueKey: "merged" },
    { type: "verdict", issueKey: "merged", verdict: "MERGE" },
    { type: "claim", issueKey: "quarantined" },
    { type: "verdict", issueKey: "quarantined", verdict: "QUARANTINE" },
    { type: "claim", issueKey: "in-flight" },
  ]);
  assert.deepEqual([...settled].sort(), ["in-flight", "merged"]);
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

test("quarantineReason and unsafeIssues handle security and unsafe rules", () => {
  const issues = [
    { key: "1", rule: "javascript:S3358" },
    { key: "2", rule: "javascript:S5443" },
  ];
  const unsafe = unsafeIssues(issues);
  assert.equal(unsafe.length, 1);
  assert.equal(unsafe[0].key, "2");
  const reason = quarantineReason(unsafe[0]);
  assert.match(reason, /javascript:S5443.*outside the safe overnight allowlist.*human review/);
});

test("checkpoint resume, attempt cap, and quarantine behavior", () => {
  // 1. Attempt counts & quarantine counts
  const records = [
    { type: "claim", issueKey: "issue-1" },
    { type: "verdict", issueKey: "issue-1", verdict: "QUARANTINE" },
    { type: "claim", issueKey: "issue-1" },
    { type: "verdict", issueKey: "issue-1", verdict: "QUARANTINE" },
    { type: "claim", issueKey: "issue-2" },
  ];
  assert.equal(attemptCounts(records).get("issue-1"), 2);
  assert.equal(attemptCounts(records).get("issue-2"), 1);
  assert.equal(quarantineCounts(records).get("issue-1"), 2);

  // 2. Interrupted claim detection & resume record clears interruption
  const interrupted = interruptedClaims([
    { type: "claim", issueKey: "issue-3" },
  ]);
  assert.equal(interrupted.length, 1);
  assert.equal(interrupted[0].issueKey, "issue-3");
  assert.equal(interrupted[0].attempts, 1);

  const cleared = interruptedClaims([
    { type: "claim", issueKey: "issue-3" },
    { type: "resume", issueKey: "issue-3" },
  ]);
  assert.equal(cleared.length, 0);

  // 3. resumePlan rehear below cap and quarantine at cap
  const planBelow = resumePlan([
    { type: "claim", issueKey: "issue-4" },
  ]);
  assert.deepEqual(planBelow, [{ issueKey: "issue-4", action: "rehear", attempts: 1 }]);

  const planAtCap = resumePlan([
    { type: "claim", issueKey: "issue-5" },
    { type: "verdict", issueKey: "issue-5", verdict: "QUARANTINE" },
    { type: "claim", issueKey: "issue-5" },
  ]);
  assert.deepEqual(planAtCap, [{ issueKey: "issue-5", action: "quarantine", attempts: 2 }]);
  assert.equal(MAX_ATTEMPTS, 2);

  // 4. Settled at cap after quarantine vs not settled after one quarantine
  const settledOneQ = settledIssueKeys([
    { type: "claim", issueKey: "issue-6" },
    { type: "verdict", issueKey: "issue-6", verdict: "QUARANTINE" },
  ]);
  assert.equal(settledOneQ.has("issue-6"), false);

  const settledCapQ = settledIssueKeys([
    { type: "claim", issueKey: "issue-7" },
    { type: "verdict", issueKey: "issue-7", verdict: "QUARANTINE" },
    { type: "claim", issueKey: "issue-7" },
    { type: "verdict", issueKey: "issue-7", verdict: "QUARANTINE" },
  ]);
  assert.equal(settledCapQ.has("issue-7"), true);
});

test("decideVerdict gate combinations", () => {
  const base = { testsPassed: true, changedFiles: ["src/a.js"], claimedFile: "src/a.js" };
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "OK" }).verdict, "MERGE");
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "UNKNOWN" }).verdict, "MERGE_CANDIDATE");
  assert.equal(decideVerdict({ ...base, gateBefore: "ERROR", gateAfter: "OK" }).verdict, "QUARANTINE");
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "ERROR" }).verdict, "QUARANTINE");
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "UNKNOWN" }).verdict, "MERGE_CANDIDATE");
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "NONE" }).verdict, "MERGE_CANDIDATE");
  assert.equal(decideVerdict({ ...base, gateBefore: "OK", gateAfter: "PENDING_ANALYSIS" }).verdict, "MERGE_CANDIDATE");
  assert.equal(decideVerdict({ ...base, gateStatus: "OK" }).verdict, "MERGE");
  assert.equal(decideVerdict({ ...base, gateStatus: "ERROR" }).verdict, "QUARANTINE");
  assert.equal(decideVerdict({ ...base, gateStatus: "UNKNOWN" }).verdict, "MERGE_CANDIDATE");
});

test("parseChangedFiles parses porcelain output correctly", () => {
  const porcelain = [
    "",
    " M src/modified.js",
    "?? src/untracked.js",
    " D src/deleted.js",
    "R  old.js -> new.js",
    "R  \"old quoted.js\" -> \"new quoted.js\"",
    " M \"src/spaced file.js\"",
    "   runs/proof-ledger.jsonl",
  ].join("\n");

  const files = parseChangedFiles(porcelain, "runs/proof-ledger.jsonl");
  assert.deepEqual(files.sort(), [
    "new quoted.js",
    "new.js",
    "src/deleted.js",
    "src/modified.js",
    "src/spaced file.js",
    "src/untracked.js",
  ]);
});

test("parseChangedFiles accepts trimmed lines, renames, and quoted paths", () => {
  const porcelain = [
    "M src/a.js",
    "?? src/b.js",
    "R old.js -> new.js",
    "M \"src/quoted file.js\"",
  ].join("\n");

  const files = parseChangedFiles("M src/a.js\n?? src/b.js", null);
  assert.deepEqual(files.sort(), ["src/a.js", "src/b.js"]);

  const allFiles = parseChangedFiles(porcelain, null);
  assert.deepEqual(allFiles.sort(), [
    "new.js",
    "src/a.js",
    "src/b.js",
    "src/quoted file.js",
  ]);
});

test("parseChangedFiles ignores node_modules and supports array exclude list", () => {
  const porcelain = [
    "?? node_modules",
    "?? node_modules/pkg/index.js",
    "M src/app.js",
    "?? src/other.js",
  ].join("\n");

  const files = parseChangedFiles(porcelain, ["src/other.js"]);
  assert.deepEqual(files, ["src/app.js"]);
});
