import { erc20Abi, getAddress, isAddress, isAddressEqual, isHex, parseEventLogs, type Address, type Hex, type TransactionReceipt } from 'viem'
import { USDC } from '@/chain'
import { chainReads } from '@/guardian/preflight'
import { createOwnerStore } from '@/lib/ownerStore'
import { checkAmount } from '@/lib/validate'

/**
 * Refunds. A refund is an ordinary USDC transfer from the merchant's wallet back to the wallet that paid, signed by
 * the merchant in their own wallet. Arvexa never moves money for you. A refund is Pending once its transaction is
 * submitted and Completed only when that transaction is found on Arc moving exactly the refunded amount from you to
 * the payer. It is Failed if the transaction reverted. Refund records are kept in this browser, per wallet.
 */
export type RefundState = 'pending' | 'completed' | 'failed'

export interface RefundRecord {
  id: string
  /** The incoming payment being refunded (lowercase transaction hash). */
  paymentHash: Hex
  payer: Address
  /** Raw 6-decimal USDC base units, as a decimal string. */
  amount: string
  createdAt: number
  state: RefundState
  /** The refund transaction. Always a real hash returned by the wallet. */
  hash: Hex
  error?: string
  resolvedAt?: number
}

const EMPTY: RefundRecord[] = []
const MAX_REFUNDS = 500
const HASH = /^0x[0-9a-fA-F]{64}$/

function sanitize(raw: unknown): RefundRecord[] {
  if (!Array.isArray(raw)) return EMPTY
  const out: RefundRecord[] = []
  for (const entry of raw as Array<Partial<RefundRecord>>) {
    if (typeof entry?.id !== 'string' || !isHex(entry.paymentHash, { strict: true }) || !HASH.test(entry.paymentHash) || !HASH.test(String(entry.hash)) || !isAddress(entry.payer ?? '') || !/^\d+$/.test(String(entry.amount))) continue
    if (entry.state !== 'pending' && entry.state !== 'completed' && entry.state !== 'failed') continue
    out.push({
      id: entry.id,
      paymentHash: entry.paymentHash.toLowerCase() as Hex,
      payer: getAddress(entry.payer as string),
      amount: String(entry.amount),
      createdAt: Number(entry.createdAt) || 0,
      state: entry.state,
      hash: entry.hash as Hex,
      error: typeof entry.error === 'string' ? entry.error.slice(0, 200) : undefined,
      resolvedAt: typeof entry.resolvedAt === 'number' ? entry.resolvedAt : undefined,
    })
  }
  return out
}

const store = createOwnerStore<RefundRecord[]>('arvexa:refunds:v1', EMPTY, sanitize)
export const useRefunds = (owner: string | undefined): RefundRecord[] => store.useOwner(owner)
export const readRefunds = (owner: string): RefundRecord[] => store.read(owner)
const write = (owner: string, next: RefundRecord[]) => store.write(owner, next.slice(0, MAX_REFUNDS))

export const refundsFor = (refunds: readonly RefundRecord[], paymentHash: string): RefundRecord[] => refunds.filter((refund) => refund.paymentHash === paymentHash.toLowerCase())

/** What can still be refunded on a payment. Pending and completed refunds count; failed ones free their amount again. */
export function refundableAmount(payment: bigint, refunds: readonly RefundRecord[]): bigint {
  const committed = refunds.filter((refund) => refund.state !== 'failed').reduce((sum, refund) => sum + BigInt(refund.amount), 0n)
  return committed >= payment ? 0n : payment - committed
}

export type RefundCheck = { ok: true; raw: bigint } | { ok: false; message: string }

/** The amount typed for a refund: a valid USDC amount, above zero and no more than what is left to refund. */
export function checkRefundAmount(text: string, refundable: bigint): RefundCheck {
  const amount = checkAmount(text)
  if (!amount.ok) return { ok: false, message: amount.message }
  if (refundable <= 0n) return { ok: false, message: 'This payment has already been fully refunded.' }
  if (amount.raw > refundable) return { ok: false, message: 'You can refund at most what is left of this payment.' }
  return { ok: true, raw: amount.raw }
}

const newId = (): string => {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(36).padStart(2, '0')).join('')
}

/** Saves a refund as Pending the moment the wallet has submitted its transaction. `hash` must be the real hash. */
export function recordRefund(owner: Address, input: { paymentHash: Hex; payer: Address; amount: bigint; hash: Hex }, now = Math.floor(Date.now() / 1000)): RefundRecord {
  const record: RefundRecord = { id: newId(), paymentHash: input.paymentHash.toLowerCase() as Hex, payer: getAddress(input.payer), amount: input.amount.toString(), createdAt: now, state: 'pending', hash: input.hash }
  const existing = readRefunds(owner)
  // The same refund transaction is never recorded twice.
  if (existing.some((refund) => refund.hash.toLowerCase() === input.hash.toLowerCase())) return existing.find((refund) => refund.hash.toLowerCase() === input.hash.toLowerCase()) as RefundRecord
  write(owner, [record, ...existing])
  return record
}

/** Does the receipt show a successful transaction moving exactly this refund from the merchant to the payer? */
export function refundSettled(receipt: Pick<TransactionReceipt, 'status' | 'logs'>, owner: Address, refund: Pick<RefundRecord, 'payer' | 'amount'>): boolean {
  if (receipt.status !== 'success') return false
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs }).some(
    (log) => isAddressEqual(log.address, USDC.address) && isAddressEqual(log.args.from, owner) && isAddressEqual(log.args.to, refund.payer) && log.args.value === BigInt(refund.amount),
  )
}

export interface RefundDeps {
  /** The receipt, or undefined while the transaction is not on chain yet. Throws when the chain cannot be read. */
  readReceipt: (hash: Hex) => Promise<TransactionReceipt | undefined>
}

const defaultDeps = (): RefundDeps => ({ readReceipt: (hash) => chainReads().readReceipt(hash) })

/** Moves pending refunds forward by reading the chain. Reads only; it never sends anything. Returns how many changed. */
export async function syncRefunds(owner: Address, deps: RefundDeps = defaultDeps(), now = Math.floor(Date.now() / 1000)): Promise<number> {
  const pending = readRefunds(owner).filter((refund) => refund.state === 'pending')
  const changes = new Map<string, Pick<RefundRecord, 'state' | 'error' | 'resolvedAt'>>()
  for (const refund of pending) {
    let receipt: TransactionReceipt | undefined
    try {
      receipt = await deps.readReceipt(refund.hash)
    } catch {
      continue // the chain could not be read right now: stay pending, never guess
    }
    if (!receipt) continue
    if (receipt.status === 'reverted') changes.set(refund.id, { state: 'failed', error: 'The refund transaction failed on chain. Nothing was sent.', resolvedAt: now })
    else if (refundSettled(receipt, owner, refund)) changes.set(refund.id, { state: 'completed', resolvedAt: now })
    else changes.set(refund.id, { state: 'failed', error: 'The transaction confirmed, but the expected refund transfer was not found in it. Check the explorer.', resolvedAt: now })
  }
  if (changes.size === 0) return 0
  write(owner, readRefunds(owner).map((refund) => (changes.has(refund.id) && refund.state === 'pending' ? { ...refund, ...changes.get(refund.id) } : refund)))
  return changes.size
}
