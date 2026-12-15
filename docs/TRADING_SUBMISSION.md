# Beeline for Long Tail Trading & Financial Markets

Beeline helps Solana spot traders monitor individual positions when they are away from the dashboard. CoinGecko supplies price and pool data across Solana coins, meme coins, tokenized stocks, and issuer-specific pre-IPO instruments. A Jupiter quote previews the output for the user’s chosen position size after an alert. The demo can end at the quote.

## Run the alert backend

1. Use Node 24. In `beeline-web`, run `pnpm install --frozen-lockfile`. Copy `.env.example` into `.env.local` if it does not already exist. Configure CoinGecko credentials and, for exit quotes, a Jupiter key.
2. Run `pnpm dev` in one terminal and `pnpm monitor` in another. The Next.js server and worker share `.data/beeline.sqlite` by default. The worker checks unique watched mints on a roughly 30-second cycle, rejects old trade timestamps when supplied, and otherwise requires a fresh provider response with reported trading activity, and saves alert events before delivery. Keep the worker running to receive alerts with the app closed.
3. Open `/app`, connect a wallet or add a public address, then select **Set trigger** on a token row. Choose above/below price or percent gain/drop. Percent rules record a fresh CoinGecko USD price when saved. Beeline alerts once until the price recovers past the threshold. The alert always appears in the in-app feed. Saved alerts and delivery settings belong to this browser’s session cookie. Wallet ownership is unnecessary for read-only alerts.
4. For browser push, generate VAPID keys with `pnpm exec web-push generate-vapid-keys`. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a valid `VAPID_SUBJECT` in both processes. Use localhost or HTTPS. In the app, open **Alert delivery** and enable browser push. Browser and OS support vary.
5. For email fallback, set a Resend key, its verified sender in `ALERT_FROM_EMAIL`, and your HTTPS origin in `BEELINE_PUBLIC_URL`. The user confirms the email through a link before alerts can be sent there. The worker tries push first when available and uses verified email when push is unavailable or expires.

Deploy the web process and supervised worker to a Node host on the same machine with a persistent, shared disk. Set the same absolute `ALERT_DB_PATH` and provider arguments for both. An ephemeral serverless filesystem cannot host this database and worker. Keep provider keys and the database private. Use `pnpm build` and `pnpm start` for the web process. For a single run, use `pnpm monitor --once`.

## Three-minute demo

- Show BONK or SOL, plus a tokenized stock such as TSLAx, in a watched public wallet.
- Set one upside or downside rule. Show the saved starting price and target with a percentage rule.
- Close the dashboard, demonstrate a delivered alert on a configured test device, then open the asset and request a read-only Jupiter exit quote into USDC. A fixed threshold just beyond the current observed price can demonstrate a true alert without waiting for a price move. Label any simulated price or mocked delivery.
- Show an illiquid token only if its mint is confirmed. The app only displays prices, candles and routes providers return. A pre-IPO token’s on-chain price represents that particular instrument. It does not establish the private company's valuation.

## Scope for judging

CoinGecko powers the watch worker, per-mint prices, chart candles, and pool reserves. Solana RPC and Wallet Standard identify wallet holdings and their mint addresses. Jupiter supplies quote estimates. Connected-wallet users can approve a prepared Jupiter Swap V2 transaction in Beeline. Each live swap requires a fresh wallet signature. Portfolio-level rules, automatic order execution, and payment processing are outside this release.
