import { afterEach, describe, expect, test } from 'bun:test'
import { encodeAbiParameters, encodeEventTopics, erc20Abi, getAddress, type Address, type Hex } from 'viem'
import { USDC } from '../src/chain'
import { buildReconciliation, filterRows, matchesStatus, periodStart, reconciliationCsv, summarize } from '../src/lib/payments/reconcile'
import type { LedgerEntry } from '../src/lib/payments/ledger'
import { checkRefundAmount, readRefunds, recordRefund, refundSettled, refundableAmount, syncRefunds, type RefundRecord } from '../src/lib/payments/refunds'
import type { PaymentRequest } from '../src/lib/payments/requests'

const MERCHANT = getAddress('0x1111111111111111111111111111111111111111')
const CUSTOMER = getAddress('0x2222222222222222222222222222222222222222')
const OTHER = getAddress('0x3333333333333333333333333333333333333333')
const NOW = 1_800_000_000
const h = (n: number): Hex => `0x${n.toString(16).padStart(64, '0')}`

const entry = (n: number, amount: bigint, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({ hash: h(n), direction: 'in', amount, counterparty: CUSTOMER, timestamp: NOW - n * 60, ...extra })
const request = (id: string, extra: Partial<PaymentRequest> = {}): PaymentRequest => ({ id, kind: 'request', to: MERCHANT, amount: '1000000', description: 'Sale', createdAt: NOW - 100, ...extra })
const refund = (n: number, paymentHash: Hex, amount: bigint, state: RefundRecord['state']): RefundRecord => ({ id: `r${n}`, paymentHash: paymentHash.toLowerCase() as Hex, payer: CUSTOMER, amount: amount.toString(), createdAt: NOW, state, hash: h(900 + n) })

afterEach(() => {
  window.localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key: null })) // the stores keep a copy in memory
})

describe('what each payment was', () => {
  test('QR sales, payment links, invoices and plain transfers are told apart', () => {
    const requests = [
      request('q', { channel: 'qr', paid: { hash: h(1), from: CUSTOMER, amount: '1000000', verifiedAt: 1 } }),
      request('l', { kind: 'link', paid: { hash: h(2), from: CUSTOMER, amount: '1000000', verifiedAt: 1 } }),
      request('i', { kind: 'invoice', invoiceNo: 'INV-0001', paid: { hash: h(3), from: CUSTOMER, amount: '1000000', verifiedAt: 1 } }),
    ]
    const ledger = [entry(1, 1_000_000n, { requestId: 'q', requestKind: 'request' }), entry(2, 1_000_000n, { requestId: 'l', requestKind: 'link' }), entry(3, 1_000_000n, { requestId: 'i', requestKind: 'invoice' }), entry(4, 5_000_000n)]
    const rows = buildReconciliation(ledger, requests, [], NOW)
    const method = (hash: Hex) => rows.find((row) => row.hash === hash)?.method
    expect([method(h(1)), method(h(2)), method(h(3)), method(h(4))]).toEqual(['qr', 'link', 'invoice', 'transfer'])
    expect(rows.find((row) => row.hash === h(3))?.invoiceNo).toBe('INV-0001')
    expect(rows.every((row) => row.status === 'completed' && row.hash)).toBe(true)
  })

  test('money you sent is not a sale, and a paid request is listed once, through its payment', () => {
    const requests = [request('a', { paid: { hash: h(1), from: CUSTOMER, amount: '1000000', verifiedAt: 1 } })]
    const rows = buildReconciliation([entry(1, 1_000_000n, { requestId: 'a' }), entry(2, 9_000_000n, { direction: 'out' })], requests, [], NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0].hash).toBe(h(1))
  })
})

describe('pending and failed', () => {
  test('an open request is Pending with no transaction ID, and expired or cancelled ones are Failed with the reason', () => {
    const requests = [request('open', { expiresAt: NOW + 3600 }), request('late', { expiresAt: NOW - 10 }), request('gone', { cancelled: true }), request('forever')]
    const rows = buildReconciliation([], requests, [], NOW)
    const by = (id: string) => rows.find((row) => row.id === id)
    expect(by('open')?.status).toBe('pending')
    expect(by('open')?.hash).toBeUndefined()
    expect(by('forever')?.status).toBe('pending')
    expect(by('late')).toMatchObject({ status: 'failed', reason: 'expired' })
    expect(by('gone')).toMatchObject({ status: 'failed', reason: 'cancelled' })
    expect(rows.every((row) => row.refundable === 0n)).toBe(true) // nothing unpaid can be refunded
  })
})

describe('refunds on a payment', () => {
  const paid = entry(1, 10_000_000n)

  test('a refund in flight leaves the payment Completed with Refund pending; a full completed refund makes it Refunded', () => {
    const pending = buildReconciliation([paid], [], [refund(1, h(1), 4_000_000n, 'pending')], NOW)[0]
    expect(pending).toMatchObject({ status: 'completed', refundPending: 4_000_000n, refundedDone: 0n, refundable: 6_000_000n })
    const partial = buildReconciliation([paid], [], [refund(1, h(1), 4_000_000n, 'completed')], NOW)[0]
    expect(partial).toMatchObject({ status: 'completed', refundedDone: 4_000_000n, refundable: 6_000_000n })
    const full = buildReconciliation([paid], [], [refund(1, h(1), 4_000_000n, 'completed'), refund(2, h(1), 6_000_000n, 'completed')], NOW)[0]
    expect(full).toMatchObject({ status: 'refunded', refundable: 0n })
  })

  test('a failed refund frees its amount again and is listed under Failed', () => {
    const row = buildReconciliation([paid], [], [refund(1, h(1), 10_000_000n, 'failed')], NOW)[0]
    expect(row.refundable).toBe(10_000_000n)
    expect(row.hasFailedRefund).toBe(true)
    expect(matchesStatus(row, 'failed')).toBe(true)
    expect(matchesStatus(row, 'refunded')).toBe(false)
  })

  test('a payment from an unknown wallet cannot be refunded automatically', () => {
    const row = buildReconciliation([entry(1, 1_000_000n, { counterparty: undefined })], [], [], NOW)[0]
    expect(row.refundable).toBe(0n)
  })

  test('only a valid amount no larger than what is left can be refunded', () => {
    expect(refundableAmount(10n, [refund(1, h(1), 3n, 'pending'), refund(2, h(1), 2n, 'failed')])).toBe(7n)
    expect(refundableAmount(10n, [refund(1, h(1), 10n, 'completed')])).toBe(0n)
    expect(checkRefundAmount('2.5', 10_000_000n)).toEqual({ ok: true, raw: 2_500_000n })
    for (const bad of ['', '0', '-1', 'abc', '1.1234567']) expect(checkRefundAmount(bad, 10_000_000n).ok).toBe(false)
    expect(checkRefundAmount('10.000001', 10_000_000n)).toMatchObject({ ok: false, message: expect.stringContaining('at most') })
    expect(checkRefundAmount('1', 0n)).toMatchObject({ ok: false, message: expect.stringContaining('fully refunded') })
  })
})

describe('filters, periods and totals', () => {
  const rows = buildReconciliation(
    [entry(1, 10_000_000n), entry(2, 2_000_000n, { timestamp: NOW - 40 * 86_400 })],
    [request('open'), request('late', { expiresAt: NOW - 10 })],
    [refund(1, h(1), 10_000_000n, 'completed')],
    NOW,
  )

  test('each status filter picks the right rows', () => {
    const ids = (filter: Parameters<typeof matchesStatus>[1]) => rows.filter((row) => matchesStatus(row, filter)).map((row) => row.id)
    expect(ids('all')).toHaveLength(4)
    expect(ids('refunded')).toEqual([h(1)])
    expect(ids('completed')).toEqual([h(2)])
    expect(ids('pending')).toEqual(['open'])
    expect(ids('failed')).toEqual(['late'])
  })

  test('periods keep only recent rows', () => {
    expect(filterRows(rows, 'all', '30d', NOW).map((row) => row.id)).not.toContain(h(2))
    expect(filterRows(rows, 'all', 'all', NOW)).toHaveLength(4)
    expect(periodStart('7d', NOW)).toBe(NOW - 7 * 86_400)
    expect(periodStart('today', NOW)).toBeLessThanOrEqual(NOW)
    expect(NOW - periodStart('today', NOW)).toBeLessThanOrEqual(86_400)
  })

  test('totals separate money received, refunded, waiting and not completed', () => {
    const summary = summarize(rows)
    expect(summary).toMatchObject({ received: 12_000_000n, refunded: 10_000_000n, net: 2_000_000n, paymentCount: 2, pendingCount: 1, pendingAmount: 1_000_000n, failedCount: 1 })
  })
})

describe('export', () => {
  test('a CSV has every column and cannot run as a spreadsheet formula', () => {
    const rows = buildReconciliation([entry(1, 1_500_000n)], [request('x', { description: '=HYPERLINK("http://evil")', cancelled: true })], [], NOW)
    const csv = reconciliationCsv(rows)
    const [header, ...lines] = csv.split('\n')
    expect(header).toBe('Transaction ID,Date (UTC),Amount (USDC),Method,Status,Payer,For,Reference,Refunded (USDC),Refund transactions')
    expect(lines).toHaveLength(2)
    expect(csv).toContain("'=HYPERLINK")
    expect(csv).not.toMatch(/,=HYPERLINK/)
    expect(csv).toContain('1.5')
  })
})

describe('refund status comes from the chain', () => {
  const transfer = (from: Address, to: Address, value: bigint, token: Address = USDC.address) => ({ address: token, topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from, to } }), data: encodeAbiParameters([{ type: 'uint256' }], [value]), blockHash: null, blockNumber: null, logIndex: 0, transactionHash: null, transactionIndex: 0, removed: false }) as never
  const receipt = (status: 'success' | 'reverted', logs: unknown[]) => ({ status, logs }) as never

  test('submitting records Pending with the real hash, once', () => {
    const first = recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 2_000_000n, hash: h(500) })
    expect(first).toMatchObject({ state: 'pending', hash: h(500) })
    recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 2_000_000n, hash: h(500) })
    expect(readRefunds(MERCHANT)).toHaveLength(1)
  })

  test('a confirmed transfer of exactly the refund becomes Completed', async () => {
    recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 2_000_000n, hash: h(500) })
    const changed = await syncRefunds(MERCHANT, { readReceipt: async () => receipt('success', [transfer(MERCHANT, CUSTOMER, 2_000_000n)]) }, NOW)
    expect(changed).toBe(1)
    expect(readRefunds(MERCHANT)[0]).toMatchObject({ state: 'completed', resolvedAt: NOW })
  })

  test('a reverted transaction is Failed, and a confirmed one without the expected transfer is not called Completed', async () => {
    recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 2_000_000n, hash: h(500) })
    recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 1_000_000n, hash: h(501) })
    await syncRefunds(MERCHANT, { readReceipt: async (hash) => (hash === h(500) ? receipt('reverted', []) : receipt('success', [transfer(MERCHANT, OTHER, 1_000_000n)])) }, NOW)
    const states = Object.fromEntries(readRefunds(MERCHANT).map((item) => [item.hash, item.state]))
    expect(states).toEqual({ [h(500)]: 'failed', [h(501)]: 'failed' })
  })

  test('a transaction that is not on chain yet, or a chain that cannot be read, stays Pending', async () => {
    recordRefund(MERCHANT, { paymentHash: h(1), payer: CUSTOMER, amount: 2_000_000n, hash: h(500) })
    expect(await syncRefunds(MERCHANT, { readReceipt: async () => undefined }, NOW)).toBe(0)
    expect(await syncRefunds(MERCHANT, { readReceipt: async () => { throw new Error('rpc down') } }, NOW)).toBe(0)
    expect(readRefunds(MERCHANT)[0].state).toBe('pending')
  })

  test('the wrong token, payer or amount never settles a refund', () => {
    const base = { payer: CUSTOMER, amount: '2000000' }
    expect(refundSettled(receipt('success', [transfer(MERCHANT, CUSTOMER, 2_000_000n)]), MERCHANT, base)).toBe(true)
    expect(refundSettled(receipt('success', [transfer(MERCHANT, CUSTOMER, 1_999_999n)]), MERCHANT, base)).toBe(false)
    expect(refundSettled(receipt('success', [transfer(MERCHANT, OTHER, 2_000_000n)]), MERCHANT, base)).toBe(false)
    expect(refundSettled(receipt('success', [transfer(OTHER, CUSTOMER, 2_000_000n)]), MERCHANT, base)).toBe(false)
    expect(refundSettled(receipt('success', [transfer(MERCHANT, CUSTOMER, 2_000_000n, OTHER)]), MERCHANT, base)).toBe(false)
  })

  test('stored refunds that are malformed are ignored', () => {
    window.localStorage.setItem(`arvexa:refunds:v1:${MERCHANT.toLowerCase()}`, JSON.stringify([{ id: 'x', paymentHash: 'nope', hash: 'nope', payer: 'nope', amount: 'x', state: 'completed' }, null, 5]))
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(readRefunds(MERCHANT)).toEqual([])
  })
})
