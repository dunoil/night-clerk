import { execFile } from "node:child_process";
import { readFile, writeFile, mkdir, rm, rename, appendFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { fetchGateStatus, fetchOpenIssues } from "./sonar.js";
import { appendLedger, readLedger, verifyLedger } from "./ledger.js";
import { buildMorningReport } from "./morning-report.js";

const exec = promisify(execFile);

export function isQuotaError(text) {
  if (!text || typeof text !== "string") return false;
  return /429|quota|rate limit|resource_exhausted/i.test(text);
}

export function parseRunOnceOutput(stdout) {
  if (!stdout || typeof stdout !== "string") return null;
  const trimmed = stdout.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const jsonStr = trimmed.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(jsonStr);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function formatSlotResult({ issue, result, verdict, gateBefore, gateAfter } = {}) {
  const resolvedIssue = issue ?? "none";
  const resolvedResult = result ?? verdict ?? "none";
  const resolvedVerdict = verdict ?? "none";
  const resolvedGateBefore = gateBefore ?? "none";
  const resolvedGateAfter = gateAfter ?? resolvedGateBefore;
  return `SLOT_RESULT: issue=${resolvedIssue} result=${resolvedResult} verdict=${resolvedVerdict} gateBefore=${resolvedGateBefore} gateAfter=${resolvedGateAfter}`;
}

export function planNight({ durationMs, intervalMs, maxIssues, requestCap, perSessionRequests }) {
  let maxSessions = maxIssues;
  let reduced = false;
  const maxAllowedByBudget = Math.floor(requestCap / perSessionRequests);
  if (maxSessions > maxAllowedByBudget) {
    maxSessions = Math.max(0, maxAllowedByBudget);
    reduced = true;
  }
  const slotOffsetsMs = [];
  let count = 0;
  let offset = 0;
  while (offset < durationMs && count < maxSessions) {
    slotOffsetsMs.push(offset);
    count++;
    offset += intervalMs;
  }
  return { slotOffsetsMs, maxSessions, reduced };
}

export function resumeDecision(checkpoint, nowMs) {
  if (!checkpoint) return "fresh";
  if (checkpoint.status === "complete") return "already_complete";
  if (checkpoint.status === "running" || checkpoint.status === "degraded") {
    if (checkpoint.endsAt > nowMs) {
      return "resume";
    } else {
      return "complete_late";
    }
  }
  return "fresh";
}

async function git(args, cwd) {
  const { stdout } = await exec("git", args, { cwd });
  return stdout.trim();
}

async function writeAtomic(filePath, content) {
  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tempPath, content, "utf8");
  await rename(tempPath, filePath);
}

export async function main() {
  const args = process.argv.slice(2);
  function getArg(name, fallback) {
    const idx = args.indexOf(name);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  }
  function hasFlag(name) {
    return args.includes(name);
  }

  const cwd = getArg("--cwd", process.cwd());
  const project = getArg("--project", process.env.SONAR_PROJECT_KEY ?? null);
  const issueFile = getArg("--issue-file", null);
  const tirionBin = getArg("--tirion-bin", process.env.TIRION_BIN ?? "tirion");
  const rehearsal = hasFlag("--rehearsal");
  const noPush = hasFlag("--no-push") || rehearsal;
  const fresh = hasFlag("--fresh");

  const durationSecondsArg = getArg("--duration-seconds");
  const intervalSecondsArg = getArg("--interval-seconds");
  const durationMinutes = Number(getArg("--duration-minutes", 360));
  const intervalMinutes = Number(getArg("--interval-minutes", 45));
  const maxIssues = Number(getArg("--max-issues", 8));
  const requestCap = Number(getArg("--request-cap", 300));
  const perSessionRequests = Number(getArg("--per-session-requests", 20));

  const durationMs = durationSecondsArg ? Number(durationSecondsArg) * 1000 : durationMinutes * 60 * 1000;
  const intervalMs = intervalSecondsArg ? Number(intervalSecondsArg) * 1000 : intervalMinutes * 60 * 1000;

  if (maxIssues > 8) {
    console.error("Error: max-issues cannot exceed 8");
    process.exit(1);
  }
  if (!project && !issueFile) {
    console.error("Error: either --project or --issue-file is required");
    process.exit(1);
  }
  if (!rehearsal && intervalMs < 30 * 60 * 1000) {
    console.error("Error: interval must be at least 30 minutes unless rehearsal");
    process.exit(1);
  }

  const nowMs = Date.now();
  const startDate = new Date(nowMs);
  const dateStr = startDate.toISOString().split("T")[0];

  const logPath = resolve(cwd, getArg("--log", `runs/night-${dateStr}.log`));
  const checkpointPath = resolve(cwd, getArg("--checkpoint", "runs/night-checkpoint.json"));
  const lockPath = resolve(cwd, "runs/.night-run.lock");

  const pid = process.pid;
  try {
    const lockContent = await readFile(lockPath, "utf8");
    const lockPid = Number.parseInt(lockContent.trim(), 10);
    let alive = false;
    if (!Number.isNaN(lockPid)) {
      try {
        process.kill(lockPid, 0);
        alive = true;
      } catch {}
    }
    if (alive) {
      console.log(`Lock exists with active pid ${lockPid}, exiting.`);
      process.exit(0);
    } else {
      console.log(`Stale lock found, replacing with pid ${pid}.`);
      await writeAtomic(lockPath, String(pid));
    }
  } catch (err) {
    if (err.code === "ENOENT") {
      await writeAtomic(lockPath, String(pid));
    } else {
      throw err;
    }
  }

  let checkpoint = null;
  try {
    const cpText = await readFile(checkpointPath, "utf8");
    checkpoint = JSON.parse(cpText);
  } catch {}

  const decision = resumeDecision(checkpoint, nowMs);

  let nightId, startedAt, endsAt, nextSlot, completedSlots, sessionsAttempted, requestsReserved, degraded, degradedReason, lastSessionStartedAt;
  let logStreamPath = logPath;

  const appendLog = async (text) => {
    const elapsedMinutes = Math.floor((Date.now() - startedAt) / 60000);
    const line = `${new Date().toISOString()} [t+${elapsedMinutes}m] ${rehearsal ? "REHEARSAL " : ""}${text}\n`;
    await mkdir(dirname(logStreamPath), { recursive: true });
    await appendFile(logStreamPath, line, "utf8");
  };

  if (decision === "already_complete" && !fresh) {
    console.log("Night is already complete. Pass --fresh to start a new run.");
    await rm(lockPath, { force: true }).catch(() => {});
    process.exit(0);
  }

  if (decision === "complete_late") {
    startedAt = checkpoint.startedAt;
    endsAt = checkpoint.endsAt;
    nightId = checkpoint.nightId;
    logStreamPath = resolve(cwd, `runs/night-${new Date(startedAt).toISOString().split("T")[0]}.log`);
    await appendLog(`COMPLETE_LATE: night ended while runner was down`);
    checkpoint.status = "complete_late";
    await writeAtomic(checkpointPath, JSON.stringify(checkpoint, null, 2));

    const ledgerPath = resolve(cwd, "runs/proof-ledger.jsonl");
    const records = await readLedger(ledgerPath);
    const chain = verifyLedger(records);
    const report = buildMorningReport(records, chain);
    const reportPath = resolve(cwd, `runs/morning-report-${new Date(endsAt).toISOString().split("T")[0]}.md`);
    await writeAtomic(reportPath, report);
    await appendLog(`REPORT_WRITTEN: ${reportPath}`);

    if (!noPush) {
      try {
        await git(["add", "runs/"], cwd);
        await git(["commit", "-m", `Night Clerk night run ${nightId} complete_late`], cwd);
        await git(["push", "origin", "main"], cwd);
        await appendLog(`COMMIT and PUSH successful`);
      } catch (err) {
        await appendLog(`PUSH_FAILED: ${err.message}`);
      }
    }
    await rm(lockPath, { force: true }).catch(() => {});
    process.exit(0);
  }

  let gapSeconds = 0;
  if (decision === "resume") {
    nightId = checkpoint.nightId;
    startedAt = checkpoint.startedAt;
    endsAt = checkpoint.endsAt;
    nextSlot = checkpoint.nextSlot;
    completedSlots = checkpoint.completedSlots;
    sessionsAttempted = checkpoint.sessionsAttempted;
    requestsReserved = checkpoint.requestsReserved;
    degraded = checkpoint.degraded;
    degradedReason = checkpoint.degradedReason;
    lastSessionStartedAt = checkpoint.lastSessionStartedAt ?? 0;
    gapSeconds = Math.floor((nowMs - checkpoint.lastHeartbeatAt) / 1000);
    logStreamPath = resolve(cwd, `runs/night-${new Date(startedAt).toISOString().split("T")[0]}.log`);
    await appendLog(`RESUME: gap since last heartbeat was ${gapSeconds} seconds`);
  } else {
    nightId = `night-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;
    startedAt = nowMs;
    endsAt = startedAt + durationMs;
    nextSlot = 0;
    completedSlots = [];
    sessionsAttempted = 0;
    requestsReserved = 0;
    degraded = false;
    degradedReason = null;
    lastSessionStartedAt = 0;
    logStreamPath = resolve(cwd, `runs/night-${dateStr}.log`);
    await appendLog(`NIGHT_START: config duration=${durationMs}ms interval=${intervalMs}ms maxIssues=${maxIssues} requestCap=${requestCap} perSession=${perSessionRequests} project=${project} rehearsal=${rehearsal}`);
  }

  const { slotOffsetsMs, maxSessions, reduced } = planNight({
    durationMs: endsAt - startedAt,
    intervalMs,
    maxIssues,
    requestCap,
    perSessionRequests,
  });

  if (reduced) {
    await appendLog(`DEGRADED: request cap required reducing max sessions to ${maxSessions}`);
  }

  const saveCheckpoint = async (status) => {
    const cp = {
      nightId,
      startedAt,
      endsAt,
      status,
      nextSlot,
      completedSlots,
      sessionsAttempted,
      requestsReserved,
      degraded,
      degradedReason,
      lastHeartbeatAt: Date.now(),
      lastSessionStartedAt,
      pid: process.pid,
    };
    await writeAtomic(checkpointPath, JSON.stringify(cp, null, 2));
  };

  await saveCheckpoint(degraded ? "degraded" : "running");

  const hbIntervalMs = rehearsal ? 5000 : 60000;
  const hbTimer = setInterval(async () => {
    await saveCheckpoint(degraded ? "degraded" : "running");
    await appendLog(`HEARTBEAT: nextSlot=${nextSlot} requestsReserved=${requestsReserved}`);
  }, hbIntervalMs);

  let consecutivePushFailures = 0;

  try {
    for (let i = nextSlot; i < slotOffsetsMs.length; i++) {
      const offset = slotOffsetsMs[i];
      const targetTime = startedAt + offset;
      const now = Date.now();

      if (now < targetTime) {
        const waitMs = targetTime - now;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }

      if (lastSessionStartedAt > 0) {
        const elapsedSinceLast = Date.now() - lastSessionStartedAt;
        if (elapsedSinceLast < intervalMs) {
          const waitGap = intervalMs - elapsedSinceLast;
          await new Promise((resolve) => setTimeout(resolve, waitGap));
        }
      }

      if (Date.now() >= endsAt) {
        break;
      }

      nextSlot = i;
      await appendLog(`SLOT_START: slot ${i} at offset ${offset}ms`);

      const ledgerPath = resolve(cwd, "runs/proof-ledger.jsonl");

      if (requestsReserved + perSessionRequests > requestCap || degraded) {
        if (!degraded) {
          degraded = true;
          degradedReason = "request cap exceeded";
          await appendLog(`DEGRADED: ${degradedReason}`);
        }
        const gate = await fetchGateStatus(project);
        const openIssues = project ? await fetchOpenIssues(project).catch(() => []) : [];
        await appendLedger(ledgerPath, {
          type: "scan",
          runId: `${nightId}-slot-${i}`,
          openIssues: openIssues.length,
          gateBefore: gate.status,
          degraded: true,
          reason: degradedReason,
        });
        await appendLog(`SLOT_SCAN_ONLY: slot ${i} executed scan only`);
        completedSlots.push(i);
        nextSlot = i + 1;
        await saveCheckpoint("degraded");

        if (!rehearsal && !noPush) {
          try {
            const statusOut = await git(["status", "--porcelain"], cwd);
            if (statusOut.includes("runs/proof-ledger.jsonl")) {
              await git(["add", "runs/proof-ledger.jsonl"], cwd);
              const commitMsg = `Night Clerk ledger checkpoint slot ${i}`;
              await git(["commit", "-m", commitMsg], cwd);
              await git(["push", "origin", "main"], cwd);
              await appendLog(`PUSH_OK`);
              consecutivePushFailures = 0;
            }
          } catch (pushErr) {
            consecutivePushFailures++;
            await appendLog(`PUSH_FAILED: ${pushErr.message}`);
            if (consecutivePushFailures >= 2) {
              degraded = true;
              degradedReason = "push failing twice consecutively";
              await appendLog(`DEGRADED: ${degradedReason}`);
            }
          }
        }
        continue;
      }

      requestsReserved += perSessionRequests;
      sessionsAttempted += 1;
      lastSessionStartedAt = Date.now();
      await saveCheckpoint("running");

      let runResult = null;
      let stderrText = "";
      try {
        const runOnceEnv = {
          ...process.env,
          TIRION_MAX_REQUESTS: String(perSessionRequests),
        };
        if (project) {
          runOnceEnv.SONAR_PROJECT_KEY = project;
        }
        const timeoutMs = rehearsal ? 60000 : 900000;
        const runOnceArgs = ["src/run-once.js", "--cwd", cwd, "--tirion-bin", tirionBin];
        if (project) {
          runOnceArgs.push("--project", project);
        }
        if (issueFile) {
          runOnceArgs.push("--issue-file", issueFile);
        }
        const { stdout, stderr } = await exec(
          "node",
          runOnceArgs,
          { cwd, env: runOnceEnv, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }
        );
        stderrText = stderr;
        runResult = parseRunOnceOutput(stdout);
      } catch (err) {
        stderrText = err.stderr || err.message;
        await appendLog(`SLOT_RESULT: spawn error or timeout: ${err.message}`);
      }

      if (!runResult) {
        degraded = true;
        degradedReason = "run-once failed or produced invalid json";
        await appendLog(`DEGRADED: ${degradedReason}, last 300 chars of stderr: ${stderrText.slice(-300)}`);
        await saveCheckpoint("degraded");
        completedSlots.push(i);
        nextSlot = i + 1;
        continue;
      }

      const noIssueClaimed = runResult.result === "no safe unclaimed issue" || !runResult.issue;
      if (noIssueClaimed) {
        requestsReserved = Math.max(0, requestsReserved - perSessionRequests);
        sessionsAttempted = Math.max(0, sessionsAttempted - 1);
        await appendLog(`RESERVATION_RELEASED: slot ${i}`);
        await saveCheckpoint(degraded ? "degraded" : "running");
      }

      await appendLog(formatSlotResult(runResult));

      if (runResult.tirionError && isQuotaError(runResult.tirionError)) {
        degraded = true;
        degradedReason = `quota error: ${runResult.tirionError}`;
        await appendLog(`DEGRADED: ${degradedReason}`);
        await saveCheckpoint("degraded");
      }

      if (rehearsal) {
        await appendLog(`REHEARSAL: skipping git commit and push`);
      } else {
        try {
          const verdict = runResult.verdict;
          const claimedFile = runResult.file;
          const changedFiles = runResult.changedFiles || [];

          if ((verdict === "MERGE" || verdict === "MERGE_CANDIDATE") && claimedFile) {
            const statusOut = await git(["status", "--porcelain"], cwd);
            if (statusOut.trim().length > 0) {
              await git(["add", claimedFile, "runs/proof-ledger.jsonl"], cwd);
              const stagedOut = await git(["diff", "--cached", "--name-only"], cwd);
              if (stagedOut.trim().length > 0) {
                const rulePart = runResult.rule ? ` ${runResult.rule}` : "";
                const commitMsg = `Night Clerk overnight fix ${runResult.issue}${rulePart}`;
                const commitOut = await git(["commit", "-m", commitMsg], cwd);
                await appendLog(`COMMIT: ${commitOut.split("\n")[0]}`);
                
                await git(["push", "origin", "main"], cwd);
                await appendLog(`PUSH_OK`);
                consecutivePushFailures = 0;

                let gateOk = false;
                const pollStart = Date.now();
                let finalGateStatus = "UNKNOWN";
                let pollReason = null;
                while (Date.now() - pollStart < 600000) {
                  const gStatus = await fetchGateStatus(project);
                  finalGateStatus = gStatus.status;
                  pollReason = gStatus.reason;
                  if (gStatus.status === "OK" || gStatus.status === "ERROR") {
                    gateOk = true;
                    break;
                  }
                  await new Promise((res) => setTimeout(res, 60000));
                }
                await appendLedger(ledgerPath, {
                  type: "gate_confirmation",
                  nightId,
                  issueKey: runResult.issue,
                  gateStatus: finalGateStatus,
                  reason: pollReason,
                });
                await appendLog(`GATE_CONFIRMATION: gate status ${finalGateStatus}`);
              }
            }

          } else if (verdict === "QUARANTINE" && changedFiles.length > 0) {
            for (const f of changedFiles) {
              await git(["checkout", "--", f], cwd).catch(() => {
                rm(resolve(cwd, f), { force: true }).catch(() => {});
              });
            }
            await appendLog(`REVERT: reverted changed files for quarantined issue`);
            const statusOut = await git(["status", "--porcelain"], cwd);
            if (statusOut.includes("runs/proof-ledger.jsonl")) {
              await git(["add", "runs/proof-ledger.jsonl"], cwd);
              const commitMsg = `Night Clerk ledger checkpoint slot ${i}`;
              await git(["commit", "-m", commitMsg], cwd);
              await git(["push", "origin", "main"], cwd);
              await appendLog(`PUSH_OK`);
              consecutivePushFailures = 0;
            }
          } else {
            const statusOut = await git(["status", "--porcelain"], cwd);
            if (statusOut.includes("runs/proof-ledger.jsonl")) {
              await git(["add", "runs/proof-ledger.jsonl"], cwd);
              const commitMsg = `Night Clerk ledger checkpoint slot ${i}`;
              await git(["commit", "-m", commitMsg], cwd);
              await git(["push", "origin", "main"], cwd);
              await appendLog(`PUSH_OK`);
              consecutivePushFailures = 0;
            }
          }
        } catch (pushErr) {
          consecutivePushFailures++;
          await appendLog(`PUSH_FAILED: ${pushErr.message}`);
          if (consecutivePushFailures >= 2) {
            degraded = true;
            degradedReason = "push failing twice consecutively";
            await appendLog(`DEGRADED: ${degradedReason}`);
          }
        }
      }

      completedSlots.push(i);
      nextSlot = i + 1;
      await saveCheckpoint(degraded ? "degraded" : "running");
    }

    while (Date.now() < endsAt) {
      const remaining = endsAt - Date.now();
      if (remaining <= 0) break;
      await new Promise((res) => setTimeout(res, Math.min(remaining, hbIntervalMs)));
      if (Date.now() < endsAt) {
        await saveCheckpoint(degraded ? "degraded" : "running");
        await appendLog(`HEARTBEAT: nextSlot=${nextSlot} requestsReserved=${requestsReserved}`);
      }
    }
    clearInterval(hbTimer);

    const ledgerPath = resolve(cwd, "runs/proof-ledger.jsonl");
    await appendLedger(ledgerPath, {
      type: "night_end",
      nightId,
      slotsCompleted: completedSlots.length,
      sessionsAttempted,
      requestsReserved,
      requestCap,
      degraded,
      degradedReason,
    });

    const records = await readLedger(ledgerPath);
    const chain = verifyLedger(records);
    const report = buildMorningReport(records, chain);
    const reportDateStr = new Date(endsAt).toISOString().split("T")[0];
    const reportPath = resolve(cwd, `runs/morning-report-${reportDateStr}.md`);
    await writeAtomic(reportPath, report);
    await appendLog(`REPORT_WRITTEN: ${reportPath}`);

    await saveCheckpoint("complete");
    await appendLog(`NIGHT_END: completedSlots=${completedSlots.length} sessionsAttempted=${sessionsAttempted} requestsReserved=${requestsReserved} degraded=${degraded}`);

    if (noPush) {
      console.log("REHEARSAL: skipping final commit and push");
    } else {
      try {
        await rm(lockPath, { force: true }).catch(() => {});
        await git(["add", "runs/"], cwd);
        const finalCommitMsg = `Night Clerk night run ${nightId} complete`;
        await git(["commit", "-m", finalCommitMsg], cwd);
        await git(["push", "origin", "main"], cwd);
        console.log("COMMIT and PUSH successful for final night report and ledger");
      } catch (finalErr) {
        console.error(`PUSH_FAILED on final commit: ${finalErr.message}`);
      }
    }

    process.exit(0);

  } catch (err) {
    clearInterval(hbTimer);
    await rm(lockPath, { force: true }).catch(() => {});
    console.error("Unrecoverable error in night runner:", err);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
