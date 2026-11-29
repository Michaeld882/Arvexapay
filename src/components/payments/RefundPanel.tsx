import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import { Banner, Button, CopyButton, ExplorerLink } from '@/components/ui'
import { Field, inputClass } from '@/components/payments/kit'
import { sanitizeAmount } from '@/components/Inputs'
import { formatTimestamp, formatUsdcDisplay, shortAddress, shortHash } from '@/lib/format'
import { METHOD_LABEL, type ReconRow } from '@/lib/payments/reconcile'
import { checkRefundAmount } from '@/lib/payments/refunds'
import { checkRecipient } from '@/lib/validate'
import { formatUsdc } from '@/onchain-money'

const STATE_TEXT = { pending: 'Pending', completed: 'Completed', failed: 'Failed' } as const
const STATE_COLOR = { pending: 'var(--warn)', completed: 'var(--success)', failed: 'var(--danger)' } as const

/** The refunds already made on a payment, each with its real status and transaction. */
export function RefundList({ row }: { row: ReconRow }) {
  if (row.refunds.length === 0) return null
  return (
    <div className="space-y-2" aria-label="Refunds on this payment">
      <p className="text-xs font-semibold text-ink-2">Refunds</p>
      <ul className="space-y-2">
        {row.refunds.map((refund) => (
          <li key={refund.id} className="rounded-2xl border border-line bg-surface-muted/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold tabular-nums">{formatUsdcDisplay(BigInt(refund.amount))} USDC</span>
              <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: STATE_COLOR[refund.state], background: `color-mix(in srgb, ${STATE_COLOR[refund.state]} 14%, transparent)` }}>
                Refund {STATE_TEXT[refund.state].toLowerCase()}
              </span>
            </div>
            <p className="mt-1 text-muted">
              To <span className="mono">{shortAddress(refund.payer)}</span> · {formatTimestamp(refund.createdAt)}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-3">
              <span className="mono" title={refund.hash}>{shortHash(refund.hash)}</span>
              <ExplorerLink hash={refund.hash} label="Explorer" />
            </p>
            {refund.state === 'pending' && <p className="mt-1 text-muted">Waiting for Arc to confirm this refund.</p>}
            {refund.state === 'failed' && refund.error && <p className="mt-1 text-danger">{refund.error}</p>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The refund form for one completed payment. It shows the original payment, defaults to refunding all of what is
 * left, and hands the amount to the normal review and wallet confirmation. Nothing is sent from here.
 */
export function RefundPanel({ row, busy, onReview }: { row: ReconRow; busy: boolean; onReview: (row: ReconRow, amount: bigint) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(formatUsdc(row.refundable))
  const payer = row.payer ? checkRecipient(row.payer) : undefined
  const check = checkRefundAmount(text, row.refundable)
  const error = text !== '' && !check.ok ? check.message : null

  if (row.refundable <= 0n) {
    return row.refundedDone >= row.amount ? null : row.refundPending > 0n ? <p className="text-xs text-muted">A refund for the full amount is already waiting for confirmation.</p> : null
  }
  if (!payer?.ok) return <p className="text-xs text-muted">This payment came from an address Arvexa cannot refund automatically.</p>

  if (!open) {
    return (
      <Button variant="secondary" className="min-h-10" onClick={() => { setText(formatUsdc(row.refundable)); setOpen(true) }}>
        <Undo2 className="size-4" aria-hidden />
        Refund
      </Button>
    )
  }

  return (
    <div className="space-y-3 rounded-2xl border border-accent p-3.5" role="group" aria-label="Refund this payment">
      <p className="text-sm font-semibold">Refund this payment</p>
      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface-muted px-3 text-xs">
        <Line label="Original payment">{formatUsdcDisplay(row.amount)} USDC</Line>
        <Line label="Transaction">
          <span className="mono" title={row.hash}>{shortHash(row.hash ?? '')}</span> <CopyButton value={row.hash ?? ''} label="Copy transaction ID" />
        </Line>
        <Line label="Date">{row.timestamp ? formatTimestamp(row.timestamp) : 'Not available'}</Line>
        <Line label="Method">{METHOD_LABEL[row.method]}</Line>
        <Line label="Refund to">
          <span className="mono">{payer.address}</span>
        </Line>
        {row.refundedDone + row.refundPending > 0n && <Line label="Already refunded">{formatUsdcDisplay(row.refundedDone + row.refundPending)} USDC</Line>}
        <Line label="Left to refund">{formatUsdcDisplay(row.refundable)} USDC</Line>
      </dl>
      <Field label="Refund amount (USDC)" error={error} hint="The full amount is filled in. Lower it for a partial refund.">
        {({ id, invalid }) => <input id={id} inputMode="decimal" value={text} aria-invalid={invalid} autoComplete="off" onChange={(event) => setText(sanitizeAmount(event.target.value))} className={`${inputClass} display text-lg font-semibold tabular-nums`} />}
      </Field>
      <Banner tone="info">The refund is a USDC transfer from your wallet back to the address above. You pay the small network fee and confirm in your wallet on the next screen. It cannot be undone.</Banner>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button className="flex-[2]" disabled={!check.ok || busy} onClick={() => check.ok && onReview(row, check.raw)}>
          Review refund
        </Button>
      </div>
    </div>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}
