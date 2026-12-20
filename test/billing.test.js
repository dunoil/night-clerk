import assert from "node:assert/strict";
import test from "node:test";
import {
  parseAmount,
  parseRate,
  customerName,
  displayCurrency,
  planLabel,
  runtimeName,
  invoiceTotal,
  formatReceipt
} from "../fixtures/legacy/billing.js";

test("parseAmount parses text integers", () => {
  assert.equal(parseAmount(" 150 "), 150);
});

test("parseRate parses text floats", () => {
  assert.equal(parseRate(" 99.95 "), 99.95);
});

test("customerName extracts profile name or defaults to unknown", () => {
  assert.equal(customerName({ profile: { name: "Alice" } }), "Alice");
  assert.equal(customerName({}), "unknown");
  assert.equal(customerName(null), "unknown");
});

test("displayCurrency returns currency or default USD", () => {
  assert.equal(displayCurrency("EUR"), "EUR");
  assert.equal(displayCurrency(""), "USD");
});

test("planLabel returns standard plan", () => {
  assert.equal(planLabel("a"), "standard plan");
  assert.equal(planLabel("b"), "standard plan");
  assert.equal(planLabel("c"), "standard plan");
  assert.equal(planLabel("other"), "standard plan");
});

test("runtimeName returns platform or node", () => {
  const name = runtimeName();
  assert.equal(typeof name, "string");
  assert.ok(name.length > 0);
});

test("invoiceTotal sums amounts", () => {
  assert.equal(invoiceTotal([{ amount: 10 }, { amount: 20 }]), 30);
  assert.equal(invoiceTotal([]), 0);
});

test("formatReceipt combines customer and invoice total", () => {
  const receipt = formatReceipt({ profile: { name: "Bob" } }, [{ amount: 50 }]);
  assert.equal(receipt, "Customer: Bob, Total: 50");
});
