import { referenceProceeds } from "./market.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { atOrBelow, displayAmount, isAddress, rawAmount, SOL } from "./market.ts";

test("parses base units without floating point or precision loss", () => {
  assert.equal(rawAmount("1.000000001", 9), 1000000001n);
  assert.equal(rawAmount("1.0000000001", 9), null);
  assert.equal(rawAmount("1e-3", 9), null);
  assert.equal(displayAmount("1000000001", 9), "1.000000001");
});

test("compares very small prices and ignores invalid values", () => {
  assert.equal(atOrBelow("0.000000000001", "0.000000000001"), true);
  assert.equal(atOrBelow("0.000000000002", "0.000000000001"), false);
  assert.equal(atOrBelow("0", "1"), false);
  assert.equal(atOrBelow("57.768908700842445123456789", "58"), true);
  assert.equal(atOrBelow("58.00000000000000000000001", "58"), false);
  assert.equal(atOrBelow("", "1"), false);
  assert.equal(isAddress(SOL), true);
});

test("a Devnet exit simulation converts only the selected amount at reference prices", () => {
  assert.equal(referenceProceeds(250000000n, 9, "120.00", 6, "1"), 30000000n);
  assert.equal(referenceProceeds(250000000n, 9, "120.00", 6, ""), null);
});
