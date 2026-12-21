# Night Clerk morning report

Ledger: 57 records, chain valid, head 337840cf0e48.
Claims: 8. Merged: 16. Merge candidates awaiting gate confirmation: 1. Quarantined: 1. Total verdict records: 28, superseded: 10.
Scans: 15, latest gateBefore: OK, total resumed claims: 0.

## Rejected and quarantined, waiting for a human
- QUARANTINE AaKRCP8PKEsU7_AKSrin (javascript:S3516) in fixtures/legacy/billing.js: rule javascript:S3516 is outside the safe overnight allowlist and security or unknown categories wait for human review. Tests not run, gate UNKNOWN to UNKNOWN, attempts: no claim recorded.

## Merged
- MERGE AaKBmkyD4rSHQmZETT6L (jssecurity:S8707) in src/ledger.js: Human review approved 17 Dec 2026 11:07 WITA; Tirion session sess_1bb9e8fe7c1b4e64 added resolveLedgerPath restricting ledger paths to the working directory tree; Report reader made tolerant of both verdict shapes by Tirion session sess_f3b1804109435566. Tests passed, gate OK to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKBmkw44rSHQmZETT6J (javascript:S4036) in src/tirion.js: Human review approved 17 Dec 2026 11:07 WITA. Tirion session sess_e16954de4eeab250 requires absolute tirionBin path, bare PATH names rejected. Tests 17 pass.. Tests passed, gate OK to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKBmkw44rSHQmZETT6K (javascript:S5443) in src/tirion.js: Human review approved 17 Dec 2026 11:07 WITA. Tirion session sess_6795a7d9e38089ec replaced fixed predictable TIRION_HOME with unique mkdtemp home mode 0700 and cleanup. Tests 16 pass.. Tests passed, gate OK to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKB-cTdc6nkvhA_NcfG (javascript:S6544) in src/tirion.js: New bug from S5443 fix, gate ERROR on new reliability; Tirion session sess_0f45ba8b6d2f8559 refactored async executor and unhandled cleanup promises. Tests passed, gate ERROR to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKB-cTdc6nkvhA_NcfH (javascript:S9383) in src/tirion.js: New bug from S5443 fix, gate ERROR on new reliability; Tirion session sess_0f45ba8b6d2f8559 refactored async executor and unhandled cleanup promises. Tests passed, gate ERROR to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKB-cTdc6nkvhA_NcfI (javascript:S9383) in src/tirion.js: New bug from S5443 fix, gate ERROR on new reliability; Tirion session sess_0f45ba8b6d2f8559 refactored async executor and unhandled cleanup promises. Tests passed, gate ERROR to PENDING_ANALYSIS. gate confirmation was still pending when this verdict was recorded (gateAfter: PENDING_ANALYSIS)
- MERGE AaKGq5UhB1WLDipUYjz8 (javascript:S7773) in src/ledger.js: tests pass, diff is scoped, gate passes. Tests passed, gate OK to OK.
- MERGE AaKGq5UhB1WLDipUYjz9 (javascript:S7773) in src/ledger.js: tests pass, diff is scoped, gate passes. Tests passed, gate OK to OK.
- MERGE AaKL3lfaPz3OZibH6ALk (shell:S6505) in scripts/pull-the-plug.sh: Human review approved the remediation on 19 Dec 2026 after court quarantine. Tirion session sess_76aead8b6deece82 wrote the fix, commit 73e5f9c. Tests 36 pass. SonarQube automatic analysis after push: zero open issues, gate OK on main.. Tests passed, gate ERROR to OK.
- MERGE AaKL3lfaPz3OZibH6ALl (shell:S6505) in scripts/pull-the-plug.sh: Human review approved the remediation on 19 Dec 2026 after court quarantine. Tirion session sess_76aead8b6deece82 wrote the fix, commit 73e5f9c. Tests 36 pass. SonarQube automatic analysis after push: zero open issues, gate OK on main.. Tests passed, gate ERROR to OK.
- MERGE AaKL1g-Qvqd8CN3E7Q_o (javascript:S8786) in src/court.js: Human review approved the remediation on 19 Dec 2026 after court quarantine. Tirion session sess_76aead8b6deece82 wrote the fix, commit 73e5f9c. Tests 36 pass. SonarQube automatic analysis after push: zero open issues, gate OK on main.. Tests passed, gate ERROR to OK.
- MERGE AaKL1g-Qvqd8CN3E7Q_p (javascript:S8786) in src/court.js: Human review approved the remediation on 19 Dec 2026 after court quarantine. Tirion session sess_76aead8b6deece82 wrote the fix, commit 73e5f9c. Tests 36 pass. SonarQube automatic analysis after push: zero open issues, gate OK on main.. Tests passed, gate ERROR to OK.
- MERGE AaKRDgIIdFLeNZfjwlmj (javascript:S7773) in fixtures/legacy/billing.js: tests pass and diff is scoped, but gateBefore is UNKNOWN and gateAfter is OK, so a later gate check must confirm before merge. Tests passed, gate UNKNOWN to OK.
- MERGE AaKRDgIIdFLeNZfjwlmk (javascript:S7773) in fixtures/legacy/billing.js: tests pass and diff is scoped, but gateBefore is UNKNOWN and gateAfter is OK, so a later gate check must confirm before merge. Tests passed, gate UNKNOWN to OK.
- MERGE AaKRCP8PKEsU7_AKSril (javascript:S7773) in fixtures/legacy/billing.js: tests pass, diff is scoped, gate passes; correction: Tirion self committed the fix as 0290ecf during the session, so the original no change verdict was wrong. Tests passed, gate OK to OK.
- MERGE AaKRCP8PKEsU7_AKSrim (javascript:S7773) in fixtures/legacy/billing.js: tests pass, diff is scoped, gate passes. Tests passed, gate OK to OK.

## Merge candidates awaiting gate confirmation
- MERGE_CANDIDATE fixture:pricing:S3358:8 (javascript:S3358) in fixtures/legacy/pricing.js: tests pass and diff is scoped, but the gate status is unknown, so a human or a later gate check must confirm before merge. Tests passed, gate UNKNOWN to UNKNOWN.

## Superseded verdict history
- SUPERSEDED QUARANTINE fixture:pricing:S3358:8 (javascript:S3358) in fixtures/legacy/pricing.js: Tirion produced no change.
- SUPERSEDED QUARANTINE AaKBmkw44rSHQmZETT6K (javascript:S5443) in src/tirion.js: rule javascript:S5443 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKBmkw44rSHQmZETT6J (javascript:S4036) in src/tirion.js: rule javascript:S4036 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKBmkyD4rSHQmZETT6L (jssecurity:S8707) in src/ledger.js: rule jssecurity:S8707 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED MERGE AaKGq5UhB1WLDipUYjz8 (javascript:S7773) in src/ledger.js: tests pass, diff is scoped, gate passes; verdict record reconstructed after ledger loss, see preceding note.
- SUPERSEDED QUARANTINE AaKGq5UhB1WLDipUYjz8 (javascript:S7773) in src/ledger.js: correction: the earlier MERGE fix was reverted from the working tree before it was committed, Sonar still shows the issue open, so the MERGE verdict is superseded and the issue returns to the queue.
- SUPERSEDED QUARANTINE AaKL1g-Qvqd8CN3E7Q_o (javascript:S8786) in src/court.js: rule javascript:S8786 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKL1g-Qvqd8CN3E7Q_p (javascript:S8786) in src/court.js: rule javascript:S8786 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKL3lfaPz3OZibH6ALk (shell:S6505) in scripts/pull-the-plug.sh: rule shell:S6505 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKL3lfaPz3OZibH6ALl (shell:S6505) in scripts/pull-the-plug.sh: rule shell:S6505 is outside the safe overnight allowlist and security or unknown categories wait for human review.
- SUPERSEDED QUARANTINE AaKRCP8PKEsU7_AKSril (javascript:S7773) in fixtures/legacy/billing.js: Tirion produced no change.

Quarantined fixes never reach main. They wait here, with reasons, for a human.