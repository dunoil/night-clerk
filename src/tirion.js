import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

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
    `Run the test suite when you are done and report the result.`,
  ].join("\n");
}

export function runTirionFix({ issue, file, cwd, tirionBin = "tirion", timeoutMs = 600_000 }) {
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
  return new Promise((resolve) => {
    const child = spawn(tirionBin, args, {
      cwd,
      env: { ...process.env, TIRION_HOME: process.env.TIRION_HOME ?? "/tmp/night-clerk-tirion-home" },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, exitCode: null, startedAt, finishedAt: new Date().toISOString(), error: error.message, stdout, stderr });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ ok: exitCode === 0, exitCode, startedAt, finishedAt: new Date().toISOString(), stdout, stderr });
    });
  });
}

export function diffHash(diffText) {
  return createHash("sha256").update(diffText).digest("hex");
}
