import assert from "node:assert/strict";
import test from "node:test";
import { alertMessage, priceForPositionTarget, reached, suggestedSellPercent, threshold, triggerState, type Rule } from "./alert-rules.ts";

test("anchors downside and upside percentage rules to the saved price", () => {
  assert.equal(threshold("drop", "15", "150"), "127.5");
  assert.equal(threshold("rise", "20", "150"), "180");
  assert.equal(threshold("drop", "100", "150"), null);
  assert.equal(threshold("rise", "0", "150"), null);
  assert.equal(threshold("below", "500", ""), "500");
});

test("evaluates the correct direction and preserves very small token prices", () => {
  assert.equal(reached({ mode: "drop", target: "127.5" }, "127.5"), true);
  assert.equal(reached({ mode: "drop", target: "127.5" }, "127.50001"), false);
  assert.equal(reached({ mode: "rise", target: "180" }, "180"), true);
  assert.equal(reached({ mode: "rise", target: "180" }, "179.999"), false);
  assert.equal(reached({ mode: "below", target: "0.00000001" }, "0.000000009999999999999"), true);
  assert.equal(reached({ mode: "below", target: "1" }, "0"), null);
});

test("notification names the baseline and actual observed price", () => {
  const rule: Rule = { id: 1, mint: "", symbol: "SOL", mode: "drop", value: "15", baseline: "150", target: "127.5", active: 0 };
  assert.equal(alertMessage(rule, "127.5"), "SOL fell at least 15% from $150.00 to $127.50.");
});

test("optional band edges use the sale percentage for the edge that fired", () => {
  const rule: Rule = { id: 1, mint: "", symbol: "SOL", mode: "band", value: "135", baseline: "", target: "135", upper: "172.5", active: 0, sell_low: 85, sell_high: 25 };
  assert.equal(triggerState(rule, "135"), -1);
  assert.equal(triggerState(rule, "172.5"), 1);
  assert.equal(triggerState({ ...rule, target: "" }, "130"), 0);
  assert.equal(triggerState({ ...rule, upper: "" }, "180"), 0);
  assert.equal(suggestedSellPercent(rule, -1), 85);
  assert.equal(suggestedSellPercent(rule, 1), 25);
});

test("converts naira holding targets to fixed entry-relative USD prices", () => {
  assert.equal(priceForPositionTarget("24000", "30000", "0.00005"), "0.00004");
  assert.equal(priceForPositionTarget("40000", "30000", "150"), "200");
  assert.equal(priceForPositionTarget("40000", "0", "150"), null);
});
