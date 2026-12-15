# Beeline

Beeline monitors Solana spot holdings and helps users review an exit into USDC. The marketing site opens the dashboard at `/app` on the same host. The app subdomain can use this Next.js project when configured. Its root then serves the dashboard.

## Run locally

Requires Node 24 and pnpm.

```sh
cd beeline-web
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000/app](http://localhost:3000/app). Connect a Wallet Standard wallet or paste a public Solana address. Choose a holding, save a USD price alert, and preview a sale into USDC. For a compatible connected wallet, use **Get quote**, **Prepare swap**, and **Approve in wallet** to review and authorize an individual swap in Beeline. A public-address session can still preview and open Jupiter. A signing quote expires quickly, and an uncertain submission must be checked before making another order. Select an asset row to view its CoinGecko candlestick chart. Use **Set trigger** for either or both USD price targets, or a relative move from a USD entry price. Save how much of the current balance to review when a target is hit. **Review sale** on a triggered alert fills the amount and opens the USDC sale panel. Compare the observed CoinGecko price with the amount-specific Jupiter estimate, minimum received and price impact before wallet approval. After signing, Beeline shows Jupiter’s confirmed net output and the explorer link when available. After confirmation, **Cash out to naira** opens OnSwitch Funding. Use **Remove trigger** to stop watching that price, or **Hide** to hide the row without changing your wallet or any saved trigger. Beeline’s server-side monitor checks saved price and percentage triggers while the worker is running. Browser push requires permission and VAPID configuration. Verified email fallback is optional. The app can quote USDC, SOL, or another supported holding as the output asset.

Copy `beeline-web/.env.example` to `beeline-web/.env.local` for local provider configuration. To deploy, add the variables to the hosting project's server environment. Keep API keys out of Git and chat.

| Setting | Purpose |
| --- | --- |
| `SOLANA_RPC_URL` | Mainnet RPC. Defaults to Solana's public RPC, which may rate-limit. |
| `COINGECKO_API_KEY` | Required for market prices, pool reserves, and alerts. |
| `COINGECKO_PLAN` | Set to `demo` or `pro` for the corresponding key. |
| `JUPITER_API_KEY` | Required for in-app quotes. The Jupiter handoff works independently. |

```sh
pnpm test
pnpm build
pnpm typecheck
```

See [wallet and provider research](docs/HANDOFF.md) for mobile behavior, always-on monitoring, stop-loss authorization, and OnSwitch.

## Background price alerts

Run `pnpm monitor` alongside the web app. See [setup, push, email, and the Trading & Financial Markets demo](docs/TRADING_SUBMISSION.md).

## Bitcoin-backed loan monitor

From the wallet dashboard, open **Loans**. Beeline reads Jupiter Lend main-market vault 11 (cbBTC collateral, USDC debt). It shows live collateral and debt, the LTV estimate calculated from Jupiter's liquidation oracle, and the distance to the vault threshold. CoinGecko provides a separately labelled cbBTC market price.

Use **Set LTV alert** beside an open loan. The background worker checks the position and records an in-app warning when LTV reaches the selected level. Existing browser push and verified email settings under **Holdings → Alert delivery** also apply to loan warnings. From **Loans**, open a cbBTC/USDC position, or use **Manage loan** to add collateral, borrow, repay or withdraw. **Earn with USDC** supports supplying or withdrawing USDC. Jupiter prepares the unsigned transaction and a compatible connected Solana wallet approves and sends it. Beeline checks Solana confirmation. The position remains linked to Jupiter for independent review.

## Nigeria funding and cash-out

Connect a Solana wallet or watch your public address, then open **Funding**. OnSwitch quotes NGN bank transfers into native USDC on Solana, and Solana USDC cash-outs into NGN. Direct SOL is outside the supported OnSwitch routes. The funding quote can show a separate indicative Jupiter estimate for USDC → SOL.

Set the server-only `SWITCH_API_KEY`. To enable manual payment instructions, set `SWITCH_ENABLE_SESSIONS=true` with the intended OnSwitch key and environment. The user reviews the quote, checks their wallet or bank details, and explicitly creates one provider session. A second click with the same quote checks status rather than recreating the payment. Beeline displays instructions only when Switch confirms the original amount, NGN/Solana USDC pair and a current, correctly typed deposit. The user makes the bank transfer or sends USDC from their own wallet. The UI polls Switch status under the same browser session.

For the first live test, start with a fresh ₦2,000 quote. Wait for OnSwitch to report completion and verify the USDC balance in the destination wallet before attempting a swap. Test USDC Earn independently. A cbBTC-backed loan also requires cbBTC collateral, enough for the vault’s minimum borrowing amount, and applicable network costs.
