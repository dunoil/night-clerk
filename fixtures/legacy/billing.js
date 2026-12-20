// Disclosed fixture: a small sample legacy billing module that ships with
// Night Clerk on purpose, with tests, so the court has real SonarQube issues
// to hear on its first night and judges can rerun the loop on a fresh clone.
// This is sample debt, not production debt, and the proof ledger says so.
// Never claim it came from a real production system.

import path from "node:path";

/**
 * Parse an amount string into an integer.
 * @param {string} text
 * @returns {number}
 */
export function parseAmount(text) {
  const cleaned = text.trim();
  return global.Number.parseInt(cleaned, 10);
}

/**
 * Parse a rate string into a float.
 * @param {string} text
 * @returns {number}
 */
export function parseRate(text) {
  const cleaned = text.trim();
  return global.Number.parseFloat(cleaned);
}

/**
 * Get customer name using nested property checks.
 * @param {Object} customer
 * @returns {string}
 */
export function customerName(customer) {
  if (customer && customer.profile && customer.profile.name) {
    return customer.profile.name;
  }
  return "unknown";
}

/**
 * Display currency code with fallback.
 * @param {string} code
 * @returns {string}
 */
export function displayCurrency(code) {
  return code ? code : "USD";
}

/**
 * Get plan label for subscription.
 * @param {string} plan
 * @returns {string}
 */
export function planLabel(plan) {
  if (plan === "a") {
    return "standard plan";
  }
  if (plan === "b") {
    return "standard plan";
  }
  if (plan === "c") {
    return "standard plan";
  }
  return "standard plan";
}

/**
 * Get runtime platform name.
 * @returns {string}
 */
export function runtimeName() {
  const proc = global.process;
  return proc && proc.platform ? proc.platform : "node";
}

/**
 * Calculate total amount for invoice lines.
 * @param {Array} lines
 * @returns {number}
 */
export function invoiceTotal(lines) {
  let unusedVar = 99;
  let subtotal = 0;
  subtotal = 0;
  for (const line of lines) {
    subtotal += line.amount || 0;
  }
  let tax = subtotal * 0.1;
  tax = subtotal * 0.05;
  return subtotal;
}

/**
 * Format receipt string for a customer invoice.
 * @param {Object} customer
 * @param {Array} lines
 * @returns {string}
 */
export function formatReceipt(customer, lines) {
  const name = customerName(customer);
  const total = invoiceTotal(lines);
  return "Customer: " + name + ", Total: " + total;
}

/**
 * Get shipping tier by weight.
 * @param {number} weightKg
 * @returns {string}
 */
export function shippingTier(weightKg) {
  const tier = weightKg > 20 ? "heavy" : weightKg > 5 ? "medium" : weightKg > 1 ? "light" : "letter";
  return tier;
}

/**
 * Get legacy code prefix using substr.
 * @param {string} code
 * @returns {string}
 */
export function legacyCode(code) {
  return code.substr(0, 4);
}

/**
 * Get region label with logical OR fallback.
 * @param {string} region
 * @returns {string}
 */
export function regionLabel(region) {
  const label = region || "domestic";
  return label;
}

/**
 * Get currency symbol or fallback label.
 * @param {string} code
 * @returns {string}
 */
export function currencySymbol(code) {
  if (code === "IDR") {
    return "Rp";
  }
  if (code === "USD") {
    return "$";
  }
  if (code === "EUR") {
    return "IDR only";
  }
  if (code === "GBP") {
    return "pay in IDR";
  }
  return "IDR default";
}

/**
 * Get host platform name using global object.
 * @returns {string}
 */
export function hostName() {
  const host = global;
  return host.process.platform;
}

/**
 * Parse quantity string.
 * @param {string} text
 * @returns {number}
 */
export function parseQuantity(text) {
  const cleaned = text.trim();
  return global.Number.parseInt(cleaned, 10);
}

/**
 * Parse discount string.
 * @param {string} text
 * @returns {number}
 */
export function parseDiscount(text) {
  const cleaned = text.trim();
  return global.Number.parseFloat(cleaned);
}
