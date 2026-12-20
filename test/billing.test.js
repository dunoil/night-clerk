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
  formatReceipt,
  shippingTier,
  legacyCode,
  regionLabel,
  currencySymbol,
  hostName,
  parseQuantity,
  parseDiscount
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

test("shippingTier returns correct tier by weight", () => {
  assert.equal(shippingTier(25), "heavy");
  assert.equal(shippingTier(10), "medium");
  assert.equal(shippingTier(3), "light");
  assert.equal(shippingTier(0.5), "letter");
});

test("legacyCode returns code substring", () => {
  assert.equal(legacyCode("ABCDEFGHIJ"), "ABCD");
  assert.equal(legacyCode("ABC"), "ABC");
});

test("regionLabel returns region or domestic fallback", () => {
  assert.equal(regionLabel("us-east"), "us-east");
  assert.equal(regionLabel(null), "domestic");
  assert.equal(regionLabel(undefined), "domestic");
});

test("currencySymbol returns correct symbol or fallback label", () => {
  assert.equal(currencySymbol("IDR"), "Rp");
  assert.equal(currencySymbol("USD"), "$");
  assert.equal(currencySymbol("EUR"), "IDR only");
  assert.equal(currencySymbol("GBP"), "pay in IDR");
  assert.equal(currencySymbol("JPY"), "IDR default");
});

test("hostName returns process platform via global", () => {
  const platform = hostName();
  assert.equal(typeof platform, "string");
  assert.ok(platform.length > 0);
});

test("parseQuantity and parseDiscount parse strings", () => {
  assert.equal(parseQuantity("  42  "), 42);
  assert.equal(parseDiscount("  12.5  "), 12.5);
});
