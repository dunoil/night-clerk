#!/usr/bin/env bash
set -u

# Pull the plug test script for Night Clerk
# Proves crash recovery, atomic claims, resume logic, attempt caps, quarantine, and hash-chained ledgers.

FAIL_COUNT=0
KEEP_FLAG="${KEEP:-0}"

cleanup() {
  if [[ -n "${TEMP_DIR}" && -d "${TEMP_DIR}" ]]; then
    if [[ "${KEEP_FLAG}" == "1" || "${FAIL_COUNT}" -gt 0 ]]; then
      echo "[PULL-PLUG] Retaining temp dir: ${TEMP_DIR}"
    else
      rm -rf "${TEMP_DIR}"
    fi
  fi
}
trap cleanup EXIT

SOURCE_ARG="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
CLONE_ROOT=""
TEMP_DIR=""

TEMP_DIR="$(mktemp -d)"
echo "[PULL-PLUG] $(date +%T) Created temporary workspace: ${TEMP_DIR}"

# Determine source
if [[ -d "${SOURCE_ARG}" ]]; then
  SOURCE_ABS="$(cd "${SOURCE_ARG}" && pwd)"
  echo "[PULL-PLUG] $(date +%T) Cloning local repository from ${SOURCE_ABS}..."
  git clone -q "${SOURCE_ABS}" "${TEMP_DIR}/clone"
else
  echo "[PULL-PLUG] $(date +%T) Cloning git repository from ${SOURCE_ARG}..."
  git clone -q "${SOURCE_ARG}" "${TEMP_DIR}/clone"
fi

CLONE_DIR="${TEMP_DIR}/clone"
export PULL_PLUG_CLONE="${CLONE_DIR}"

# Node modules setup
if [[ -n "${NIGHT_CLERK_NODE_MODULES:-}" && -d "${NIGHT_CLERK_NODE_MODULES}" ]]; then
  echo "[PULL-PLUG] $(date +%T) Linking NIGHT_CLERK_NODE_MODULES (offline rehearsal shortcut)..."
  ln -s "${NIGHT_CLERK_NODE_MODULES}" "${CLONE_DIR}/node_modules"
else
  echo "[PULL-PLUG] $(date +%T) Installing dependencies with npm ci --ignore-scripts (falling back to npm install --ignore-scripts if needed)..."
  if ! (cd "${CLONE_DIR}" && npm ci --no-audit --no-fund --ignore-scripts); then
    echo "[PULL-PLUG] $(date +%T) npm ci failed, falling back to npm install --ignore-scripts..."
    (cd "${CLONE_DIR}" && npm install --no-audit --no-fund --ignore-scripts)
  fi
fi

# Write issues.json OUTSIDE the clone in TEMP_DIR
ISSUES_FILE="${TEMP_DIR}/issues.json"
cat << 'EOF' > "${ISSUES_FILE}"
[
  {
    "key": "pull-the-plug:pricing:S3358:8",
    "rule": "javascript:S3358",
    "file": "fixtures/legacy/pricing.js",
    "line": 8,
    "message": "Refactor this nested ternary operation into an independent statement."
  }
]
EOF

# Create Marker file for fake Tirion binaries
MARKER_FILE="${TEMP_DIR}/tirion-marker.log"
export PULL_PLUG_MARKER="${MARKER_FILE}"
touch "${MARKER_FILE}"

# Create Fake Tirion Binaries OUTSIDE clone
SLOW_TIRION="${TEMP_DIR}/fake-tirion-slow"
cat << 'EOF' > "${SLOW_TIRION}"
#!/usr/bin/env bash
echo "$(date): slow tirion invoked" >> "${PULL_PLUG_MARKER}"
sleep 60
exit 0
EOF
chmod +x "${SLOW_TIRION}"

FAST_TIRION="${TEMP_DIR}/fake-tirion-fast"
cat << 'EOF' > "${FAST_TIRION}"
#!/usr/bin/env bash
echo "$(date): fast tirion invoked" >> "${PULL_PLUG_MARKER}"
if [[ -n "${PULL_PLUG_CLONE:-}" && -f "${PULL_PLUG_CLONE}/fixtures/legacy/pricing.js" ]]; then
  echo "// pull the plug rehearsal fix" >> "${PULL_PLUG_CLONE}/fixtures/legacy/pricing.js"
fi
exit 0
EOF
chmod +x "${FAST_TIRION}"

LEDGER_PATH="${CLONE_DIR}/runs/pull-the-plug-ledger.jsonl"

helper_counts() {
  local lpath="$1"
  (
    cd "${CLONE_DIR}" && node --input-type=module -e "
      import { readLedger } from './src/ledger.js';
      const recs = await readLedger('${lpath}');
      const claims = recs.filter(r => r.type === 'claim').length;
      const resumes = recs.filter(r => r.type === 'resume').length;
      const verdicts = recs.filter(r => r.type === 'verdict');
      const verdictTypes = verdicts.map(v => v.verdict).join(',');
      console.log(JSON.stringify({ claims, resumes, verdicts: verdicts.length, verdictTypes }));
    "
  )
}

MARKER_COUNT_FN() {
  if [[ -f "${MARKER_FILE}" ]]; then
    grep -c "invoked" "${MARKER_FILE}" || true
  else
    echo 0
  fi
}

# SCENARIO 1: Kill mid fix
echo ""
echo "[PULL-PLUG] === SCENARIO 1: Kill mid fix ==="
echo "[PULL-PLUG] $(date +%T) Starting runner in background with slow fake Tirion..."
(cd "${CLONE_DIR}" && exec node src/run-once.js --cwd "${CLONE_DIR}" --ledger "${LEDGER_PATH}" --issue-file "${ISSUES_FILE}" --tirion-bin "${SLOW_TIRION}") > "${TEMP_DIR}/runner.log" 2>&1 &
RUNNER_PID=$!

echo "[PULL-PLUG] $(date +%T) Polling ledger for claim record (up to 120s)..."
CLAIMED=0
for i in {1..120}; do
  if [[ -f "${LEDGER_PATH}" ]]; then
    COUNTS=$(helper_counts "${LEDGER_PATH}")
    CLAIMS=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).claims)")
    if [[ "${CLAIMS}" -gt 0 ]]; then
      CLAIMED=1
      break
    fi
  fi
  if ! kill -0 "${RUNNER_PID}" 2>/dev/null; then
    break
  fi
  sleep 1
done

if [[ "${CLAIMED}" -eq 1 ]]; then
  echo "[PULL-PLUG] $(date +%T) Claim detected, killing runner PID ${RUNNER_PID} (-9)..."
  kill -9 "${RUNNER_PID}" 2>/dev/null || true
  wait "${RUNNER_PID}" 2>/dev/null || true
  
  COUNTS=$(helper_counts "${LEDGER_PATH}")
  CLAIMS=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).claims)")
  VERDICTS=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdicts)")
  
  if [[ "${CLAIMS}" -eq 1 && "${VERDICTS}" -eq 0 ]]; then
    echo "PASS plug pulled mid fix: claim recorded, no verdict yet"
  else
    echo "FAIL plug pulled mid fix: expected 1 claim and 0 verdicts, got claims=${CLAIMS}, verdicts=${VERDICTS}"
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
else
  if ! kill -0 "${RUNNER_PID}" 2>/dev/null; then
    echo "FAIL plug pulled mid fix: runner exited before claiming"
    if [[ -f "${TEMP_DIR}/runner.log" ]]; then
      echo "--- Runner output ---"
      cat "${TEMP_DIR}/runner.log"
      echo "---------------------"
    fi
  else
    echo "FAIL plug pulled mid fix: timeout waiting for claim record"
  fi
  kill -9 "${RUNNER_PID}" 2>/dev/null || true
  wait "${RUNNER_PID}" 2>/dev/null || true
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# SCENARIO 2: Restart resumes
echo ""
echo "[PULL-PLUG] === SCENARIO 2: Restart resumes ==="
echo "[PULL-PLUG] $(date +%T) Running runner in foreground with fast fake Tirion (resuming interrupted claim)..."
(cd "${CLONE_DIR}" && node src/run-once.js --cwd "${CLONE_DIR}" --ledger "${LEDGER_PATH}" --issue-file "${ISSUES_FILE}" --tirion-bin "${FAST_TIRION}")
EXIT_CODE=$?

COUNTS=$(helper_counts "${LEDGER_PATH}")
RESUMES=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).resumes)")
CLAIMS=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).claims)")
VERDICTS=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdicts)")
VERDICT_TYPES=$(echo "${COUNTS}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdictTypes)")

VERIFY_OUT=$(cd "${CLONE_DIR}" && node src/verify-ledger.js "${LEDGER_PATH}")
VERIFY_OK=$(echo "${VERIFY_OUT}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).ok)")

if [[ "${EXIT_CODE}" -eq 0 ]]; then
  echo "PASS scenario 2 exit code is 0"
else
  echo "FAIL scenario 2 exit code: expected 0, got ${EXIT_CODE}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${RESUMES}" -ge 1 ]]; then
  echo "PASS scenario 2 resume record present (${RESUMES})"
else
  echo "FAIL scenario 2 resume record missing"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${CLAIMS}" -eq 2 ]]; then
  echo "PASS scenario 2 claims count correct (2 claims)"
else
  echo "FAIL scenario 2 claims count: expected 2, got ${CLAIMS}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${VERDICTS}" -eq 1 && "${VERDICT_TYPES}" == "MERGE_CANDIDATE" ]]; then
  echo "PASS scenario 2 verdict recorded: MERGE_CANDIDATE (gate UNKNOWN without SonarQube, stated in output)"
else
  echo "FAIL scenario 2 verdict: expected exactly one MERGE_CANDIDATE, got verdicts=${VERDICTS}, types=${VERDICT_TYPES}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${VERIFY_OK}" == "true" ]]; then
  echo "PASS scenario 2 verify-ledger ok true"
else
  echo "FAIL scenario 2 verify-ledger ok false"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# SCENARIO 3: Finished work is not redone
echo ""
echo "[PULL-PLUG] === SCENARIO 3: Finished work is not redone ==="
MARKERS_BEFORE=$(MARKER_COUNT_FN)
COUNTS_BEFORE=$(helper_counts "${LEDGER_PATH}")

echo "[PULL-PLUG] $(date +%T) Running runner again when issue is already settled..."
RUN_OUTPUT=$(cd "${CLONE_DIR}" && node src/run-once.js --cwd "${CLONE_DIR}" --ledger "${LEDGER_PATH}" --issue-file "${ISSUES_FILE}" --tirion-bin "${FAST_TIRION}" 2>&1)
echo "${RUN_OUTPUT}"

MARKERS_AFTER=$(MARKER_COUNT_FN)
COUNTS_AFTER=$(helper_counts "${LEDGER_PATH}")

if [[ "${MARKERS_BEFORE}" -eq "${MARKERS_AFTER}" ]]; then
  echo "PASS scenario 3 marker count did not increase (Tirion not invoked)"
else
  echo "FAIL scenario 3 marker count increased: before=${MARKERS_BEFORE}, after=${MARKERS_AFTER}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

CLAIMS_BEFORE=$(echo "${COUNTS_BEFORE}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).claims)")
CLAIMS_AFTER=$(echo "${COUNTS_AFTER}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).claims)")
VERDICTS_BEFORE=$(echo "${COUNTS_BEFORE}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdicts)")
VERDICTS_AFTER=$(echo "${COUNTS_AFTER}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdicts)")

if [[ "${CLAIMS_BEFORE}" -eq "${CLAIMS_AFTER}" && "${VERDICTS_BEFORE}" -eq "${VERDICTS_AFTER}" ]]; then
  echo "PASS scenario 3 claim and verdict counts unchanged"
else
  echo "FAIL scenario 3 counts changed: claims ${CLAIMS_BEFORE}->${CLAIMS_AFTER}, verdicts ${VERDICTS_BEFORE}->${VERDICTS_AFTER}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if echo "${RUN_OUTPUT}" | grep -q "no safe unclaimed issue"; then
  echo "PASS scenario 3 output indicates no safe unclaimed issue"
else
  echo "FAIL scenario 3 output missing 'no safe unclaimed issue'"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# SCENARIO 4: Attempt cap quarantine
echo ""
echo "[PULL-PLUG] === SCENARIO 4: Attempt cap quarantine ==="
echo "[PULL-PLUG] $(date +%T) Resetting fixture file and ledger for scenario 4..."
(cd "${CLONE_DIR}" && git checkout fixtures/legacy/pricing.js)
rm -f "${LEDGER_PATH}"

MARKERS_S4_BEFORE=$(MARKER_COUNT_FN)

echo "[PULL-PLUG] $(date +%T) Seeding ledger with 2 claims for the same issue..."
(
  cd "${CLONE_DIR}" && node --input-type=module -e "
    import { appendLedger } from './src/ledger.js';
    const lpath = '${LEDGER_PATH}';
    const issueKey = 'pull-the-plug:pricing:S3358:8';
    const rule = 'javascript:S3358';
    const file = 'fixtures/legacy/pricing.js';
    const line = 8;
    await appendLedger(lpath, { type: 'claim', agent: 'Omega Clerk', runId: 'run-s4-1', issueKey, rule, file, line, attempts: 1 });
    await appendLedger(lpath, { type: 'claim', agent: 'Omega Clerk', runId: 'run-s4-2', issueKey, rule, file, line, attempts: 2 });
    console.log('Seeded 2 claims.');
  "
)

echo "[PULL-PLUG] $(date +%T) Running runner with fast fake Tirion at attempt cap..."
(cd "${CLONE_DIR}" && node src/run-once.js --cwd "${CLONE_DIR}" --ledger "${LEDGER_PATH}" --issue-file "${ISSUES_FILE}" --tirion-bin "${FAST_TIRION}")

MARKERS_S4_AFTER=$(MARKER_COUNT_FN)
COUNTS_S4=$(helper_counts "${LEDGER_PATH}")
VERDICTS_S4=$(echo "${COUNTS_S4}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdicts)")
VERDICT_TYPES_S4=$(echo "${COUNTS_S4}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).verdictTypes)")

VERIFY_S4_OUT=$(cd "${CLONE_DIR}" && node src/verify-ledger.js "${LEDGER_PATH}")
VERIFY_S4_OK=$(echo "${VERIFY_S4_OUT}" | node -e "console.log(JSON.parse(require('fs').readFileSync(0, 'utf8')).ok)")

if [[ "${MARKERS_S4_BEFORE}" -eq "${MARKERS_S4_AFTER}" ]]; then
  echo "PASS scenario 4 marker count did not increase (Tirion never called at attempt cap)"
else
  echo "FAIL scenario 4 marker count increased: before=${MARKERS_S4_BEFORE}, after=${MARKERS_S4_AFTER}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${VERDICTS_S4}" -ge 1 && "${VERDICT_TYPES_S4}" == *"QUARANTINE"* ]]; then
  echo "PASS scenario 4 verdict QUARANTINE recorded"
else
  echo "FAIL scenario 4 verdict: expected QUARANTINE, got verdicts=${VERDICTS_S4}, types=${VERDICT_TYPES_S4}"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [[ "${VERIFY_S4_OK}" == "true" ]]; then
  echo "PASS scenario 4 verify-ledger ok true"
else
  echo "FAIL scenario 4 verify-ledger ok false"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# Print Morning Report for Scenario 4 ledger
echo ""
echo "[PULL-PLUG] Morning Report for Scenario 4 ledger:"
(cd "${CLONE_DIR}" && node src/report.js "${LEDGER_PATH}")

# Summary Block
echo ""
echo "========================================"
echo " PULL THE PLUG TEST SUMMARY"
echo "========================================"
echo "Fake fix binary standing in for Tirion: used successfully."
if [[ "${FAIL_COUNT}" -eq 0 ]]; then
  echo "Scenario 1 (kill mid fix): PASS"
  echo "Scenario 2 (restart resumes): PASS"
  echo "Scenario 3 (finished work not redone): PASS"
  echo "Scenario 4 (attempt cap quarantine): PASS"
  echo "RESULT: ALL SCENARIOS PASSED"
  exit 0
else
  echo "RESULT: FAILED (${FAIL_COUNT} assertion failures)"
  exit 1
fi
