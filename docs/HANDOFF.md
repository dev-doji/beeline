# Beeline handoff

## Product and release scope

Beeline watches Solana spot holdings for price thresholds. The dashboard can discover Wallet Standard wallets or read a pasted address, load supported holdings from Solana RPC, fetch CoinGecko pool prices and reserves by mint, and request an amount-specific Jupiter quote into Solana USDC. The server stores per-mint price and percentage rules, records an in-app event on crossing, and optionally delivers browser push or verified email. A price alert opens an amount-prefilled USDC sale in Beeline. The user reviews a fresh quote and explicitly signs in their wallet. A confirmed sale can lead to an OnSwitch naira payout. The current app needs no new smart contract or project-owned trading capital.

The monitoring view is for spot assets. It cannot protect collateral held in a lending or perpetuals protocol from liquidation. A thin market can gap through the price threshold, lose its route, or return substantially less USDC than the reference price suggests.

## Wallet support

Use Wallet Standard to discover Solana mainnet accounts exposed by Phantom, Solflare, Backpack, and other compatible wallets. A pasted public address works across wallet brands, including addresses whose wallet is unavailable on that browser. Use the wallet's mobile in-app browser where available. Test Phantom, Solflare and Backpack on desktop and mobile individually. A normal mobile browser can require an additional Mobile Wallet Adapter or wallet-specific handoff. Support for signing varies by wallet, browser and operating system. Signing must always be available from the wallet controlling the source address. [Solana wallet directory](https://solana.com/wallets) · [Solana Mobile wallet compatibility](https://wallets.solanamobile.com/es)

## CoinGecko and Jupiter

CoinGecko supplies indicative pool prices and USD reserves. Spot balances and a price feed do not confer spending authority. Jupiter supplies the position-size quote. The same UI can eventually show historical pool snapshots and deterioration in expected proceeds. Before public production rollout, apply hosting-level rate limits and configure a reliable RPC and appropriate provider quotas. [CoinGecko Solana data](https://www.coingecko.com/en/api/solana) · [Jupiter Swap API](https://developers.jup.ag/docs/swap)

Run the separate monitor process for always-on alerts. It batches unique mints and skips stale markets. The monitor and web app must share a persistent SQLite database. See [deployment and demo](TRADING_SUBMISSION.md).

For automatic swaps, add Jupiter Trigger V2. The user authorizes a deposit for the selected amount into the provider's vault and creates the order. Integrate status reconciliation, expiry, cancellation, and withdrawal before enabling funds. Jupiter evaluates its trigger and execution rules. CoinGecko monitoring can alert independently. A price can cross the threshold and the order can still remain unfilled. Any later custom CoinGecko-driven automatic execution would require a separately authorized execution mechanism for that rule. [Jupiter Trigger lifecycle](https://developers.jup.ag/docs/trigger/lifecycle.md)

## OnSwitch and fees

A swap from a Solana token into Solana USDC is the first release's exit. A bank payout through OnSwitch is a separate opt-in product flow from USDC to fiat. Commits f2cde2a and 7fa68f0 document a historical live quote check and sandbox cash-out start and status checks for a different route. Those checks do not establish current Solana USDC payout support. Before reusing anything, verify the current API contract, origin chain and canonical USDC mint, payout country and currency, minimums, KYC, status and refund handling with OnSwitch. Keep a live OnSwitch key server-side and use a sandbox for payout integration testing. The dashboard does not require that key. [OnSwitch](https://onswitch.xyz)

Beeline charges no service fee in this release. A paid monitoring tier is an option later. Jupiter Trigger V2 currently has no integrator fee support. [Jupiter Trigger FAQ](https://developers.jup.ag/docs/trigger/index.md#does-trigger-v2-support-integrator-fees)

## Deployment

Attach both usebeeline.xyz and app.usebeeline.xyz to the Next.js hosting project rooted at beeline-web. Set server-side credentials there, smoke-test both hosts, and verify Wallet Standard using real wallet extensions. Hosting changes and retirement of any historical external services are separate from this repository update.
