# ArvexaPay technical audit (after vault removal)

Scope: the whole web app, its contract integrations, the Arc Mainnet RPC path, wallet handling, the Transaction Guardian, and the retired vault contract. Everything below was run against the real Arc Mainnet RPC. No mainnet transaction was sent.

## Verified live (read only)
| Area | Result |
| --- | --- |
| Chain | `eth_chainId` is `0x13b2` (5042) from the raw endpoint, the app client and the wagmi config. The config lists only Arc Mainnet. |
| Liveness | Blocks advance between two reads. Gas price 25 gwei; a USDC transfer estimates about 49,000 gas. |
| Units | The 6-decimal USDC balance equals the 18-decimal native balance rescaled, at the same block. |
| Reads | 5,000-block log windows are accepted (10,000 is rejected; the activity scan halves its window on that error). 30 same-tick reads merge into at most 3 HTTP requests. |
| Revert handling | A transfer that would revert is refused in simulation with a readable reason. |
| Submission | A signed transaction from an empty key is refused by the network and classified as a funds problem. Garbage bytes are refused. Nothing was spent. |
| Confirmation | A real receipt (a confirmed USDC mint) is fetched; a transaction that never lands ends as a bounded timeout, never as success or failure. |
| Retired vault contract | Its code matches `contracts/Arvexa.sol`; USDC is the official token; owner set; not paused; solvent. Past-record queries against it work. |
| Swap | `verify:swap`: all contracts, pools and live quotes pass. `verify:circle`: 13 of 13 checks pass. |
| Contract tests | `forge test`: 62 passed, 1 skipped. |

## Bugs and gaps found, and fixed
1. **A different wallet account could sign an open review.** If you switched accounts in your wallet while a review screen was open, the review (built for the old account) stayed open and the new account would have signed it. Now the review closes with a notice, and the signing step refuses if the account differs from the one the review was built for.
2. **No error boundary.** A crash in any screen blanked the whole app. Each screen now sits in an error boundary with a recovery card (Try again, Go to Dashboard) and technical details; the menu keeps working.
3. **Logs and trace events could be posted to an embedding page in production.** The Studio preview helpers forward console output and trace events (addresses, transactions) to a parent frame. They now do nothing outside the development server, and the deployed site sends `frame-ancestors 'none'` and `X-Frame-Options: DENY`, plus `nosniff`, a referrer policy and a permissions policy that allows only your own camera (for ScanFlow).
4. **Lint warning** in Send (auto-open of a scanned payment) removed. Lint, typecheck and build report 0 warnings and 0 errors.
5. **Vault leftovers.** The vault screens, balance, banner, Settings section, plans, hooks and Guardian checks are gone. A call to the retired contract or any unguarded approval is now blocked by the Guardian.

## Kept on purpose (read only)
The optional `VITE_ARVEXA_CONTRACT_ADDRESS` is used only to show past vault records in Activity and to refuse a direct send to that contract. The old ABI stays for the verification scripts and for settling an old pending vault transaction after a reload.

## Tests added in this pass
- `tests/rpc-audit.test.ts` (12): the live RPC checks above.
- `tests/ui-audit.test.tsx` (22): every registered screen, with a connected wallet, has named controls, labelled inputs, internal links that resolve, `noopener` on new-tab links, no duplicate ids, no vault text and no React errors.
- `tests/error-boundary.test.tsx` (2).
- An account-switch test in `tests/guardian-ui.test.tsx`.
- The retired-screen tests in `tests/ui.test.tsx`: old `/withdraw` and `/deposit` links, no Top Up or Cash Out anywhere.

## Known limitations (honest list)
- **No mainnet transaction was signed or sent** in this audit, and none can be from the sandbox. The sign, submit, confirm and verify path is covered by mock-wallet tests, simulation against the real chain, the real-receipt checks above, and a real payment on Arc Testnet earlier (x402). A first small real send from your own wallet remains the final check.
- **Visual and responsive layout were not viewed on a screen or phone.** The audit is structural (names, labels, links, no fixed wide widths). Please look at it on a phone and a desktop.
- **Dependency advisories:** `bun audit` lists 51 (2 critical). The critical ones are the Vite dev server and `websocket-driver`, which only affect development, not the deployed static site. The others come through the Circle SDKs and Node polyfills (for example `elliptic`). They are not fixable without upgrading those packages; review them before relying on the app with significant funds.
- **Public RPC:** the deployed site uses the public Arc RPC, which rate limits. The app paces and batches reads and reports a clear error, but heavy use may still hit limits. Set `VITE_ARC_RPC_URL` to your own provider for production.
- Tests that read the live chain can fail intermittently when the public RPC rate limits them; they pass on rerun.
- This is an automated review, not a replacement for an independent professional audit.
