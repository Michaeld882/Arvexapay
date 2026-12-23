# Arvexa

A USDC wallet and payments app for Arc Mainnet. Connect a browser wallet to see your balance, send and receive USDC, pay and get paid with requests, links and QR codes, and review your onchain activity. Everything shown comes from the real chain; nothing is simulated.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Saved addresses with names (add, edit, delete, copy, pick when sending), kept on your device
- Optional note and category on each payment, saved on your device with the transaction hash (never sent onchain)
- Live four-step status for every transaction: Preparing, Confirming, Submitted, Confirmed
- ScanFlow: scan a wallet or payment QR code with your camera, a photo, or by pasting it, then review the payment before you confirm
- Reconciliation: every payment you received (QR sales, payment links, invoices, transfers) with transaction ID, amount, date, method and status, plus a simple refund flow and CSV export
- Arc Street Racing (`/racing`): a 3D arcade racing game for phones and desktop, with a garage and upgrades. It uses no wallet and makes no transactions
- API Payments (x402): pay a web API that asks for USDC per request, signing with your wallet (separate from wallet-to-wallet payments)
- Payment insights, a wallet activity timeline and a shareable payment profile on Receive, all from real onchain data
- Payments hub: payment requests, shareable payment links, invoices, split bills, PayHub (full-screen QR), receipts, customer history, recurring reminders and contacts. A request, link, invoice or split share turns Paid only when the real USDC payment is found on Arc Mainnet
- Public pay page: opening a payment link shows the details and lets the payer connect and pay
- Dashboard order: balance, quick actions, payment overview, pending requests and upcoming payments, recent activity, insights
- One animated intro screen for every disconnected visitor: what Arc is and how the main payment features work, with the Connect Wallet button on it. Connecting opens the wallet modal and goes straight into the app
- Dashboard with wallet balance, quick actions and recent transactions
- Send, Receive (address and QR code) and Activity. Past records from the retired Arvexa vault stay visible in Activity as read-only history; old Top Up and Cash Out links open Receive and Send
- Circle Integration area: USDC on Arc status, native CCTP bridging into Arc from other chains, a Gateway unified USDC balance (kept separate from your wallet balance), and payment rails with payment tracking
- CCTP bridging checks Circle's fee against your amount before your wallet is asked to sign anything. An amount too small to cover the fee is stopped with a clear message, and nothing is approved or burned
- Transaction Guardian: every transaction is checked and simulated before your wallet opens, an identical transaction cannot be sent twice (even after a reload), and cross-chain transfers only show Completed after the destination result is read back. See [docs/guardian.md](docs/guardian.md)
- Swap screen that stays disabled ("Swap liquidity is not configured") until a verified provider is registered
- Light and dark themes that persist after refresh
- Clear wrong-network warning with a switch action; transactions are blocked off Arc Mainnet (Chain ID 5042)
- Every transaction is checked before sending, confirmed on a review screen, and only marked successful after the receipt and expected onchain events are verified

## Tech stack

React 18, Vite, TypeScript, Tailwind CSS, wagmi, viem, ConnectKit. Contract: Solidity with OpenZeppelin and Foundry.

## Development

Prerequisites: [Bun](https://bun.sh) and [Foundry](https://book.getfoundry.sh).

```bash
bun install
bun run dev        # start the app
bun run build      # production build
bun run check      # lint and typecheck
bun run test       # app tests (uses the real Arc Mainnet RPC and Circle services, read only)
bun run test:rpc   # RPC smoke test
bun run test:x402  # a real x402 payment on Arc Testnet (needs throwaway test keys funded from the Circle faucet)
bun run verify:abi         # frontend ABI vs compiled contract
bun run verify:deployment  # read-only check of the deployed contract on Arc Mainnet
bun run verify:circle      # read-only check of USDC on Arc, CCTP and Gateway against Arc Mainnet and Circle
bun run contracts:build
bun run contracts:test
```

The app is a static build with path routes. Host it with a fallback that serves `index.html` for unknown paths.

### Environment variables

Copy `.env.example` to `.env`. All values are public and shipped to the browser.

- `VITE_ARVEXA_CONTRACT_ADDRESS`: optional. The address of the retired Arvexa vault contract. It is used only to show past vault records in Activity and to stop USDC being sent straight to that contract. Leave it empty if you never deployed one.
- `VITE_ARVEXA_DEPLOY_BLOCK`: optional block the contract was deployed at.
- `VITE_ARC_RPC_URL`: optional https RPC override for Arc Mainnet.
- `VITE_CIRCLE_CCTP_ENABLED`, `VITE_CIRCLE_GATEWAY_ENABLED`: optional, turn CCTP bridging or Gateway on or off (default on).
- `VITE_CIRCLE_CCTP_SPEED`: optional, `FAST` (default) or `SLOW`.
- `VITE_CIRCLE_CCTP_FORWARDER`: optional, let Circle submit the mint on Arc so no Arc gas is needed (default on).
- `VITE_CIRCLE_CCTP_SOURCE_CHAINS`: optional comma list of allowed source chains.
- `VITE_CIRCLE_LARGE_TRANSFER_USDC`: optional large-transfer warning threshold (default 100).
- `VITE_CPN_API_URL`: optional https URL of your own server for Circle Payments Network. Needs approved access from Circle.

Restart the dev server after changing `.env`.

## Contract and deployment

The contract is `contracts/Arvexa.sol`. See [docs/deployment.md](docs/deployment.md) for deployment steps and [docs/security-review.md](docs/security-review.md) for the review, test and RPC results.

Arc Mainnet moves real funds and transactions are irreversible. Test on Arc Testnet and get an independent audit before using real funds.
