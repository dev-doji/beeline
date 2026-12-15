import { isAddress, USDC } from "./market.ts";

export const lendingVaultId = 11;
export const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
export const lendingMarketUrl = "https://jup.ag/lend/borrow/" + lendingVaultId;
export type Loan = { id: number; collateral: string; debt: string; ltvBps: number | null };
export type LendingVault = { liquidationBps: number; maximumBps: number; borrowApyBps: number | null; oracleRate: string; oracleAt: number };
export type LoanRule = { position: number; threshold: number; active: number; checked_at: number | null };
export type LoanAlert = { id: number; position: number; message: string; observed_at: number };

const integer = (value: unknown): value is string => typeof value === "string" && /^\d{1,38}$/.test(value);
export const loanKey = (id: number) => "loan:" + lendingVaultId + ":" + id;
export const positionUrl = (id: number) => lendingMarketUrl + "/nfts/" + id;
export const percent = (bps: number) => (bps / 100).toFixed(2) + "%";

export function calculateLtv(collateral: string, debt: string, liquidationOracleRate: string) {
  if (![collateral, debt, liquidationOracleRate].every(integer)) return null;
  if (BigInt(debt) === 0n) return 0;
  if (BigInt(collateral) === 0n || BigInt(liquidationOracleRate) === 0n) return null;
  // Borrow API amounts use native token decimals. Oracle reports USDC per cbBTC at 1e15.
  const numerator = BigInt(debt) * 10n ** 8n * 10n ** 15n * 10_000n;
  const denominator = BigInt(collateral) * 10n ** 6n * BigInt(liquidationOracleRate);
  const bps = (numerator + denominator / 2n) / denominator;
  return bps <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bps) : null;
}

async function borrowData(path: string, cacheSeconds = 0): Promise<unknown[]> {
  const key = process.env.JUPITER_API_KEY;
  if (!key) throw new Error("Jupiter Lend is not configured.");
  const response = await fetch("https://api.jup.ag/lend/v1/borrow/" + path, {
    headers: { "x-api-key": key }, signal: AbortSignal.timeout(10_000),
    ...(cacheSeconds ? { next: { revalidate: cacheSeconds } } : { cache: "no-store" }),
  });
  if (response.status === 429) throw new Error("Jupiter Lend is busy. Try again shortly.");
  if (!response.ok) throw new Error("Could not load Jupiter Lend data.");
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Unexpected Jupiter Lend response.");
  return data;
}

export async function readVault(): Promise<LendingVault> {
  const candidates = await borrowData("vaults?market=main", 20);
  const vault = candidates.find(item => (item as { id?: number })?.id === lendingVaultId) as {
    supplyToken?: { address?: string; decimals?: number }; borrowToken?: { address?: string; decimals?: number };
    oraclePriceLiquidate?: string; oracleTimestamp?: number; liquidationThreshold?: string; collateralFactor?: string; borrowRate?: string;
  } | undefined;
  if (vault?.supplyToken?.address !== CBBTC || vault.supplyToken.decimals !== 8 ||
      vault.borrowToken?.address !== USDC || vault.borrowToken.decimals !== 6 ||
      !integer(vault.oraclePriceLiquidate) || !integer(vault.liquidationThreshold) || !integer(vault.collateralFactor)) {
    throw new Error("The cbBTC/USDC vault configuration could not be verified.");
  }
  const liquidationBps = Number(vault.liquidationThreshold) * 10;
  const maximumBps = Number(vault.collateralFactor) * 10;
  if (liquidationBps <= 0 || liquidationBps > 10_000 || maximumBps <= 0 || maximumBps > liquidationBps) {
    throw new Error("Unexpected Jupiter Lend thresholds.");
  }
  return { liquidationBps, maximumBps, borrowApyBps: integer(vault.borrowRate) ? Number(vault.borrowRate) : null,
    oracleRate: vault.oraclePriceLiquidate, oracleAt: Number(vault.oracleTimestamp) || 0 };
}

export function oracleFresh(vault: LendingVault) {
  const elapsed = Date.now() - vault.oracleAt;
  return elapsed >= -120_000 && elapsed <= 300_000 && BigInt(vault.oracleRate) > 0n;
}

export async function readLoans(wallet: string, vault: LendingVault): Promise<Loan[]> {
  if (!isAddress(wallet)) throw new Error("Invalid Solana wallet address.");
  const data = await borrowData("positions?" + new URLSearchParams({ users: wallet, market: "main" }));
  const fresh = oracleFresh(vault);
  return data.flatMap(item => {
    const p = item as { id?: number; vaultId?: number; supply?: string; borrow?: string };
    if (p?.vaultId !== lendingVaultId) return [];
    if (typeof p.id !== "number" || !Number.isSafeInteger(p.id) || p.id <= 0 || !integer(p.supply) || !integer(p.borrow)) {
      throw new Error("Could not read an active cbBTC/USDC position.");
    }
    if (BigInt(p.supply) === 0n && BigInt(p.borrow) === 0n) return [];
    return [{ id: p.id, collateral: p.supply, debt: p.borrow, ltvBps: fresh ? calculateLtv(p.supply, p.borrow, vault.oracleRate) : null }];
  });
}
