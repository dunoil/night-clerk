import { execFile } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { runBailiff, runClerk } from "./agents.js";
import { decideVerdict, interruptedClaims, parseChangedFiles, pickSafeIssue, quarantineReason, resumePlan, settledIssueKeys, unsafeIssues } from "./court.js";
import { appendClaimOnce, appendLedger, readLedger } from "./ledger.js";
import { fetchGateStatus, fetchOpenIssues, fileFromComponent } from "./sonar.js";
import { diffHash, runTirionFix } from "./tirion.js";

const exec = promisify(execFile);

function arg(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

async function git(args, cwd) {
  const { stdout } = await exec("git", args, { cwd });
  return stdout.trim();
}

async function main() {
  const cwd = arg("--cwd", process.cwd());
  const ledgerPath = arg("--ledger", `${cwd}/runs/proof-ledger.jsonl`);
  const projectKey = arg("--project", process.env.SONAR_PROJECT_KEY ?? null);
  const issueFile = arg("--issue-file");
  const tirionBin = arg("--tirion-bin", process.env.TIRION_BIN ?? "tirion");
  const runId = `run-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;

  const initialRecords = await readLedger(ledgerPath);
  let records = initialRecords;
  const plan = resumePlan(records);
  const interruptedList = interruptedClaims(records);
  const interruptedMap = new Map(interruptedList.map((i) => [i.issueKey, i]));

  let resumedCount = 0;
  for (const planItem of plan) {
    if (planItem.action === "rehear") {
      await appendLedger(ledgerPath, {
        type: "resume",
        runId,
        agent: "Night Clerk",
        issueKey: planItem.issueKey,
        attempts: planItem.attempts,
        reason: "interrupted claim recovered at restart, issue may be heard again, finished work is not redone",
      });
      resumedCount++;
    } else if (planItem.action === "quarantine") {
      const inter = interruptedMap.get(planItem.issueKey);
      const claim = inter?.claim;
      const rule = claim?.rule ?? "unknown";
      const file = claim?.file ?? "unknown";
      const evidence = {
        runId,
        issueKey: planItem.issueKey,
        rule,
        file,
        verdict: "QUARANTINE",
        reasons: ["interrupted at the attempt cap, permanent quarantine for human review"],
        testsPassed: null,
        testExitCode: null,
        changedFiles: [],
        diffHash: diffHash(""),
        gateBefore: "UNKNOWN",
        gateBeforeReason: null,
        gateAfter: "UNKNOWN",
        gateAfterReason: null,
        tirionExitCode: null,
        tirionError: null,
        headBefore: null,
      };
      await runBailiff({
        evidence,
        recordVerdict: async () => {
          const record = await appendLedger(ledgerPath, {
            type: "verdict",
            agent: "Night Bailiff",
            ...evidence,
          });
          return { recorded: true, ledgerHash: record.hash };
        },
      });
    }
  }

  if (plan.length > 0) {
    records = await readLedger(ledgerPath);
  }
  const claimedKeys = settledIssueKeys(records);

  let issues;
  if (issueFile) {
    issues = JSON.parse(await readFile(issueFile, "utf8"));
  } else if (projectKey) {
    issues = await fetchOpenIssues(projectKey);
  } else {
    throw new Error("Pass --project <sonar project key> or --issue-file <issues.json>");
  }

  const issue = pickSafeIssue(issues, claimedKeys);
  const gateBefore = await fetchGateStatus(projectKey);
  await appendLedger(ledgerPath, {
    type: "scan",
    runId,
    openIssues: issues.length,
    safeUnclaimed: issues.filter((i) => pickSafeIssue([i], claimedKeys)).length,
    resumed: resumedCount,
    resumedCount: resumedCount,
    gateBefore: gateBefore.status,
    gateBeforeReason: gateBefore.reason ?? null,
  });

  const quarantinedVerdictsInLedger = new Set(
    records
      .filter((r) => r.type === "verdict" && r.verdict === "QUARANTINE")
      .map((r) => r.issueKey),
  );

  const unsafe = unsafeIssues(issues);
  const newUnsafe = unsafe.filter((i) => !quarantinedVerdictsInLedger.has(i.key));

  for (const unsafeIssue of newUnsafe) {
    const file = unsafeIssue.file ?? fileFromComponent(unsafeIssue.component, projectKey);
    const reasons = [quarantineReason(unsafeIssue)];
    const evidence = {
      runId,
      issueKey: unsafeIssue.key,
      rule: unsafeIssue.rule,
      file,
      verdict: "QUARANTINE",
      reasons,
      testsPassed: null,
      testExitCode: null,
      changedFiles: [],
      diffHash: diffHash(""),
      gateBefore: gateBefore.status,
      gateBeforeReason: gateBefore.reason ?? null,
      gateAfter: gateBefore.status,
      gateAfterReason: gateBefore.reason ?? null,
      tirionExitCode: null,
      tirionError: null,
      headBefore: null,
    };
    await runBailiff({
      evidence,
      recordVerdict: async () => {
        const record = await appendLedger(ledgerPath, {
          type: "verdict",
          agent: "Night Bailiff",
          ...evidence,
        });
        return { recorded: true, ledgerHash: record.hash };
      },
    });
    quarantinedVerdictsInLedger.add(unsafeIssue.key);
  }

  if (!issue) {
    const allQuarantined = unsafeIssues(issues);
    console.log(
      JSON.stringify(
        {
          runId,
          result: "no safe unclaimed issue",
          gateBefore: gateBefore.status,
          quarantined: allQuarantined.length,
          quarantinedKeys: allQuarantined.map((i) => i.key),
          quarantinedCount: allQuarantined.length,
          resumed: resumedCount,
          resumedCount: resumedCount,
        },
        null,
        2,
      ),
    );
    return;
  }

  const file = issue.file ?? fileFromComponent(issue.component, projectKey);
  const relativeLedgerPath = path.relative(cwd, ledgerPath);
  const excludeLedger = relativeLedgerPath && !relativeLedgerPath.startsWith("..");
  const porcelain = await exec("git", ["status", "--porcelain", "-uall"], { cwd })
    .then((res) => res.stdout)
    .catch(() => "");
  const dirtyFiles = parseChangedFiles(porcelain, excludeLedger ? relativeLedgerPath : null);

  if (gateBefore.status === "ERROR" || dirtyFiles.length > 0) {
    const reasonParts = [];
    if (gateBefore.status === "ERROR") {
      reasonParts.push("SonarQube quality gate was already failing");
    }
    if (dirtyFiles.length > 0) {
      reasonParts.push(`working tree was dirty with files: ${dirtyFiles.join(", ")}`);
    }
    const reason = `The court refused to start because ${reasonParts.join(" and ")}`;

    const currentRecords = await readLedger(ledgerPath);
    let lastRecordForIssue = null;
    for (let i = currentRecords.length - 1; i >= 0; i--) {
      if (currentRecords[i].issueKey === issue.key) {
        lastRecordForIssue = currentRecords[i];
        break;
      }
    }
    const isDuplicateBlock = lastRecordForIssue && lastRecordForIssue.type === "gate_block" && lastRecordForIssue.reason === reason;

    if (!isDuplicateBlock) {
      await appendLedger(ledgerPath, {
        type: "gate_block",
        runId,
        agent: "Night Bailiff",
        issueKey: issue.key,
        rule: issue.rule,
        file,
        gateBefore: gateBefore.status,
        gateBeforeReason: gateBefore.reason ?? null,
        dirtyFiles,
        reason,
      });
    }

    console.log(
      JSON.stringify(
        {
          runId,
          result: "blocked before claim",
          issue: issue.key,
          gateBefore: gateBefore.status,
          dirtyFiles,
          reason,
        },
        null,
        2
      )
    );
    return;
  }

  let claimResult = null;
  await runClerk({
    issues: [issue],
    claimedKeys,
    claimIssue: async (issueKey) => {
      const claimEntry = {
        type: "claim",
        runId,
        agent: "Night Clerk",
        issueKey,
        rule: issue.rule,
        file,
        line: issue.line ?? null,
        message: issue.message,
        gateBefore: gateBefore.status,
      };
      claimResult = await appendClaimOnce(
        ledgerPath,
        claimEntry,
        (currentRecords, entry) => settledIssueKeys(currentRecords).has(entry.issueKey),
      );
      if (!claimResult.claimed) {
        return { claimed: false, reason: "already claimed, idempotent claim refused a duplicate" };
      }
      return { claimed: true, ledgerHash: claimResult.record.hash };
    },
  });

  if (claimResult && !claimResult.claimed) {
    console.log(
      JSON.stringify(
        {
          runId,
          result: "already claimed, idempotent claim refused a duplicate",
          issue: issue.key,
          resumed: resumedCount,
          resumedCount: resumedCount,
        },
        null,
        2,
      ),
    );
    return;
  }

  const headBefore = await git(["rev-parse", "HEAD"], cwd).catch(() => null);
  let ledgerBytes = null;
  try {
    ledgerBytes = await readFile(ledgerPath);
  } catch {}
  const tirion = await runTirionFix({ issue, file, cwd, tirionBin });
  const headAfter = await git(["rev-parse", "HEAD"], cwd).catch(() => null);
  const selfCommit = headBefore && headAfter && headBefore !== headAfter ? headAfter : null;

  let committedFiles = [];
  if (selfCommit) {
    const committedOutput = await git(["diff-tree", "--no-commit-id", "--name-only", "-r", headBefore, headAfter], cwd).catch(() => "");
    committedFiles = committedOutput.split("\n").map(l => l.trim()).filter(Boolean);
  }

  let ledgerRestored = false;
  let currentLedgerBytes = null;
  try {
    currentLedgerBytes = await readFile(ledgerPath);
  } catch {}
  const prevBuf = ledgerBytes ?? Buffer.alloc(0);
  const currBuf = currentLedgerBytes ?? Buffer.alloc(0);
  if (Buffer.compare(prevBuf, currBuf) !== 0) {
    if (ledgerBytes === null) {
      await rm(ledgerPath, { force: true }).catch(() => {});
    } else {
      await writeFile(ledgerPath, ledgerBytes);
    }
    ledgerRestored = true;
  }
  const diffArgs = ["diff"];
  if (excludeLedger) {
    diffArgs.push("--", ".", `:(exclude)${relativeLedgerPath}`);
  }
  const diffText = await git(diffArgs, cwd).catch(() => "");
  const postPorcelain = await exec("git", ["status", "--porcelain", "-uall"], { cwd })
    .then((res) => res.stdout)
    .catch(() => "");
  const changedFiles = parseChangedFiles(postPorcelain, excludeLedger ? relativeLedgerPath : null);
  const mergedChangedFiles = [...new Set([...committedFiles, ...changedFiles])];
  const combinedDiffText = diffText + "\n" + mergedChangedFiles.join("\n");

  let testsPassed = false;
  let testExitCode = null;
  try {
    await exec("npm", ["test", "--silent"], { cwd, timeout: 300_000 });
    testsPassed = true;
    testExitCode = 0;
  } catch (error) {
    testExitCode = error.code ?? 1;
  }

  const gateAfter = await fetchGateStatus(projectKey);
  const { verdict, reasons } = decideVerdict({
    testsPassed,
    changedFiles: mergedChangedFiles,
    claimedFile: file,
    gateBefore: gateBefore.status,
    gateAfter: gateAfter.status,
    gateStatus: gateAfter.status,
    selfCommit,
  });

  const finalReasons = [...reasons];
  if (selfCommit && finalReasons.some(r => r.includes("Tirion produced no change"))) {
    // Should not happen since we handle selfCommit in decideVerdict, but keep safe
  }
  if (selfCommit && verdict === "QUARANTINE" && finalReasons.length === 1 && finalReasons[0] === "Tirion produced no change") {
    // safety override if ever needed
  }

  const evidence = {
    runId,
    issueKey: issue.key,
    rule: issue.rule,
    file,
    verdict,
    reasons: finalReasons,
    testsPassed,
    testExitCode,
    changedFiles: mergedChangedFiles,
    diffHash: diffHash(combinedDiffText),
    ledgerExcluded: true,
    ledgerRestored,
    gateBefore: gateBefore.status,
    gateBeforeReason: gateBefore.reason ?? null,
    gateAfter: gateAfter.status,
    gateAfterReason: gateAfter.reason ?? null,
    tirionExitCode: tirion.exitCode,
    tirionError: tirion.ok ? null : (tirion.stderr || tirion.error || "").trim().split("\n").slice(-2).join(" ").slice(0, 300),
    headBefore,
    ...(selfCommit ? { selfCommit } : {}),
  };
  await runBailiff({
    evidence,
    recordVerdict: async () => {
      const record = await appendLedger(ledgerPath, {
        type: "verdict",
        agent: "Night Bailiff",
        ...evidence,
      });
      return { recorded: true, ledgerHash: record.hash };
    },
  });

  console.log(JSON.stringify({ runId, issue: issue.key, file, verdict, reasons, testsPassed, changedFiles, gateBefore: gateBefore.status, gateAfter: gateAfter.status, tirionError: evidence.tirionError }, null, 2));
}

await main();
