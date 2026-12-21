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
  // it is a mechanical rename with identical semantics, safe for the overnight court
  ["javascript:S7773", "prefer Number.parseInt and Number.parseFloat over the globals"],
  ["typescript:S3358", "nested ternary operators are hard to read"],
  ["typescript:S1128", "unused imports"],
  ["typescript:S1481", "unused local variables"],
]);

export const MAX_ATTEMPTS = 2;

export function attemptCounts(records) {
  const counts = new Map();
  for (const record of records) {
    if (record.type === "claim" && record.issueKey) {
      counts.set(record.issueKey, (counts.get(record.issueKey) || 0) + 1);
    }
  }
  return counts;
}

export function quarantineCounts(records) {
  const counts = new Map();
  for (const record of records) {
    if (record.type === "verdict" && record.verdict === "QUARANTINE" && record.issueKey) {
      counts.set(record.issueKey, (counts.get(record.issueKey) || 0) + 1);
    }
  }
  return counts;
}

export function interruptedClaims(records) {
  // Trace claims and verdicts / resumes per issueKey.
  // A claim is interrupted if its latest claim has no verdict or resume after it.
  const map = new Map(); // issueKey -> { latestClaimRecord, hasClosing }
  for (const record of records) {
    if (!record.issueKey) continue;
    if (record.type === "claim") {
      map.set(record.issueKey, { claim: record, closed: false });
    } else if (record.type === "verdict" || record.type === "resume") {
      const entry = map.get(record.issueKey);
      if (entry) {
        entry.closed = true;
      }
    }
  }
  const attempts = attemptCounts(records);
  const result = [];
  for (const [issueKey, entry] of map.entries()) {
    if (!entry.closed) {
      result.push({
        issueKey,
        attempts: attempts.get(issueKey) || 1,
        claim: entry.claim,
      });
    }
  }
  return result;
}

export function resumePlan(records) {
  const interrupted = interruptedClaims(records);
  const plan = [];
  for (const item of interrupted) {
    const action = item.attempts < MAX_ATTEMPTS ? "rehear" : "quarantine";
    plan.push({
      issueKey: item.issueKey,
      action,
      attempts: item.attempts,
    });
  }
  return plan;
}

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

export function parseChangedFiles(porcelainText, excludePath) {
  if (!porcelainText) return [];
  const lines = porcelainText.split("\n");
  const paths = new Set();
  const excludeList = Array.isArray(excludePath)
    ? excludePath
    : excludePath
      ? [excludePath]
      : [];
  const VALID_STATUS = new Set([" ", "A", "C", "D", "M", "R", "T", "U", "?", "!"]);

  for (const rawLine of lines) {
    const line = rawLine;
    if (!line.trim()) continue;

    let rest = null;

    if (
      line.length >= 3 &&
      VALID_STATUS.has(line[0]) &&
      VALID_STATUS.has(line[1]) &&
      (line[2] === " " || line[2] === "\t")
    ) {
      let idx = 2;
      while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) {
        idx++;
      }
      rest = line.slice(idx).trim();
    } else {
      if (
        line.length >= 2 &&
        line[0] !== " " &&
        VALID_STATUS.has(line[0]) &&
        (line[1] === " " || line[1] === "\t")
      ) {
        let idx = 1;
        while (idx < line.length && (line[idx] === " " || line[idx] === "\t")) {
          idx++;
        }
        rest = line.slice(idx).trim();
      }
    }

    if (!rest) continue;

    if (rest.includes(" -> ")) {
      const parts = rest.split(" -> ");
      rest = parts[parts.length - 1].trim();
    }
    if (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) {
      rest = rest.slice(1, -1);
    }
    if (
      rest === "node_modules" ||
      rest.startsWith("node_modules/") ||
      rest.startsWith("runs/night-") ||
      rest === "runs/night-checkpoint.json" ||
      rest === "runs/.night-run.lock" ||
      rest.startsWith("runs/morning-report-")
    ) {
      continue;
    }
    if (excludeList.includes(rest)) {
      continue;
    }
    if (rest) {
      paths.add(rest);
    }
  }
  return [...paths];
}

// Deterministic verdict. The model proposes the fix, this function decides.
// A fix merges only when tests pass, the diff stays inside the claimed file,
// and the SonarQube quality gate is not failing. An unknown gate can only
// produce a merge candidate, never a merge.
export function decideVerdict({ testsPassed, changedFiles, claimedFile, gateBefore, gateAfter, gateStatus, selfCommit }) {
  const resolvedGateAfter = gateAfter ?? gateStatus ?? "UNKNOWN";
  const resolvedGateBefore = gateBefore ?? resolvedGateAfter;

  const reasons = [];
  if (!testsPassed) reasons.push("tests failed");
  const outside = changedFiles.filter((file) => file !== claimedFile);
  if (outside.length > 0) reasons.push(`diff touched files outside the claim: ${outside.join(", ")}`);
  if (changedFiles.length === 0 && !selfCommit) reasons.push("Tirion produced no change");

  if (resolvedGateBefore === "ERROR") {
    reasons.push("SonarQube quality gate was already failing before the fix");
  }
  if (resolvedGateAfter === "ERROR") {
    reasons.push("SonarQube quality gate is failing after the fix");
  }

  if (reasons.length > 0) return { verdict: "QUARANTINE", reasons };

  if (resolvedGateBefore === "OK" && resolvedGateAfter === "OK") {
    return { verdict: "MERGE", reasons: ["tests pass, diff is scoped, gate passes"] };
  }

  return {
    verdict: "MERGE_CANDIDATE",
    reasons: [`tests pass and diff is scoped, but gateBefore is ${resolvedGateBefore} and gateAfter is ${resolvedGateAfter}, so a later gate check must confirm before merge`],
  };
}

// An issue is settled when it merged, awaits gate confirmation, or is
// claimed by a run that has not reached a verdict yet (a crash mid fix).
// A quarantined issue may be heard again on a later night, because the
// quarantine reason is often infrastructure, not the fix itself.
export function settledIssueKeys(records) {
  const settled = new Set();
  const attempts = attemptCounts(records);
  const quarantines = quarantineCounts(records);
  const interrupted = new Set(interruptedClaims(records).map((i) => i.issueKey));

  // Also track active/latest states per issue
  const issueState = new Map(); // issueKey -> { lastVerdict, hasInFlight }
  for (const record of records) {
    if (!record.issueKey) continue;
    if (record.type === "claim") {
      issueState.set(record.issueKey, { lastVerdict: null, inFlight: true });
    } else if (record.type === "verdict") {
      const state = issueState.get(record.issueKey) || { lastVerdict: null, inFlight: false };
      state.lastVerdict = record.verdict;
      state.inFlight = false;
      issueState.set(record.issueKey, state);
    } else if (record.type === "resume") {
      const state = issueState.get(record.issueKey) || { lastVerdict: null, inFlight: false };
      state.inFlight = false;
      issueState.set(record.issueKey, state);
    }
  }

  for (const [key, state] of issueState.entries()) {
    if (state.lastVerdict === "MERGE" || state.lastVerdict === "MERGE_CANDIDATE") {
      settled.add(key);
    }
    if (state.inFlight) {
      settled.add(key);
    }
    const att = attempts.get(key) || 0;
    const qCount = quarantines.get(key) || 0;
    if (att >= MAX_ATTEMPTS && state.lastVerdict === "QUARANTINE") {
      settled.add(key);
    }
    if (att >= MAX_ATTEMPTS && interrupted.has(key)) {
      settled.add(key);
    }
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
