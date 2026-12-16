import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { runBailiff, runClerk } from "./agents.js";
import { decideVerdict, pickSafeIssue, settledIssueKeys } from "./court.js";
import { appendLedger, readLedger } from "./ledger.js";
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

  const records = await readLedger(ledgerPath);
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
    gateBefore: gateBefore.status,
  });
  if (!issue) {
    console.log(JSON.stringify({ runId, result: "no safe unclaimed issue", gateBefore: gateBefore.status }));
    return;
  }

  const file = issue.file ?? fileFromComponent(issue.component, projectKey);
  await runClerk({
    issues: [issue],
    claimedKeys,
    claimIssue: async (issueKey) => {
      const record = await appendLedger(ledgerPath, {
        type: "claim",
        runId,
        agent: "Night Clerk",
        issueKey,
        rule: issue.rule,
        file,
        line: issue.line ?? null,
        message: issue.message,
        gateBefore: gateBefore.status,
      });
      return { claimed: true, ledgerHash: record.hash };
    },
  });

  const headBefore = await git(["rev-parse", "HEAD"], cwd).catch(() => null);
  const tirion = await runTirionFix({ issue, file, cwd, tirionBin });
  const diffText = await git(["diff"], cwd).catch(() => "");
  const changedFiles = (await git(["diff", "--name-only"], cwd).catch(() => ""))
    .split("\n")
    .filter(Boolean);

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
    changedFiles,
    claimedFile: file,
    gateStatus: gateAfter.status,
  });

  const evidence = {
    runId,
    issueKey: issue.key,
    rule: issue.rule,
    file,
    verdict,
    reasons,
    testsPassed,
    testExitCode,
    changedFiles,
    diffHash: diffHash(diffText),
    gateBefore: gateBefore.status,
    gateAfter: gateAfter.status,
    tirionExitCode: tirion.exitCode,
    tirionError: tirion.ok ? null : (tirion.stderr || tirion.error || "").trim().split("\n").slice(-2).join(" ").slice(0, 300),
    headBefore,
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

  console.log(JSON.stringify({ runId, issue: issue.key, file, verdict, reasons, testsPassed, changedFiles, gateBefore: gateBefore.status, gateAfter: gateAfter.status }, null, 2));
}

await main();
