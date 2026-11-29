import { useMemo, useRef, useState } from 'react'
import { ChevronDown, Download } from 'lucide-react'
import { toast } from 'sonner'
import type { Address } from 'viem'
import { ConnectGate } from '@/components/ConnectGate'
import { Empty, MODULES, ModuleHero, SyncStatus } from '@/components/payments/kit'
import { RefundList, RefundPanel } from '@/components/payments/RefundPanel'
import { TxDialog } from '@/components/TxDialog'
import { Banner, Button, Card, CopyButton, ExplorerLink, Skeleton, cx } from '@/components/ui'
import { useRefundSync } from '@/hooks/useRefundSync'
import { usePaymentsData } from '@/hooks/usePayments'
import { useSpendableUsdc } from '@/hooks/useSpendable'
import { useTxFlow } from '@/hooks/useTxFlow'
import { contactFor, useContacts } from '@/lib/contacts'
import { formatTimestamp, formatUsdcDisplay, shortAddress, shortHash } from '@/lib/format'
import { METHOD_LABEL, PERIODS, STATUS_TEXT, buildReconciliation, filterRows, matchesStatus, reconciliationCsv, summarize, type Period, type ReconRow, type ReconStatus, type StatusFilter } from '@/lib/payments/reconcile'
import { recordRefund } from '@/lib/payments/refunds'
import { buildSendPlan, withMeta } from '@/lib/plan'

const STATUS_FILTERS: ReadonlyArray<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'completed', label: 'Completed' },
  { id: 'pending', label: 'Pending' },
  { id: 'failed', label: 'Failed' },
  { id: 'refunded', label: 'Refunded' },
]

const COLOR: Record<ReconStatus, string> = { completed: 'var(--success)', pending: 'var(--warn)', failed: 'var(--danger)', refunded: 'var(--accent-hover)' }

function Badge({ status, reason }: { status: ReconStatus; reason?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ color: COLOR[status], background: `color-mix(in srgb, ${COLOR[status]} 14%, transparent)` }}>
      {status === 'pending' && <span aria-hidden className="pulse-dot size-1.5 rounded-full" style={{ background: COLOR[status] }} />}
      {reason ? `${STATUS_TEXT[status]} · ${reason}` : STATUS_TEXT[status]}
    </span>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface-muted/60 p-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="display mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-muted">{sub}</p>}
    </div>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

function Details({ row, owner, busy, onReview }: { row: ReconRow; owner: Address; busy: boolean; onReview: (row: ReconRow, amount: bigint) => void }) {
  const contacts = useContacts(owner)
  const payer = row.payer ? contactFor(contacts, row.payer) : undefined
  return (
    <div className="space-y-3 border-t border-line p-3.5">
      <dl className="divide-y divide-line">
        <Line label="Transaction ID">
          {row.hash ? (
            <span>
              <span className="mono text-xs">{row.hash}</span> <CopyButton value={row.hash} label="Copy transaction ID" /> <ExplorerLink hash={row.hash} label="Explorer" />
            </span>
          ) : (
            <span className="text-muted">None yet. Waiting for payment.</span>
          )}
        </Line>
        <Line label="Amount">{formatUsdcDisplay(row.amount)} USDC</Line>
        <Line label={row.hash ? 'Date' : 'Created'}>{row.timestamp ? formatTimestamp(row.timestamp) : 'Not available'}</Line>
        <Line label="Payment method">{METHOD_LABEL[row.method]}</Line>
        <Line label="Status">
          <Badge status={row.status} reason={row.reason === 'expired' ? 'Expired' : row.reason === 'cancelled' ? 'Cancelled' : undefined} />
        </Line>
        {row.payer && <Line label="Paid by">{payer ? `${payer.name} · ` : ''}<span className="mono text-xs">{shortAddress(row.payer)}</span></Line>}
        {row.description && <Line label="For">{row.description}</Line>}
        {(row.invoiceNo || row.reference) && <Line label="Reference">{row.invoiceNo ?? row.reference}</Line>}
      </dl>
      {row.status === 'failed' && !row.hash && <p className="text-xs text-muted">This was never paid. {row.reason === 'expired' ? 'It expired.' : 'It was cancelled.'} No money moved.</p>}
      <RefundList row={row} />
      {row.hash && row.status !== 'pending' && <RefundPanel row={row} busy={busy} onReview={onReview} />}
    </div>
  )
}

function ReconcileContent({ owner }: { owner: Address }) {
  const data = usePaymentsData(owner)
  const { refunds, waiting: refundsWaiting, isChecking, checkNow } = useRefundSync(owner)
  const { balance } = useSpendableUsdc(owner)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [period, setPeriod] = useState<Period>('all')
  const [openId, setOpenId] = useState<string | null>(() => {
    const tx = new URLSearchParams(window.location.search).get('tx')
    return tx && /^0x[0-9a-fA-F]{64}$/.test(tx) ? tx : null
  })
  const target = useRef<{ row: ReconRow; amount: bigint } | null>(null)

  const flow = useTxFlow({
    // The refund is Pending the moment the wallet returns its real transaction hash, and is resolved from the chain.
    onSubmitted: (plan, hash) => {
      const current = target.current
      if (!current?.row.hash || !current.row.payer || plan.to?.toLowerCase() !== current.row.payer.toLowerCase()) return
      recordRefund(owner, { paymentHash: current.row.hash, payer: current.row.payer, amount: plan.amount, hash })
      toast.success('Refund submitted. It shows as pending until Arc confirms it.')
    },
  })

  const all = useMemo(() => buildReconciliation(data.ledger, data.requests, refunds, data.nowSeconds), [data.ledger, data.requests, refunds, data.nowSeconds])
  const rows = useMemo(() => filterRows(all, status, period, data.nowSeconds), [all, status, period, data.nowSeconds])
  const summary = useMemo(() => summarize(rows), [rows])
  const counts = (id: StatusFilter) => filterRows(all, 'all', period, data.nowSeconds).filter((row) => matchesStatus(row, id)).length

  const review = (row: ReconRow, amount: bigint) => {
    if (!row.payer || !row.hash || flow.isBusy) return
    target.current = { row, amount }
    flow.open(withMeta(buildSendPlan(owner, row.payer, amount), { note: `Refund for ${shortHash(row.hash)}` }))
  }

  const exportCsv = () => {
    const blob = new Blob([reconciliationCsv(rows)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `arvexa-reconciliation-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="space-y-5">
      <ModuleHero module={MODULES.reconcile} />

      <section aria-label="Summary" className="grid grid-cols-2 gap-3">
        <Stat label="Received" value={`${formatUsdcDisplay(summary.received)} USDC`} sub={`${summary.paymentCount} ${summary.paymentCount === 1 ? 'payment' : 'payments'}`} />
        <Stat label="Net after refunds" value={`${formatUsdcDisplay(summary.net)} USDC`} sub={summary.refunded > 0n ? `${formatUsdcDisplay(summary.refunded)} refunded` : 'No refunds'} />
        <Stat label="Waiting for payment" value={String(summary.pendingCount)} sub={summary.pendingCount ? `${formatUsdcDisplay(summary.pendingAmount)} USDC` : undefined} />
        <Stat label="Not completed" value={String(summary.failedCount)} sub="Expired, cancelled or failed" />
      </section>

      <SyncStatus sync={data.sync} />
      {refundsWaiting && (
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          {isChecking ? 'Checking Arc for your refunds…' : 'Waiting for Arc to confirm a refund.'}
          {!isChecking && (
            <button type="button" onClick={checkNow} className="font-semibold text-accent-hover hover:underline">
              Check now
            </button>
          )}
        </p>
      )}

      <Card className="!p-4 sm:!p-5">
        <div className="mb-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="display text-lg font-semibold">Payments</h2>
            <Button variant="secondary" className="min-h-9 text-xs" disabled={rows.length === 0} onClick={exportCsv}>
              <Download className="size-3.5" aria-hidden />
              Export CSV
            </Button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((item) => (
              <button key={item.id} type="button" aria-pressed={status === item.id} onClick={() => setStatus(item.id)} className={cx('min-h-9 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors', status === item.id ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface-muted text-ink-2 hover:border-line-strong')}>
                {item.label} <span className="opacity-70">{counts(item.id)}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by period">
            {PERIODS.map((item) => (
              <button key={item.id} type="button" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)} className={cx('min-h-8 shrink-0 rounded-full border px-3 text-[11px] font-semibold transition-colors', period === item.id ? 'border-line-strong bg-surface-strong text-ink' : 'border-line bg-transparent text-muted hover:border-line-strong')}>
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {data.activity.isLoading && all.length === 0 ? (
          <div className="space-y-3 py-2" aria-busy>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : data.activity.failed && all.length === 0 ? (
          <Banner tone="danger" title="Could not load payments" action={<Button variant="secondary" className="min-h-10" onClick={data.activity.refresh}>Try again</Button>}>
            {data.activity.failureMessage}
          </Banner>
        ) : rows.length === 0 ? (
          <Empty module={MODULES.reconcile} title={all.length === 0 ? 'No payments yet' : 'Nothing matches this filter'}>
            {all.length === 0 ? 'USDC payments to this wallet, from QR sales, payment links, invoices and transfers, are listed here once Arc confirms them.' : 'Try another status or period.'}
          </Empty>
        ) : (
          <ul className="space-y-2.5">
            {rows.map((row) => {
              const open = openId === row.id
              return (
                <li key={row.id} className="overflow-hidden rounded-2xl border border-line bg-surface-muted/60">
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : row.id)} className="flex w-full items-center gap-3 p-3.5 text-left transition-colors hover:bg-surface-muted">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="display text-base font-semibold tabular-nums">{formatUsdcDisplay(row.amount)} USDC</span>
                        <Badge status={row.status} reason={row.reason === 'expired' ? 'Expired' : row.reason === 'cancelled' ? 'Cancelled' : undefined} />
                        {row.refundPending > 0n && <span className="text-[11px] font-semibold text-warn">Refund pending</span>}
                        {row.refundedDone > 0n && row.status !== 'refunded' && <span className="text-[11px] font-semibold text-accent-hover">Partly refunded</span>}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted">
                        {METHOD_LABEL[row.method]} · {row.timestamp ? formatTimestamp(row.timestamp) : 'Time not available'}
                      </span>
                      <span className="mono mt-0.5 block truncate text-[11px] text-subtle">{row.hash ? shortHash(row.hash) : 'Awaiting payment'}</span>
                    </span>
                    <ChevronDown className={cx('size-4 shrink-0 text-subtle transition-transform duration-300', open && 'rotate-180')} aria-hidden />
                  </button>
                  {open && <Details row={row} owner={owner} busy={flow.isBusy} onReview={review} />}
                </li>
              )
            })}
          </ul>
        )}
        {data.activity.hasMore && (
          <div className="mt-3 text-center">
            <Button variant="secondary" className="min-h-9 text-xs" loading={data.activity.isFetchingMore} onClick={data.activity.loadMore}>
              Include older payments
            </Button>
          </div>
        )}
      </Card>
      <TxDialog flow={flow} walletUsdc={balance.data} />
    </div>
  )
}

export default function Reconcile() {
  return <ConnectGate allowWrongNetwork>{(address) => <ReconcileContent owner={address} />}</ConnectGate>
}
