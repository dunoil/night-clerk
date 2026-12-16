import assert from "node:assert/strict";
import test from "node:test";
import { labelFor, tierFor } from "../fixtures/legacy/pricing.js";

test("tierFor keeps its thresholds", () => {
  assert.equal(tierFor(1500), "gold");
  assert.equal(tierFor(500), "silver");
  assert.equal(tierFor(100), "bronze");
  assert.equal(tierFor(99), "standard");
});

test("labelFor names the member tiers", () => {
  assert.equal(labelFor("gold"), "Gold member");
  assert.equal(labelFor("silver"), "Silver member");
  assert.equal(labelFor("standard"), "Member");
});
