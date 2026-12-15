import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateLtv, readLoans, readVault, CBBTC } from "./lending.ts";
import { SOL, USDC } from "./market.ts";

test("uses token decimals and liquidation oracle units for cbBTC/USDC LTV", () => {
  assert.equal(calculateLtv("20000000", "4000000000", "50000000000000000000"), 4000);
  assert.equal(calculateLtv("20000000", "4000000000", "40000000000000000000"), 5000);
  assert.equal(calculateLtv("0", "4000000000", "40000000000000000000"), null);
  assert.equal(calculateLtv("20000000", "0", "40000000000000000000"), 0);
});

test("validates live market shape, filters other vaults, and suppresses stale LTV estimates", async context => {
  const previous = process.env.JUPITER_API_KEY;
  process.env.JUPITER_API_KEY = "fixture";
  context.after(() => { if (previous === undefined) delete process.env.JUPITER_API_KEY; else process.env.JUPITER_API_KEY = previous; });
  context.mock.method(globalThis, "fetch", async (url: string) => Response.json(url.includes("vaults?") ? [{
    id: 11, supplyToken: { address: CBBTC, decimals: 8 }, borrowToken: { address: USDC, decimals: 6 },
    oraclePriceLiquidate: "50000000000000000000", oracleTimestamp: Date.now(), liquidationThreshold: "900", collateralFactor: "850", borrowRate: "420",
  }] : [{ id: 1, vaultId: 11, supply: "20000000", borrow: "4000000000" }, { id: 2, vaultId: 12, supply: "1", borrow: "1" }]));
  const vault = await readVault();
  assert.equal(vault.liquidationBps, 9000);
  assert.equal(vault.maximumBps, 8500);
  const loans = await readLoans(SOL, vault);
  assert.equal(loans.length, 1);
  assert.equal(loans[0].ltvBps, 4000);
  assert.equal((await readLoans(SOL, { ...vault, oracleAt: Date.now() - 301_000 }))[0].ltvBps, null);
});
