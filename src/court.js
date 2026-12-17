// The court only hears safe, mechanical SonarQube rule categories overnight.
// Anything outside this allowlist waits for a human in the morning report.
export const SAFE_RULES = new Map([
  ["javascript:S3358", "nested ternary operators are hard to read"],
  ["javascript:S1128", "unused imports"],
  ["javascript:S1481", "unused local variables"],
  ["javascript:S1854", "dead stores"],
  ["javascript:S6582", "prefer optional chaining"],
  ["javascript:S6606", "prefer nullish coalescing"],
  ["javascript:S2933", "fields that are only assigned in the constructor should be readonly"],
  ["javascript:S1192", "duplicated string literals"],
  ["javascript:S1874", "deprecated APIs with a named replacement"],
  ["javascript:S7764", "prefer globalThis over window or global"],
  ["typescript:S3358", "nested ternary operators are hard to read"],
  ["typescript:S1128", "unused imports"],
  ["typescript:S1481", "unused local variables"],
]);

export function isSafeIssue(issue) {
  return SAFE_RULES.has(issue.rule);
}

export function quarantineReason(issue) {
  return `rule ${issue.rule} is outside the safe overnight allowlist and security or unknown categories wait for human review`;
}

export function unsafeIssues(issues) {
  return issues.filter((issue) => !isSafeIssue(issue));
}

export function pickSafeIssue(issues, claimedKeys = new Set()) {
  return issues.find((issue) => isSafeIssue(issue) && !claimedKeys.has(issue.key)) ?? null;
}

// Deterministic verdict. The model proposes the fix, this function decides.
// A fix merges only when tests pass, the diff stays inside the claimed file,
// and the SonarQube quality gate is not failing. An unknown gate can only
// produce a merge candidate, never a merge.
export function decideVerdict({ testsPassed, changedFiles, claimedFile, gateStatus }) {
  const reasons = [];
  if (!testsPassed) reasons.push("tests failed");
  const outside = changedFiles.filter((file) => file !== claimedFile);
  if (outside.length > 0) reasons.push(`diff touched files outside the claim: ${outside.join(", ")}`);
  if (changedFiles.length === 0) reasons.push("Tirion produced no change");
  if (gateStatus === "ERROR") reasons.push("SonarQube quality gate is failing");
  if (reasons.length > 0) return { verdict: "QUARANTINE", reasons };
  if (gateStatus === "OK") return { verdict: "MERGE", reasons: ["tests pass, diff is scoped, gate passes"] };
  return {
    verdict: "MERGE_CANDIDATE",
    reasons: ["tests pass and diff is scoped, but the gate status is unknown, so a human or a later gate check must confirm before merge"],
  };
}

// An issue is settled when it merged, awaits gate confirmation, or is
// claimed by a run that has not reached a verdict yet (a crash mid fix).
// A quarantined issue may be heard again on a later night, because the
// quarantine reason is often infrastructure, not the fix itself.
export function settledIssueKeys(records) {
  const settled = new Set();
  const claimed = new Set();
  const verdicted = new Set();
  for (const record of records) {
    if (record.type === "claim") claimed.add(record.issueKey);
    if (record.type === "verdict") {
      verdicted.add(record.issueKey);
      if (record.verdict === "MERGE" || record.verdict === "MERGE_CANDIDATE") {
        settled.add(record.issueKey);
      }
    }
  }
  for (const key of claimed) {
    if (!verdicted.has(key)) settled.add(key);
  }
  return settled;
}

export function summarizeLedger(records) {
  const summary = { claims: 0, merges: 0, candidates: 0, quarantines: 0, verdicts: [] };
  for (const record of records) {
    if (record.type === "claim") summary.claims += 1;
    if (record.type === "verdict") {
      summary.verdicts.push(record);
      if (record.verdict === "MERGE") summary.merges += 1;
      if (record.verdict === "MERGE_CANDIDATE") summary.candidates += 1;
      if (record.verdict === "QUARANTINE") summary.quarantines += 1;
    }
  }
  return summary;
}
