import assert from "node:assert/strict";
import test from "node:test";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

test("every .js file in src passes node check", async () => {
  const srcDir = path.join(process.cwd(), "src");
  const entries = await readdir(srcDir, { withFileTypes: true });
  const jsFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith(".js"))
    .map((e) => path.join(srcDir, e.name));

  assert.ok(jsFiles.length > 0, "should find js files in src");

  for (const file of jsFiles) {
    const { code } = await exec(process.execPath, ["--check", file]).catch((err) => err);
    assert.strictEqual(code ?? 0, 0, `node --check failed on ${file}`);
  }
});
