// Disclosed fixture: a small sample legacy module that ships with Night
// Clerk on purpose, with tests, so the court has real SonarQube issues to
// hear and judges can rerun the loop on a fresh clone. This is sample
// debt, not production debt, and the proof ledger says so.

export function tierFor(spend) {
  return spend >= 1000 ? "gold" : spend >= 500 ? "silver" : spend >= 100 ? "bronze" : "standard";
}

export function labelFor(tier) {
  return tier === "gold" ? "Gold member" : tier === "silver" ? "Silver member" : "Member";
}
