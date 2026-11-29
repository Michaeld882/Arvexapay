# Reconciliation and refunds

Open Payments > Reconciliation (`/payments/reconcile`), or "Reconcile & refund" on PayHub, or "Reconcile or refund" on a paid request or payment link.

## What the list shows
Each row has the transaction ID, amount, date, payment method and status.

- Completed: USDC that arrived at your wallet, confirmed on Arc. Method is QR payment (a PayHub sale), Payment link, Invoice, Payment request, Split share, or Wallet transfer (anything else, including your open PayHub QR where the customer picks the amount).
- Pending: a request or link you created that has not been paid yet, and payments with a refund waiting for confirmation. It has no transaction ID yet.
- Failed: a request or link that expired or was cancelled without payment, and refunds that did not go through. A customer's own failed attempt never reaches you onchain, so it can never be listed.
- Refunded: payments with a completed refund (a partly refunded payment stays Completed and says "Partly refunded").

Filters: status and period (today, 7 days, 30 days, all time). Export CSV downloads what is shown.

## Refunds
A refund is a normal USDC transfer from your wallet back to the address that paid. You review the original payment, choose the amount (all that is left by default, or less for a partial refund), then confirm in your wallet like any other payment. Arvexa never moves your money.

- Pending: as soon as your wallet returns the transaction hash.
- Completed: only when that transaction is found on Arc moving exactly the refunded amount from you to the payer.
- Failed: the transaction reverted, or it confirmed without the expected transfer. A failed refund frees its amount for another attempt.
- Declining in your wallet records nothing.

Refund records are kept in this browser, per wallet.

## Limits
- Payments are found by scanning Arc for transfers to your wallet. Use "Include older payments" to go further back.
- Only a payment from a known wallet can be refunded, and only in USDC to that same wallet.
