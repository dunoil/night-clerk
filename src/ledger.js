import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export const GENESIS_HASH = "0".repeat(64);

export function hashEntry(entry, previousHash) {
  const canonical = JSON.stringify({ ...entry, previousHash });
  return createHash("sha256").update(canonical).digest("hex");
}

export function resolveLedgerPath(ledgerPath) {
  const resolved = resolve(process.cwd(), ledgerPath);
  const cwd = process.cwd();
  if (resolved !== cwd && !resolved.startsWith(cwd + "/")) {
    throw new Error(`Access denied: path traversal outside working directory: ${ledgerPath}`);
  }
  return resolved;
}

const ledgerLocks = new Map();

async function withLedgerLock(targetPath, fn) {
  let current = ledgerLocks.get(targetPath) || Promise.resolve();
  const promise = current.catch(() => {}).then(async () => {
    return await acquireFileLockAndExecute(targetPath, fn);
  });
  ledgerLocks.set(targetPath, promise);
  try {
    return await promise;
  } finally {
    if (ledgerLocks.get(targetPath) === promise) {
      ledgerLocks.delete(targetPath);
    }
  }
}

async function acquireFileLockAndExecute(targetPath, fn) {
  const lockPath = targetPath + ".lock";
  await mkdir(dirname(targetPath), { recursive: true });
  const startTime = Date.now();
  const timeoutMs = 5000;
  const pollMs = 50;
  let staleRetried = false;

  while (true) {
    try {
      await writeFile(lockPath, String(Date.now()), { flag: "wx" });
      break;
    } catch (error) {
      if (error.code === "EEXIST") {
        try {
          const content = await readFile(lockPath, "utf8");
          const ts = Number.parseInt(content, 10);
          if (!Number.isNaN(ts) && Date.now() - ts > 30000 && !staleRetried) {
            staleRetried = true;
            await rm(lockPath, { force: true });
            continue;
          }
        } catch (readErr) {
          // ignore read/rm error on stale lock check
        }

        if (Date.now() - startTime > timeoutMs) {
          throw new Error(`Could not acquire lock for ledger: ${targetPath}`);
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      } else {
        throw error;
      }
    }
  }

  try {
    return await fn();
  } finally {
    await rm(lockPath, { force: true }).catch(() => {});
  }
}

export async function readLedger(path) {
  try {
    const targetPath = resolveLedgerPath(path);
    const text = await readFile(targetPath, "utf8");
    const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
    const records = [];
    for (let i = 0; i < lines.length; i++) {
      try {
        records.push(JSON.parse(lines[i]));
      } catch (err) {
        if (i === lines.length - 1) {
          break;
        } else {
          throw err;
        }
      }
    }
    return records;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function readAndCleanLedgerInternal(targetPath) {
  try {
    const text = await readFile(targetPath, "utf8");
    const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
    const records = [];
    let hasTornTail = false;
    for (let i = 0; i < lines.length; i++) {
      try {
        records.push(JSON.parse(lines[i]));
      } catch (err) {
        if (i === lines.length - 1) {
          hasTornTail = true;
          break;
        } else {
          throw err;
        }
      }
    }
    if (hasTornTail) {
      const cleaned = records.map((r) => JSON.stringify(r)).join("\n") + (records.length > 0 ? "\n" : "");
      await writeFile(targetPath, cleaned, "utf8");
    }
    return records;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function appendLedger(path, entry) {
  const targetPath = resolveLedgerPath(path);
  return await withLedgerLock(targetPath, async () => {
    const existing = await readAndCleanLedgerInternal(targetPath);
    const previousHash = existing.length > 0 ? existing[existing.length - 1].hash : GENESIS_HASH;
    const seq = existing.length;
    const stamped = { ...entry, seq, at: entry.at ?? new Date().toISOString(), previousHash };
    const record = { ...stamped, hash: hashEntry(stamped, previousHash) };
    await mkdir(dirname(targetPath), { recursive: true });
    await appendFile(targetPath, `${JSON.stringify(record)}\n`, "utf8");
    return record;
  });
}

export async function appendClaimOnce(path, entry, isSettled) {
  const targetPath = resolveLedgerPath(path);
  return await withLedgerLock(targetPath, async () => {
    const existing = await readAndCleanLedgerInternal(targetPath);
    if (typeof isSettled === "function" && isSettled(existing, entry)) {
      return { claimed: false, records: existing };
    }
    const previousHash = existing.length > 0 ? existing[existing.length - 1].hash : GENESIS_HASH;
    const seq = existing.length;
    const stamped = { ...entry, seq, at: entry.at ?? new Date().toISOString(), previousHash };
    const record = { ...stamped, hash: hashEntry(stamped, previousHash) };
    await mkdir(dirname(targetPath), { recursive: true });
    await appendFile(targetPath, `${JSON.stringify(record)}\n`, "utf8");
    return { claimed: true, record };
  });
}

export function verifyLedger(records) {
  let previousHash = GENESIS_HASH;
  const seenHashes = new Set();
  for (const [index, record] of records.entries()) {
    const { hash, ...rest } = record;
    if (seenHashes.has(hash)) {
      return { ok: false, index, reason: "duplicate record hash" };
    }
    seenHashes.add(hash);

    if (record.seq !== undefined && record.seq !== null) {
      if (record.seq !== index) {
        return { ok: false, index, reason: "seq does not match record index" };
      }
    }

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
