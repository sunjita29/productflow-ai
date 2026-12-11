/**
 * Unit tests for lib/gtin.ts (GS1 check-digit validation).
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidGtin, withCheckDigit } from "../lib/gtin";

test("1. valid GTIN-8 is accepted", () => {
  assert.equal(isValidGtin("96385074"), true);
});

test("2. valid GTIN-12 (UPC-A) is accepted", () => {
  assert.equal(isValidGtin("036000291452"), true);
});

test("3. valid GTIN-13 (EAN-13) is accepted", () => {
  assert.equal(isValidGtin("4006381333931"), true);
});

test("4. valid GTIN-14 is accepted", () => {
  assert.equal(isValidGtin("00036000291452"), true);
});

test("5. wrong check digit is rejected", () => {
  assert.equal(isValidGtin("4006381333932"), false);
});

test("6. lengths other than 8, 12, 13 or 14 digits are rejected", () => {
  for (const v of ["12345", "123456789", "1234567890", "12345678901", "123456789012345"]) {
    assert.equal(isValidGtin(v), false, v);
  }
});

test("7. non-digit characters are rejected", () => {
  assert.equal(isValidGtin("40063813339A1"), false);
});

test("8. surrounding spaces are rejected (the import trims values before this check)", () => {
  assert.equal(isValidGtin(" 4006381333931"), false);
  assert.equal(isValidGtin("4006381333931 "), false);
});

test("9. null, undefined and empty values are rejected", () => {
  assert.equal(isValidGtin(null), false);
  assert.equal(isValidGtin(undefined), false);
  assert.equal(isValidGtin(""), false);
});

test("10. withCheckDigit appends the correct GS1 check digit", () => {
  assert.equal(withCheckDigit("400638133393"), "4006381333931");
  assert.equal(withCheckDigit("9638507"), "96385074");
  assert.equal(withCheckDigit("03600029145"), "036000291452");
});

test("11. withCheckDigit output is always accepted by isValidGtin (7, 11, 12, 13-digit bodies)", () => {
  for (const body of ["1234567", "12345678901", "400638133393", "0003600029145"]) {
    assert.equal(isValidGtin(withCheckDigit(body)), true, body);
  }
});

test("12. a 12-digit value whose last digit is not the check digit is rejected", () => {
  assert.equal(isValidGtin("400638133393"), false);
});
