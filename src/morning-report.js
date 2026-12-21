import { interruptedClaims, attemptCounts } from "./court.js";

function formatTestStatus(verdict) {
  const tp = verdict.testsPassed ?? verdict.tests;
  if (typeof tp === "boolean") {
    return tp ? "passed" : "failed";
  }
  if (tp && typeof tp === "object") {
    const pass = Number(tp.pass) || 0;
    const fail = Number(tp.fail) || 0;
    if (fail === 0 && pass > 0) return "passed";
    if (fail > 0) return "failed";
    return "not run";
  }
  if (tp === true) return "passed";
  if (tp === false) return "failed";
  return "not run";
}

function formatReasons(verdict) {
  const reasonsVal = verdict.reasons ?? verdict.reason;
  if (Array.isArray(reasonsVal)) {
    return reasonsVal.join("; ");
  }
  if (typeof reasonsVal === "string") {
    return reasonsVal;
  }
  return "no reason";
}

export function buildMorningReport(records, chain) {
  const lines = ["# Night Clerk morning report", ""];

  if (chain && chain.ok === false) {
    lines.push("WARNING: proof ledger chain is BROKEN. Do not trust this report until the ledger is investigated.");
    lines.push("");
  }

  const recordCount = records ? records.length : 0;
  const chainOk = chain ? (chain.ok ?? true) : true;
  const headStr = chain && chain.head ? `, head ${chain.head.slice(0, 12)}` : "";
  lines.push(`Ledger: ${recordCount} records, chain ${chainOk ? "valid" : "BROKEN"}${headStr}.`);

  const claims = records ? records.filter((r) => r.type === "claim") : [];
  const verdicts = records ? records.filter((r) => r.type === "verdict") : [];
  const scans = records ? records.filter((r) => r.type === "scan") : [];
  const gateBlocks = records ? records.filter((r) => r.type === "gate_block") : [];

  // Group verdicts by issueKey to determine latest vs superseded
  const latestVerdictMap = new Map();
  const supersededVerdicts = [];
  
  // Also collect gate_confirmations and verdict_corrections by issueKey
  const gateConfirmationsMap = new Map();
  for (const r of records) {
    if (r.type === "gate_confirmation" && r.issueKey) {
      gateConfirmationsMap.set(r.issueKey, r);
    }
  }

  const verdictCorrectionsMap = new Map();
  for (const r of records) {
    if (r.type === "verdict_correction" && r.issueKey) {
      verdictCorrectionsMap.set(r.issueKey, r);
    }
  }

  for (const v of verdicts) {
    const key = v.issueKey;
    if (!key) {
      // If no issueKey, treat each as its own or latest
      latestVerdictMap.set(Math.random(), v);
      continue;
    }
    if (latestVerdictMap.has(key)) {
      supersededVerdicts.push(latestVerdictMap.get(key));
    }
    latestVerdictMap.set(key, v);
  }

  const latestVerdicts = [];
  for (const [key, v] of latestVerdictMap.entries()) {
    let effectiveVerdict = v;
    const correction = verdictCorrectionsMap.get(key);
    if (correction) {
      // verdict_correction state: original verdict goes to supersededVerdicts,
      // while effectiveVerdict uses corrected outcome/details.
      supersededVerdicts.push(v);
      effectiveVerdict = {
        ...v,
        verdict: correction.verdict ?? correction.correctedOutcome ?? v.verdict,
        reason: correction.reason ?? correction.correctedReason ?? v.reason,
        reasons: correction.reasons ?? correction.correctedReasons ?? v.reasons,
        testsPassed: correction.testsPassed ?? v.testsPassed,
        tests: correction.tests ?? v.tests,
        gateAfter: correction.gateAfter ?? v.gateAfter,
        correctionNote: correction.note ?? correction.reason ?? "corrected verdict",
      };
    }
    
    // Check gate_confirmation for MERGE_CANDIDATE with gate OK
    const gc = gateConfirmationsMap.get(key);
    if (effectiveVerdict.verdict === "MERGE_CANDIDATE" && gc && gc.gateStatus === "OK") {
      effectiveVerdict = {
        ...effectiveVerdict,
        verdict: "MERGE",
        gateAfter: "OK",
        gateConfirmationRecord: gc,
      };
    }
    latestVerdicts.push(effectiveVerdict);
  }

  const latestMerges = latestVerdicts.filter((v) => v.verdict === "MERGE");
  const latestCandidates = latestVerdicts.filter((v) => v.verdict === "MERGE_CANDIDATE");
  const latestQuarantines = latestVerdicts.filter((v) => v.verdict === "QUARANTINE");
  const supersededCount = verdicts.length - latestVerdicts.length;

  lines.push(`Claims: ${claims.length}. Merged: ${latestMerges.length}. Merge candidates awaiting gate confirmation: ${latestCandidates.length}. Quarantined: ${latestQuarantines.length}. Total verdict records: ${verdicts.length}, superseded: ${supersededCount}.`);

  if (scans.length > 0) {
    const latestScan = scans[scans.length - 1];
    const latestGate = latestScan.gateBefore ?? latestScan.gate ?? "UNKNOWN";
    let totalResumed = 0;
    for (const s of scans) {
      totalResumed += s.resumedCount ?? s.resumed ?? 0;
    }
    lines.push(`Scans: ${scans.length}, latest gateBefore: ${latestGate}, total resumed claims: ${totalResumed}.`);
  }

  lines.push("");

  // Section: Rejected and quarantined, waiting for a human
  lines.push("## Rejected and quarantined, waiting for a human");
  const attemptsMap = attemptCounts(records || []);
  if (latestQuarantines.length === 0) {
    lines.push("None.");
  } else {
    for (const q of latestQuarantines) {
      const attCount = q.issueKey ? (attemptsMap.get(q.issueKey) || 0) : 0;
      const attText = attCount === 0 ? "no claim recorded" : String(attCount);
      const testStatus = formatTestStatus(q);
      const reasonsText = formatReasons(q);
      const gateB = q.gateBefore ?? "UNKNOWN";
      const gateA = q.gateAfter ?? "UNKNOWN";
      lines.push(`- QUARANTINE ${q.issueKey || "unknown"} (${q.rule || "unknown rule"}) in ${q.file || "unknown file"}: ${reasonsText}. Tests ${testStatus}, gate ${gateB} to ${gateA}, attempts: ${attText}.`);
    }
  }
  lines.push("");

  // Section: Merged
  lines.push("## Merged");
  if (latestMerges.length === 0) {
    lines.push("None.");
  } else {
    for (const m of latestMerges) {
      const testStatus = formatTestStatus(m);
      const reasonsText = formatReasons(m);
      const gateB = m.gateBefore ?? "UNKNOWN";
      const gateA = m.gateAfter ?? "UNKNOWN";
      let line = `- MERGE ${m.issueKey || "unknown"} (${m.rule || "unknown rule"}) in ${m.file || "unknown file"}: ${reasonsText}. Tests ${testStatus}, gate ${gateB} to ${gateA}.`;
      if (gateA !== "OK") {
        line += ` gate confirmation was still pending when this verdict was recorded (gateAfter: ${gateA})`;
      }
      lines.push(line);
    }
  }
  lines.push("");

  // Section: Merge candidates awaiting gate confirmation
  lines.push("## Merge candidates awaiting gate confirmation");
  if (latestCandidates.length === 0) {
    lines.push("None.");
  } else {
    for (const c of latestCandidates) {
      const testStatus = formatTestStatus(c);
      const reasonsText = formatReasons(c);
      const gateB = c.gateBefore ?? "UNKNOWN";
      const gateA = c.gateAfter ?? "UNKNOWN";
      lines.push(`- MERGE_CANDIDATE ${c.issueKey || "unknown"} (${c.rule || "unknown rule"}) in ${c.file || "unknown file"}: ${reasonsText}. Tests ${testStatus}, gate ${gateB} to ${gateA}.`);
    }
  }
  lines.push("");

  // Section: Blocked before claim (omit when none)
  // Latest gate_block per issueKey
  const latestGateBlocksMap = new Map();
  for (const gb of gateBlocks) {
    if (gb.issueKey) {
      latestGateBlocksMap.set(gb.issueKey, gb);
    }
  }
  const latestGateBlocks = [...latestGateBlocksMap.values()];
  if (latestGateBlocks.length > 0) {
    lines.push("## Blocked before claim");
    for (const gb of latestGateBlocks) {
      lines.push(`- ${gb.issueKey} (${gb.rule || "unknown rule"}) in ${gb.file || "unknown file"}: ${gb.reason || "no reason"}.`);
    }
    lines.push("");
  }

  // Section: Interrupted claims (omit when none)
  const interrupted = interruptedClaims(records || []);
  if (interrupted.length > 0) {
    lines.push("## Interrupted claims");
    for (const item of interrupted) {
      const action = item.attempts < 2 ? "resume" : "quarantine";
      lines.push(`- ${item.issueKey}: attempt ${item.attempts} (will ${action} on next start)`);
    }
    lines.push("");
  }

  // Section: Superseded verdict history (omit when none)
  if (supersededVerdicts.length > 0) {
    lines.push("## Superseded verdict history");
    for (const sv of supersededVerdicts) {
      const reasonsText = formatReasons(sv);
      lines.push(`- SUPERSEDED ${sv.verdict} ${sv.issueKey || "unknown"} (${sv.rule || "unknown rule"}) in ${sv.file || "unknown file"}: ${reasonsText}.`);
    }
    lines.push("");
  }

  if (recordCount === 0 || (verdicts.length === 0 && claims.length === 0 && scans.length === 0)) {
    lines.push("The court heard no cases.");
    lines.push("");
  }

  lines.push("Quarantined fixes never reach main. They wait here, with reasons, for a human.");
  return lines.join("\n");
}
