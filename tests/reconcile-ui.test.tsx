import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { connect, disconnect } from 'wagmi/actions'
import { createPublicClient, erc20Abi, getAddress, http, parseAbiItem, type Address } from 'viem'
import App from '../src/App'
import { ARC_CHAIN_ID, ARC_RPC_URL, USDC, arcMainnet } from '../src/chain'
import { config } from '../src/config'
import { txLock } from '../src/guardian/lock'
import { clearReadCache } from '../src/guardian/retry'
import { readRefunds } from '../src/lib/payments/refunds'
import { readRequests } from '../src/lib/payments/requests'
import { Providers } from '../src/providers'
import { installMockWallet, type MockWallet } from './mockWallet'

const TIMEOUT = 40_000
const CUSTOMER = getAddress('0x1111111111111111111111111111111111111111')
const client = createPublicClient({ chain: arcMainnet, transport: http(ARC_RPC_URL, { timeout: 15_000 }) })
// A real, successful Arc transaction (a USDC mint) that is NOT a refund from the test wallet. It shows that a
// confirmed transaction without the expected refund transfer is never reported as a completed refund.
const UNRELATED_CONFIRMED_TX = '0x003573a264975f93cfa0c1fbde09b31683574498232941b0bbb16a5b6896e7e8'

let holder: Address

/** A real funded EOA found read-only. It is only used as the connected account; nothing is ever signed. */
async function findHolder(): Promise<Address> {
  const head = await client.getBlockNumber()
  const logs = await client.getLogs({ address: USDC.address, event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)'), fromBlock: head - 1_000n, toBlock: head })
  const touches = new Map<string, number>()
  for (const log of logs) for (const who of [log.args.from as Address, log.args.to as Address]) touches.set(who, (touches.get(who) ?? 0) + 1)
  const seen = new Set<string>()
  for (const log of logs) {
    const candidate = log.args.to as Address
    if (touches.get(candidate) !== 1 || seen.has(candidate) || seen.size > 60) continue
    seen.add(candidate)
    const [code, held] = await Promise.all([client.getCode({ address: candidate }), client.readContract({ address: USDC.address, abi: erc20Abi, functionName: 'balanceOf', args: [candidate] })])
    if ((!code || code === '0x') && held >= 5_000_000n) return getAddress(candidate)
  }
  throw new Error('No funded EOA found in recent blocks')
}


/** The public RPC sometimes rate-limits. The Guardian then blocks with "could not be reached" and offers Try again, which a person would press. */
async function readyToSign(): Promise<void> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await screen.findAllByText(/Ready to sign|could not be reached|Review required|blocked/, {}, { timeout: TIMEOUT })
    if (screen.queryByText(/Ready to sign/)) return
    const retry = screen.queryAllByRole('button', { name: 'Try again' }).at(-1) // the one in the confirmation screen is last
    if (!retry) break
    await new Promise((resolve) => setTimeout(resolve, 5000))
    fireEvent.click(retry)
  }
  await screen.findByText(/Ready to sign/, {}, { timeout: TIMEOUT })
}

const NOW = Math.floor(Date.now() / 1000)
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`

function seedRequests(owner: Address): void {
  const base = { to: owner, createdAt: NOW - 600 }
  const paid = (n: number, amount: string) => ({ hash: hash(n), from: CUSTOMER, amount, timestamp: NOW - 120 * n, verifiedAt: NOW })
  window.localStorage.setItem(
    `arvexa:requests:v1:${owner.toLowerCase()}`,
    JSON.stringify([
      { ...base, id: 'qrsale', kind: 'request', channel: 'qr', amount: '7770000', description: 'Coffee', paid: paid(1, '7770000') },
      { ...base, id: 'linksale', kind: 'link', amount: '3330000', description: 'Logo design', paid: paid(2, '3330000') },
      { ...base, id: 'waiting', kind: 'link', amount: '1110000', description: 'Open link', expiresAt: NOW + 3600 },
      { ...base, id: 'late', kind: 'request', amount: '2220000', description: 'Missed sale', expiresAt: NOW - 60 },
    ]),
  )
  window.dispatchEvent(new StorageEvent('storage', { key: null }))
}

async function openReconcile(mode: 'reject' | 'hang' = 'reject'): Promise<MockWallet> {
  seedRequests(holder)
  window.history.pushState({}, '', '/payments/reconcile')
  const wallet = installMockWallet(holder, ARC_CHAIN_ID)
  wallet.setSendMode(mode)
  await connect(config, { connector: config.connectors[0] })
  render(
    <Providers>
      <App />
    </Providers>,
  )
  await screen.findByText('7.77 USDC', {}, { timeout: TIMEOUT })
  return wallet
}

beforeAll(async () => {
  holder = await findHolder()
}, TIMEOUT)

afterEach(async () => {
  cleanup()
  txLock.reset()
  clearReadCache()
  if (config.state.status === 'connected') await disconnect(config)
  window.localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key: null }))
  delete (window as unknown as { ethereum?: unknown }).ethereum
})

describe('reconciliation', () => {
  test('every payment shows its amount, date, method and status, and the filters sort them', async () => {
    await openReconcile()
    for (const amount of ['3.33 USDC', '1.11 USDC', '2.22 USDC']) expect(screen.getAllByText(amount).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/QR payment/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Payment link/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Awaiting payment').length).toBe(2)

    const rowAmounts = () => screen.queryAllByRole('button', { expanded: false }).map((button) => /(\d+\.\d+) USDC/.exec(button.textContent ?? '')?.[1]).filter(Boolean)
    fireEvent.click(screen.getByRole('button', { name: /^Pending/ }))
    expect(rowAmounts()).toEqual(['1.11'])

    fireEvent.click(screen.getByRole('button', { name: /^Failed/ }))
    expect(rowAmounts()).toEqual(['2.22'])
    expect(screen.getByText(/Failed · Expired/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^Completed/ }))
    expect(rowAmounts()).toContain('7.77')
    expect(rowAmounts()).not.toContain('2.22')
  }, TIMEOUT * 2)

  test('opening a payment shows the full transaction ID and its details', async () => {
    await openReconcile()
    fireEvent.click(screen.getByRole('button', { name: /7\.77 USDC/ }))
    expect(await screen.findByText(hash(1))).toBeTruthy()
    expect(screen.getByText('Payment method')).toBeTruthy()
    expect(screen.getByText('Coffee')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refund' })).toBeTruthy()
  }, TIMEOUT * 2)

  test('a payment that was never paid cannot be refunded', async () => {
    await openReconcile()
    fireEvent.click(screen.getByRole('button', { name: /2\.22 USDC/ }))
    expect(await screen.findByText(/No money moved/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Refund' })).toBeNull()
  }, TIMEOUT * 2)

  test('the PayHub screen links to reconciliation', async () => {
    seedRequests(holder)
    window.history.pushState({}, '', '/payments/merchant')
    installMockWallet(holder, ARC_CHAIN_ID)
    await connect(config, { connector: config.connectors[0] })
    render(
      <Providers>
        <App />
      </Providers>,
    )
    fireEvent.click(await screen.findByRole('link', { name: /Reconcile & refund/ }, { timeout: TIMEOUT }))
    await waitFor(() => expect(window.location.pathname).toBe('/payments/reconcile'))
  }, TIMEOUT * 2)

  test('a sale started from the PayHub QR is recorded as a QR sale', async () => {
    window.history.pushState({}, '', '/payments/merchant')
    installMockWallet(holder, ARC_CHAIN_ID)
    await connect(config, { connector: config.connectors[0] })
    render(
      <Providers>
        <App />
      </Providers>,
    )
    fireEvent.change(await screen.findByLabelText('Amount (USDC)', {}, { timeout: TIMEOUT }), { target: { value: '4.56' } })
    const accept = screen.getByRole('button', { name: /Accept USDC/ })
    await waitFor(() => expect(accept.hasAttribute('disabled')).toBe(false), { timeout: TIMEOUT })
    fireEvent.click(accept)
    await waitFor(() => expect(readRequests(holder)[0]?.channel).toBe('qr'), { timeout: TIMEOUT })
  }, 120_000)
})

describe('refunds', () => {
  test('the refund screen shows the original payment, defaults to the full amount and refuses more than what is left', async () => {
    await openReconcile()
    fireEvent.click(screen.getByRole('button', { name: /7\.77 USDC/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }))
    const panel = screen.getByRole('group', { name: 'Refund this payment' })
    expect(within(panel).getByText('Original payment')).toBeTruthy()
    expect(within(panel).getByText(CUSTOMER)).toBeTruthy()
    const amount = within(panel).getByLabelText('Refund amount (USDC)') as HTMLInputElement
    expect(amount.value).toBe('7.77')
    fireEvent.change(amount, { target: { value: '7.78' } })
    expect(await within(panel).findByText(/at most what is left/)).toBeTruthy()
    expect((within(panel).getByRole('button', { name: 'Review refund' }) as HTMLButtonElement).disabled).toBe(true)
  }, TIMEOUT * 2)

  test('reviewing opens the normal confirmation, and declining in the wallet records no refund', async () => {
    const wallet = await openReconcile('reject')
    fireEvent.click(screen.getByRole('button', { name: /7\.77 USDC/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }))
    const panel = screen.getByRole('group', { name: 'Refund this payment' })
    fireEvent.change(within(panel).getByLabelText('Refund amount (USDC)'), { target: { value: '2.5' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Review refund' }))
    await readyToSign()
    expect(screen.getByText(/Refund for/)).toBeTruthy()
    expect(wallet.sendCount()).toBe(0) // nothing is sent before you confirm
    const confirm = screen.getByRole('button', { name: 'Confirm and send' })
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false), { timeout: TIMEOUT })
    fireEvent.click(confirm)
    expect(await screen.findByText(/rejected/i, {}, { timeout: TIMEOUT })).toBeTruthy()
    expect(wallet.sendCount()).toBe(1)
    expect(readRefunds(holder)).toEqual([]) // no hash came back, so no refund exists
  }, 150_000)

  test('a pending refund is shown as pending, and a confirmed transaction without the matching transfer is never called Completed', async () => {
    window.localStorage.setItem(
      `arvexa:refunds:v1:${holder.toLowerCase()}`,
      JSON.stringify([
        { id: 'pend', paymentHash: hash(1), payer: CUSTOMER, amount: '2500000', createdAt: NOW, state: 'pending', hash: hash(777_001) },
        { id: 'real', paymentHash: hash(2), payer: CUSTOMER, amount: '1000000', createdAt: NOW, state: 'pending', hash: UNRELATED_CONFIRMED_TX },
      ]),
    )
    await openReconcile()
    expect(screen.getAllByText('Refund pending').length).toBeGreaterThan(0)
    // The second refund's transaction is a real confirmed one, but it did not move 1 USDC from this wallet to the payer.
    await waitFor(() => expect(readRefunds(holder).find((item) => item.id === 'real')?.state).toBe('failed'), { timeout: 90_000 })
    expect(readRefunds(holder).find((item) => item.id === 'real')?.error).toContain('expected refund transfer was not found')
    // The first refund's transaction is not on chain, so it stays Pending.
    expect(readRefunds(holder).find((item) => item.id === 'pend')?.state).toBe('pending')
    fireEvent.click(screen.getByRole('button', { name: /7\.77 USDC/ }))
    expect(await screen.findByText(/Waiting for Arc to confirm this refund/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /3\.33 USDC/ }))
    expect(await screen.findByText('Refund failed')).toBeTruthy()
  }, 120_000)
})
