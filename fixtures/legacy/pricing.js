// Disclosed fixture: a small sample legacy module that ships with Night
// Clerk on purpose, with tests, so the court has real SonarQube issues to
// hear and judges can rerun the loop on a fresh clone. This is sample
// debt, not production debt, and the proof ledger says so.

export function tierFor(spend) {
  if (spend >= 1000) {
    return "gold";
  }
  if (spend >= 500) {
    return "silver";
  }
  if (spend >= 100) {
    return "bronze";
  }
  return "standard";
}

export function labelFor(tier) {
  return tier === "gold" ? "Gold member" : tier === "silver" ? "Silver member" : "Member";
}
