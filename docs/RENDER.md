# Beeline hosting and Devnet demo

The root `render.yaml` provisions the Devnet demo. It reads real Devnet SOL balances for a pasted public address and evaluates alerts with CoinGecko's explicitly labeled mainnet SOL reference price. Mainnet trade, quote, lending, and funding APIs are disabled in this demo. Exit simulation uses CoinGecko reference prices and never changes the Devnet wallet balance. Render Free can sleep and discards the local alert database after a restart or deploy.

For a short live swap test on Render Free, select `render-mainnet-free.yaml` as the Blueprint path. This service runs real wallet-approved Jupiter swaps on Solana Mainnet. Render may sleep and erase saved alerts when it restarts. Live OnSwitch funding is available when its server key is set in Render. Copy your payment reference before making a transfer because the preview can lose its local session on restart.

The separate `render-mainnet.yaml` provisions the Mainnet app on Render Starter with a 1 GB persistent disk. Select this file as the Blueprint path. The Next.js server and alert worker share the disk and both restart if either process exits. Both builds use Node 24 and the `beeline-web` project root.

Enter provider keys in Render's environment settings. Locally, keep them in the ignored `beeline-web/.env.local`. The Devnet service only needs `COINGECKO_API_KEY` and the matching `COINGECKO_PLAN`. Set `SOLANA_DEVNET_RPC_URL` if a private Devnet RPC is needed. Configure `SWITCH_MODE=live` and `SWITCH_ENABLE_SESSIONS=true` on Mainnet when the production OnSwitch account is ready for live payment instructions.

## Record the demo

1. Open the Devnet app and paste the public Solana wallet address holding test SOL. Show the balance and the Devnet label.
2. Open SOL and select **Set trigger**. Enter an upside target slightly below the displayed reference price to make the condition true immediately. You can save a downside target at the same time.
3. Show the alert feed after the next successful worker check. Say that the wallet balance comes from Devnet and the alert uses CoinGecko's SOL market reference. Open **Review simulated exit** from an alert and click **Simulate swap** to see the portion sold, estimated output, and remaining balance. No funds move.

For the public links, verify the initial Render URLs first. Add `app.usebeeline.xyz` to the Mainnet service when it is ready for cutover. For Devnet, Cloudflare routes `demo.usebeeline.xyz/*` to the `beeline-demo` Worker, with a proxied CNAME to `beeline-devnet.onrender.com`. The [Worker source](../scripts/beeline-demo-proxy.mjs) forwards to Render without consuming an additional Render custom-domain slot. Cloudflare serves TLS on the demo hostname. Keep the existing root landing site online during cutover.
