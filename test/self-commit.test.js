import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { resolveLedgerPath } from "../src/ledger.js";

const exec = promisify(execFile);

test("regression: self commit by fix agent is detected, recorded, and not quarantined as no change", async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "night-clerk-selfcommit-"));
  try {
    await exec("git", ["init"], { cwd: tmpDir });
    await exec("git", ["config", "user.name", "Test User"], { cwd: tmpDir });
    await exec("git", ["config", "user.email", "test@example.com"], { cwd: tmpDir });
    await fs.promises.writeFile(path.join(tmpDir, "package.json"), JSON.stringify({ name: "test-repo", version: "1.0.0", type: "module", scripts: { test: "node --test" } }));
    await fs.promises.mkdir(path.join(tmpDir, "src"), { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, "src", "billing.js"), "export function legacyCode() { return 42; }\n");
    await fs.promises.mkdir(path.join(tmpDir, "test"), { recursive: true });
    await fs.promises.writeFile(path.join(tmpDir, "test", "billing.test.js"), "import test from 'node:test'; import assert from 'node:assert'; test('ok', () => assert.equal(1, 1));\n");
    await exec("git", ["add", "."], { cwd: tmpDir });
    await exec("git", ["commit", "-m", "initial"], { cwd: tmpDir });

    const fakeBinPath = path.join(tmpDir, "fake-tirion.sh");
    const script = `#!/usr/bin/env bash
cd "${tmpDir}"
echo "// fix" >> src/billing.js
git add src/billing.js
git commit -m "self fix commit"
exit 0
`;
    await fs.promises.writeFile(fakeBinPath, script, { mode: 0o755 });

    const runOnceScript = path.resolve("src/run-once.js");
    const issuesJsonPath = path.join(tmpDir, "issues.json");
    const issues = [{
      key: "ISSUE-SELF-1",
      rule: "javascript:S7773",
      message: "Fix billing",
      component: "test-repo:src/billing.js",
      file: "src/billing.js",
      line: 1
    }];
    await fs.promises.writeFile(issuesJsonPath, JSON.stringify(issues));

    const ledgerruns = path.join(tmpDir, "runs");
    await fs.promises.mkdir(ledgerruns, { recursive: true });
    await fs.promises.writeFile(path.join(ledgerruns, ".gitkeep"), "");

    await exec("git", ["add", "fake-tirion.sh", "issues.json", "runs/.gitkeep"], { cwd: tmpDir });
    await exec("git", ["commit", "-m", "setup files"], { cwd: tmpDir });

    const ledgerPath = path.join(ledgerruns, "proof-ledger.jsonl");

    await exec(process.execPath, [
      runOnceScript,
      "--cwd", tmpDir,
      "--issue-file", issuesJsonPath,
      "--ledger", ledgerPath,
      "--tirion-bin", fakeBinPath
    ], {
      cwd: tmpDir,
      env: { ...process.env, TIRION_BIN: fakeBinPath, SONAR_PROJECT_KEY: "test-repo" }
    });

    const ledgerRaw = await fs.promises.readFile(ledgerPath, "utf8");
    const records = ledgerRaw
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line));

    const verdictRecord = records.find((r) => r.type === "verdict" && r.issueKey === "ISSUE-SELF-1");
    assert.ok(verdictRecord, "verdict record exists for ISSUE-SELF-1");
    const reasonsStr = verdictRecord.reasons ? verdictRecord.reasons.join(", ") : "";
    assert.notEqual(verdictRecord.verdict, "QUARANTINE", `verdict is not QUARANTINE, reasons: ${reasonsStr}`);
    assert.ok(verdictRecord.reasons ? !verdictRecord.reasons.includes("Tirion produced no change") : true, "verdict does not have no change reason");
    assert.ok(verdictRecord.selfCommit, "verdict records the self commit");
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
