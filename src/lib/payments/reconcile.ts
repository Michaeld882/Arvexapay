import type { Address, Hex } from 'viem'
import { formatTimestamp, formatUsdcDisplay } from '@/lib/format'
import type { LedgerEntry } from '@/lib/payments/ledger'
import { refundableAmount, refundsFor, type RefundRecord } from '@/lib/payments/refunds'
import { statusOf, type PaymentRequest } from '@/lib/payments/requests'
import { formatUsdc } from '@/onchain-money'

/**
 * Reconciliation: one list of what the merchant was paid, what is still waiting, what did not happen, and what was
 * refunded. Money rows come only from USDC transfers confirmed on Arc (plus requests settled by such a transfer).
 * Waiting and failed rows come from the requests the merchant created. A customer's own failed attempt never reaches
 * the merchant onchain, so it can never be listed here.
 */
export type PaymentMethod = 'qr' | 'link' | 'invoice' | 'request' | 'split' | 'transfer'

export const METHOD_LABEL: Record<PaymentMethod, string> = { qr: 'QR payment', link: 'Payment link', invoice: 'Invoice', request: 'Payment request', split: 'Split share', transfer: 'Wallet transfer' }

export type ReconStatus = 'completed' | 'pending' | 'failed' | 'refunded'
export const STATUS_TEXT: Record<ReconStatus, string> = { completed: 'Completed', pending: 'Pending', failed: 'Failed', refunded: 'Refunded' }

export interface ReconRow {
  /** The transaction hash for money that arrived, otherwise the request id. */
  id: string
  /** The transaction ID. Missing while the payment has not happened. */
  hash?: Hex
  amount: bigint
  /** When the payment arrived, or when the request was created if it has not been paid. */
  timestamp?: number
  method: PaymentMethod
  status: ReconStatus
  /** Why an unpaid request is Failed. */
  reason?: 'expired' | 'cancelled'
  payer?: Address
  description?: string
  reference?: string
  invoiceNo?: string
  requestId?: string
  refunds: RefundRecord[]
  refundedDone: bigint
  refundPending: bigint
  /** What can still be refunded right now. */
  refundable: bigint
  hasFailedRefund: boolean
}

export function methodOf(request: PaymentRequest | undefined): PaymentMethod {
  if (!request) return 'transfer'
  if (request.channel === 'qr') return 'qr'
  return request.kind
}

export function buildReconciliation(ledger: readonly LedgerEntry[], requests: readonly PaymentRequest[], refunds: readonly RefundRecord[], nowSeconds: number): ReconRow[] {
  const byId = new Map(requests.map((request) => [request.id, request]))
  const rows: ReconRow[] = []

  for (const entry of ledger) {
    if (entry.direction !== 'in') continue
    const request = entry.requestId ? byId.get(entry.requestId) : undefined
    const mine = refundsFor(refunds, entry.hash)
    const done = mine.filter((refund) => refund.state === 'completed').reduce((sum, refund) => sum + BigInt(refund.amount), 0n)
    const pending = mine.filter((refund) => refund.state === 'pending').reduce((sum, refund) => sum + BigInt(refund.amount), 0n)
    rows.push({
      id: entry.hash,
      hash: entry.hash,
      amount: entry.amount,
      timestamp: entry.timestamp,
      method: methodOf(request),
      status: done >= entry.amount ? 'refunded' : 'completed',
      payer: entry.counterparty,
      description: request?.description || entry.description,
      reference: request?.reference,
      invoiceNo: request?.invoiceNo,
      requestId: request?.id,
      refunds: mine,
      refundedDone: done,
      refundPending: pending,
      // Only a payment from a known wallet can be refunded: the refund goes back to that wallet.
      refundable: entry.counterparty ? refundableAmount(entry.amount, mine) : 0n,
      hasFailedRefund: mine.some((refund) => refund.state === 'failed'),
    })
  }

  for (const request of requests) {
    if (request.paid) continue // already listed through the payment that settled it
    const status = statusOf(request, nowSeconds)
    if (status === 'paid') continue
    rows.push({
      id: request.id,
      amount: BigInt(request.amount),
      timestamp: request.createdAt || undefined,
      method: methodOf(request),
      status: status === 'pending' ? 'pending' : 'failed',
      reason: status === 'expired' ? 'expired' : status === 'cancelled' ? 'cancelled' : undefined,
      payer: request.payer,
      description: request.description || undefined,
      reference: request.reference,
      invoiceNo: request.invoiceNo,
      requestId: request.id,
      refunds: [],
      refundedDone: 0n,
      refundPending: 0n,
      refundable: 0n,
      hasFailedRefund: false,
    })
  }
  return rows.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
}

export type StatusFilter = 'all' | ReconStatus
export type Period = 'today' | '7d' | '30d' | 'all'
export const PERIODS: ReadonlyArray<{ id: Period; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'all', label: 'All time' },
]

/** A payment with a refund in flight is Pending work; one with a failed refund attempt is listed under Failed too. */
export function matchesStatus(row: ReconRow, filter: StatusFilter): boolean {
  switch (filter) {
    case 'all':
      return true
    case 'completed':
      return row.status === 'completed'
    case 'pending':
      return row.status === 'pending' || row.refundPending > 0n
    case 'failed':
      return row.status === 'failed' || row.hasFailedRefund
    case 'refunded':
      return row.refundedDone > 0n
  }
}

/** The earliest time (unix seconds) a period includes. `today` starts at local midnight. */
export function periodStart(period: Period, nowSeconds: number): number {
  if (period === 'all') return 0
  if (period === '7d') return nowSeconds - 7 * 86_400
  if (period === '30d') return nowSeconds - 30 * 86_400
  const midnight = new Date(nowSeconds * 1000)
  midnight.setHours(0, 0, 0, 0)
  return Math.floor(midnight.getTime() / 1000)
}

export function filterRows(rows: readonly ReconRow[], status: StatusFilter, period: Period, nowSeconds: number): ReconRow[] {
  const since = periodStart(period, nowSeconds)
  return rows.filter((row) => matchesStatus(row, status) && (period === 'all' || (row.timestamp ?? 0) >= since))
}

export interface ReconSummary {
  /** Money received in the rows shown (before refunds). */
  received: bigint
  refunded: bigint
  /** received minus completed refunds */
  net: bigint
  paymentCount: number
  pendingCount: number
  pendingAmount: bigint
  failedCount: number
  refundsPending: number
}

export function summarize(rows: readonly ReconRow[]): ReconSummary {
  const summary: ReconSummary = { received: 0n, refunded: 0n, net: 0n, paymentCount: 0, pendingCount: 0, pendingAmount: 0n, failedCount: 0, refundsPending: 0 }
  for (const row of rows) {
    if (row.hash) {
      summary.received += row.amount
      summary.refunded += row.refundedDone
      summary.paymentCount += 1
    } else if (row.status === 'pending') {
      summary.pendingCount += 1
      summary.pendingAmount += row.amount
    } else if (row.status === 'failed') {
      summary.failedCount += 1
    }
    summary.refundsPending += row.refunds.filter((refund) => refund.state === 'pending').length
    summary.failedCount += row.refunds.filter((refund) => refund.state === 'failed').length
  }
  summary.net = summary.received - summary.refunded
  return summary
}

/** A cell that a spreadsheet will show as text, never run as a formula. */
function cell(value: string | undefined): string {
  const text = (value ?? '').replace(/\r?\n/g, ' ')
  const safe = /^[=+\-@\t]/.test(text) ? `'${text}` : text
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function reconciliationCsv(rows: readonly ReconRow[]): string {
  const header = ['Transaction ID', 'Date (UTC)', 'Amount (USDC)', 'Method', 'Status', 'Payer', 'For', 'Reference', 'Refunded (USDC)', 'Refund transactions']
  const lines = rows.map((row) =>
    [
      row.hash ?? '',
      row.timestamp ? new Date(row.timestamp * 1000).toISOString() : '',
      formatUsdc(row.amount),
      METHOD_LABEL[row.method],
      row.reason ? `${STATUS_TEXT[row.status]} (${row.reason})` : STATUS_TEXT[row.status],
      row.payer ?? '',
      row.description ?? '',
      row.reference ?? row.invoiceNo ?? '',
      formatUsdc(row.refundedDone),
      row.refunds.map((refund) => `${refund.hash} ${refund.state}`).join(' '),
    ]
      .map(cell)
      .join(','),
  )
  return [header.join(','), ...lines].join('\n')
}

/** One line for a row, used in headings and accessible names. */
export function rowTitle(row: ReconRow): string {
  return `${formatUsdcDisplay(row.amount)} USDC · ${METHOD_LABEL[row.method]}${row.timestamp ? ` · ${formatTimestamp(row.timestamp)}` : ''}`
}
