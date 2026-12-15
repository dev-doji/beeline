# Beeline

Beeline helps Solana holders monitor the assets they own and act when prices move. Connect a Solana wallet or paste a public address to view your holdings. Set a price floor or a percentage-drop alert for a memecoin, another Solana token, or a supported tokenized stock. You can also set an upper target if you want to take some profit.

## How it works

1. **See what you hold.** Beeline reads token balances from Solana Mainnet and uses CoinGecko to show price history for supported assets.
2. **Set your exit targets.** Enter a downside target, an upside target, or both on the same holding. Each target can be a USD price or a percentage move from a starting price. For example, from $150, a 15% drop sets a $127.50 target and a 20% rise sets a $180 target. The CoinGecko worker checks saved targets even when the dashboard is closed. Alerts appear in the dashboard and can also reach you through browser push when configured.
3. **Review a sale into USDC.** For each target, choose notification only or save a percentage to review and a destination such as USDC, USDT, SOL, or JUP. When an alert hits, Beeline fills in the plan using the current holding size. Get a fresh Jupiter quote on Mainnet, or simulate the sale on Devnet to see estimated output and the balance you would keep. Beeline shows the CoinGecko price that triggered the alert beside the estimated proceeds, minimum received, and price impact when available. The swap needs your wallet approval. Liquidity and price changes affect what you can receive.

Beeline saves price targets on its server under the wallet address and the browser’s Beeline profile. Targets reload when you return in the same browser with that wallet. A different browser or domain has a separate profile. Phantom holds the tokens and approves transactions. Beeline manages the price targets.

On Mainnet, open **Funding** from a connected wallet to buy Solana USDC with OnSwitch. After you transfer through your bank, select **I’ve sent the money** to return to Holdings. Beeline checks OnSwitch for confirmation and refreshes the connected wallet’s balance.

Asset support depends on CoinGecko coverage for the specific Solana mint. A USDC sale also needs a Jupiter route for the amount you want to sell.

## Run locally

Use Node 24 and pnpm.

```sh
cd beeline-web
pnpm install --frozen-lockfile
cp .env.example .env.local
```

In `.env.local`, set `COINGECKO_API_KEY` and its matching `COINGECKO_PLAN` (`demo` or `pro`). Set `JUPITER_API_KEY` to try sale quotes, and optionally set `SOLANA_RPC_URL` to your mainnet RPC.

Run `pnpm dev` and `pnpm monitor` in separate terminals from `beeline-web`. Open [the local dashboard](http://localhost:3000/app), load a holding, and select **Set trigger**. To see an alert on the next successful price check, set a test threshold the current price already meets. Select **Review sale** and request a quote. You can complete the demo at the quote screen.

See the [demo and alert setup](docs/TRADING_SUBMISSION.md) for browser push and deployment.
