import assert from "node:assert/strict";
import test from "node:test";
import { planNight, resumeDecision, isQuotaError, parseRunOnceOutput, formatSlotResult } from "../src/night-run.js";
import { parseChangedFiles } from "../src/court.js";

test("planNight generates correct slot offsets and respects duration and request cap budget", () => {
  const durationMs = 360 * 60 * 1000; // 360 minutes
  const intervalMs = 45 * 60 * 1000;  // 45 minutes
  const result = planNight({
    durationMs,
    intervalMs,
    maxIssues: 8,
    requestCap: 300,
    perSessionRequests: 20,
  });

  assert.equal(result.maxSessions, 8);
  assert.equal(result.reduced, false);
  assert.equal(result.slotOffsetsMs.length, 8);
  assert.equal(result.slotOffsetsMs[0], 0);
  assert.equal(result.slotOffsetsMs[1], 45 * 60 * 1000);

  // Test budget reduction when request cap is small
  const reducedResult = planNight({
    durationMs,
    intervalMs,
    maxIssues: 8,
    requestCap: 50,
    perSessionRequests: 20,
  });
  assert.equal(reducedResult.reduced, true);
  assert.equal(reducedResult.maxSessions, 2); // floor(50 / 20) = 2
  assert.equal(reducedResult.slotOffsetsMs.length, 2);
});

test("resumeDecision handles all checkpoint states correctly", () => {
  const now = Date.now();
  assert.equal(resumeDecision(null, now), "fresh");
  assert.equal(resumeDecision({ status: "complete" }, now), "already_complete");
  assert.equal(resumeDecision({ status: "running", endsAt: now + 60000 }, now), "resume");
  assert.equal(resumeDecision({ status: "degraded", endsAt: now + 60000 }, now), "resume");
  assert.equal(resumeDecision({ status: "running", endsAt: now - 60000 }, now), "complete_late");
});

test("isQuotaError identifies 429, quota, rate limit, and resource exhausted errors", () => {
  assert.equal(isQuotaError("Error: HTTP 429 Too Many Requests"), true);
  assert.equal(isQuotaError("Quota exceeded for model"), true);
  assert.equal(isQuotaError("Rate limit reached"), true);
  assert.equal(isQuotaError("RESOURCE_EXHAUSTED: out of tokens"), true);
  assert.equal(isQuotaError("TypeError: undefined is not a function"), false);
  assert.equal(isQuotaError(null), false);
});



test("parseRunOnceOutput parses pretty multi-line JSON or extracted JSON", () => {
  const prettyJson = `Some startup logs...\n{\n  "runId": "run-123",\n  "verdict": "MERGE",\n  "issue": "PROJ-1"\n}\nTrailing logs...`;
  const result = parseRunOnceOutput(prettyJson);
  assert.equal(result.runId, "run-123");
  assert.equal(result.verdict, "MERGE");
  assert.equal(result.issue, "PROJ-1");

  assert.equal(parseRunOnceOutput("invalid json"), null);
});

test("formatSlotResult provides honest fallbacks for undefined fields", () => {
  assert.equal(
    formatSlotResult({ result: "no safe unclaimed issue", gateBefore: "OK" }),
    "SLOT_RESULT: issue=none result=no safe unclaimed issue verdict=none gateBefore=OK gateAfter=OK"
  );
  assert.equal(
    formatSlotResult({ issue: "PROJ-1", verdict: "MERGE", gateBefore: "ERROR" }),
    "SLOT_RESULT: issue=PROJ-1 result=MERGE verdict=MERGE gateBefore=ERROR gateAfter=ERROR"
  );
});
