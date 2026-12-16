import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

export const GENESIS_HASH = "0".repeat(64);

export function hashEntry(entry, previousHash) {
  const canonical = JSON.stringify({ ...entry, previousHash });
  return createHash("sha256").update(canonical).digest("hex");
}

export async function readLedger(path) {
  try {
    const text = await readFile(path, "utf8");
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function appendLedger(path, entry) {
  const existing = await readLedger(path);
  const previousHash = existing.length > 0 ? existing[existing.length - 1].hash : GENESIS_HASH;
  const stamped = { ...entry, at: entry.at ?? new Date().toISOString(), previousHash };
  const record = { ...stamped, hash: hashEntry(stamped, previousHash) };
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function verifyLedger(records) {
  let previousHash = GENESIS_HASH;
  for (const [index, record] of records.entries()) {
    const { hash, ...rest } = record;
    if (rest.previousHash !== previousHash) {
      return { ok: false, index, reason: "previousHash does not match the prior record" };
    }
    if (hashEntry(rest, previousHash) !== hash) {
      return { ok: false, index, reason: "record hash does not match its contents" };
    }
    previousHash = hash;
  }
  return { ok: true, count: records.length, head: previousHash };
}
