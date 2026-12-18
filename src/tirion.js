import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Tirion is the only worker allowed to change code. Omega hands it one
// claimed issue at a time, headless, with a hard model request cap so a
// free tier night cannot run away. The prompt fences the edit to one file.
export function buildFixPrompt(issue, file) {
  return [
    `Fix exactly one SonarQube issue and nothing else.`,
    `Rule: ${issue.rule}`,
    `Message: ${issue.message}`,
    `File: ${file}${issue.line ? `, line ${issue.line}` : ""}`,
    `Edit only ${file}. Do not change behavior, exports, or thresholds.`,
    `Do not touch tests, configuration, or any other file.`,
    `Do not touch runs/proof-ledger.jsonl, any ledger file, or git history. The proof ledger belongs to the court, not the fix.`,
    `Run the test suite when you are done and report the result.`,
  ].join("\n");
}

export async function createDefaultTirionHome() {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "night-clerk-tirion-"));
  await fs.promises.chmod(dir, 0o700);
  return dir;
}

export function assertAbsoluteTirionBin(tirionBin) {
  if (!tirionBin || !path.isAbsolute(tirionBin)) {
    throw new Error("tirionBin must be an absolute path");
  }
}

export function runTirionFix({ issue, file, cwd, tirionBin, timeoutMs = 600_000 }) {
  assertAbsoluteTirionBin(tirionBin);
  const prompt = buildFixPrompt(issue, file);
  const args = [
    "--prompt", prompt,
    "--mode", "build",
    "--access", "workspace",
    "--build-provider-profile", process.env.TIRION_PROVIDER_PROFILE ?? "google",
    "--build-base-model", process.env.TIRION_MODEL ?? "gemini-3.5-flash-lite",
    "--reasoning-effort", "low",
    "--max-model-requests", String(process.env.TIRION_MAX_REQUESTS ?? 20),
    "--no-subagents",
    "--format", "result-json",
    "-C", cwd,
  ];
  const startedAt = new Date().toISOString();

  async function prepareAndRun() {
    let tirionHome = process.env.TIRION_HOME;
    let createdHome = false;
    if (!tirionHome) {
      tirionHome = await createDefaultTirionHome();
      createdHome = true;
    }
    return { tirionHome, createdHome };
  }

  return new Promise((resolve) => {
    prepareAndRun()
      .then(({ tirionHome, createdHome }) => {
        const child = spawn(tirionBin, args, {
          cwd,
          env: { ...process.env, TIRION_HOME: tirionHome },
        });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });

        async function cleanupAndResolve(result) {
          if (createdHome) {
            try {
              await fs.promises.rm(tirionHome, { recursive: true, force: true });
            } catch {}
          }
          resolve(result);
        }

        child.on("error", (error) => {
          clearTimeout(timer);
          cleanupAndResolve({ ok: false, exitCode: null, startedAt, finishedAt: new Date().toISOString(), error: error.message, stdout, stderr }).catch(() => {});
        });
        child.on("close", (exitCode) => {
          clearTimeout(timer);
          cleanupAndResolve({ ok: exitCode === 0, exitCode, startedAt, finishedAt: new Date().toISOString(), stdout, stderr }).catch(() => {});
        });
      })
      .catch((err) => {
        resolve({ ok: false, exitCode: null, startedAt, finishedAt: new Date().toISOString(), error: err.message, stdout: "", stderr: "" });
      });
  });
}

export function diffHash(diffText) {
  return createHash("sha256").update(diffText).digest("hex");
}
