import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { buildFixPrompt, diffHash, createDefaultTirionHome, assertAbsoluteTirionBin } from "../src/tirion.js";
import { fileFromComponent } from "../src/sonar.js";
import path from "node:path";

test("fix prompt fences Tirion to one issue and one file", () => {
  const prompt = buildFixPrompt(
    { rule: "javascript:S3358", message: "Extract this nested ternary", line: 4 },
    "fixtures/legacy/pricing.js",
  );
  assert.match(prompt, /javascript:S3358/);
  assert.match(prompt, /Edit only fixtures\/legacy\/pricing\.js/);
});

test("diff hash is stable and content sensitive", () => {
  assert.equal(diffHash("a"), diffHash("a"));
  assert.notEqual(diffHash("a"), diffHash("b"));
});

test("component keys map back to file paths", () => {
  assert.equal(fileFromComponent("dunoil_night-clerk:src/a.js", "dunoil_night-clerk"), "src/a.js");
  assert.equal(fileFromComponent("src/a.js", "dunoil_night-clerk"), "src/a.js");
});

test("createDefaultTirionHome creates unique directory with mode 0700", async () => {
  const dir1 = await createDefaultTirionHome();
  const dir2 = await createDefaultTirionHome();
  try {
    assert.notEqual(dir1, dir2);
    assert.ok(fs.existsSync(dir1));
    assert.ok(fs.existsSync(dir2));
    const stat1 = fs.statSync(dir1);
    assert.equal(stat1.mode & 0o777, 0o700);
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("assertAbsoluteTirionBin rejects bare names and accepts absolute paths", () => {
  assert.throws(() => assertAbsoluteTirionBin("tirion"), /absolute path/);
  assert.throws(() => assertAbsoluteTirionBin("relative/path"), /absolute path/);
  assert.throws(() => assertAbsoluteTirionBin(""), /absolute path/);
  assert.throws(() => assertAbsoluteTirionBin(undefined), /absolute path/);

  const abs = path.resolve("/usr/local/bin/tirion");
  assert.doesNotThrow(() => assertAbsoluteTirionBin(abs));
});

