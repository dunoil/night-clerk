import assert from "node:assert/strict";
import test from "node:test";
import { buildFixPrompt, diffHash } from "../src/tirion.js";
import { fileFromComponent } from "../src/sonar.js";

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
