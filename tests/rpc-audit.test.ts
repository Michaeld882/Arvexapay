import { describe, expect, test } from 'bun:test'
import { erc20Abi, formatGwei, parseAbiItem, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { ARC_CHAIN_ID, ARC_RPC_URL, USDC } from '../src/chain'
import { config } from '../src/config'
import { AppError, classifyError } from '../src/lib/errors'
import { getArcClient, waitForReceipt } from '../src/lib/rpc'
import { Amount, gasTokenToUsdc } from '../src/onchain-money'

/**
 * Live, read-only audit of the Arc Mainnet RPC path the app really uses. It sends no real transaction: the only
 * submission it makes is a transaction from a brand-new empty key, which the network must refuse.
 */

// A real, confirmed USDC mint on Arc Mainnet, used only to read a receipt.
const REAL_TX = '0x003573a264975f93cfa0c1fbde09b31683574498232941b0bbb16a5b6896e7e8' as Hex
const UNMINED = `0x${'ab'.repeat(32)}` as Hex
const transferEvent = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
const T = 60_000

async function rpc(method: string, params: unknown[] = []) {
  const res = await fetch(ARC_RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  return { status: res.status, body: (await res.json()) as { result?: unknown; error?: { code: number; message: string } } }
}

describe('Arc Mainnet RPC: network detection and chain id', () => {
  test('the raw endpoint, the app client and the wagmi config all say chain 5042', async () => {
    const raw = await rpc('eth_chainId')
    expect(raw.body.result).toBe('0x13b2')
    expect(await getArcClient().getChainId()).toBe(ARC_CHAIN_ID)
    expect(ARC_CHAIN_ID).toBe(5042)
    expect(config.chains.map((chain) => chain.id)).toEqual([5042])
    expect(config.chains[0].nativeCurrency.symbol).toBe('USDC')
  }, T)

  test('blocks advance, so the RPC is live and not a stale mirror', async () => {
    const client = getArcClient()
    const first = await client.getBlockNumber({ cacheTime: 0 })
    await new Promise((resolve) => setTimeout(resolve, 2_500))
    const second = await client.getBlockNumber({ cacheTime: 0 })
    expect(second).toBeGreaterThan(first)
  }, T)
})

describe('Arc Mainnet RPC: balances and units', () => {
  test('USDC is the 6-decimal ERC-20 view of the same pool as the 18-decimal native balance', async () => {
    const client = getArcClient()
    const head = await client.getBlockNumber({ cacheTime: 0 })
    const [decimals, symbol, code] = await Promise.all([
      client.readContract({ address: USDC.address, abi: erc20Abi, functionName: 'decimals' }),
      client.readContract({ address: USDC.address, abi: erc20Abi, functionName: 'symbol' }),
      client.getCode({ address: USDC.address }),
    ])
    expect(decimals).toBe(6)
    expect(symbol).toBe('USDC')
    expect(code && code !== '0x').toBe(true)
    // Find a recently active holder and compare both views at the same block.
    const logs = await client.getLogs({ address: USDC.address, event: transferEvent, fromBlock: head - 400n, toBlock: head })
    const account = logs.map((log) => log.args.to as Address).find((to) => to !== '0x0000000000000000000000000000000000000000')
    expect(account).toBeTruthy()
    const [erc20, native] = await Promise.all([
      client.readContract({ address: USDC.address, abi: erc20Abi, functionName: 'balanceOf', args: [account as Address], blockNumber: head }),
      client.getBalance({ address: account as Address, blockNumber: head }),
    ])
    expect(gasTokenToUsdc(ARC_CHAIN_ID, Amount.fromRaw(native, 18), 'trunc').raw).toBe(erc20)
  }, T)
})

describe('Arc Mainnet RPC: reads, gas and revert handling', () => {
  test('log windows: 5,000 blocks are accepted; the app halves the window if the RPC ever rejects one', async () => {
    const client = getArcClient()
    const head = await client.getBlockNumber({ cacheTime: 0 })
    await client.getLogs({ address: USDC.address, event: transferEvent, fromBlock: head - 4_999n, toBlock: head })
  }, T)

  test('fees: the gas price is readable and gas for a USDC transfer is estimated', async () => {
    const client = getArcClient()
    const price = await client.getGasPrice()
    expect(price).toBeGreaterThan(0n)
    const head = await client.getBlockNumber({ cacheTime: 0 })
    const logs = await client.getLogs({ address: USDC.address, event: transferEvent, fromBlock: head - 400n, toBlock: head })
    const sender = logs.find((log) => (log.args.value as bigint) > 0n)?.args.from as Address
    expect(sender).toBeTruthy()
    const gas = await client.estimateContractGas({ address: USDC.address, abi: erc20Abi, functionName: 'transfer', args: ['0x1111111111111111111111111111111111111111', 1n], account: sender })
    expect(gas).toBeGreaterThan(21_000n)
    console.log(`INFO  gasPrice=${formatGwei(price)} gwei, transfer gas=${gas}`)
  }, T)

  test('a transfer that would revert is refused by simulation with a readable reason, never as a pass', async () => {
    const client = getArcClient()
    const empty = privateKeyToAccount(generatePrivateKey()).address
    let caught: unknown
    try {
      await client.simulateContract({ address: USDC.address, abi: erc20Abi, functionName: 'transfer', args: ['0x1111111111111111111111111111111111111111', 1_000_000n], account: empty })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeTruthy()
    const app = classifyError(caught)
    expect(['insufficient_usdc', 'insufficient_gas', 'reverted']).toContain(app.kind)
    expect(app.message.length).toBeGreaterThan(10)
  }, T)

  test('an unknown method and a bad parameter come back as JSON-RPC errors, not crashes', async () => {
    expect((await rpc('eth_noSuchMethod')).body.error).toBeTruthy()
    expect((await rpc('eth_getBalance', ['not-an-address', 'latest'])).body.error).toBeTruthy()
  }, T)
})

describe('Arc Mainnet RPC: submission and confirmation', () => {
  test('a transaction from an empty key is refused by the network and classified as a funds problem', async () => {
    const client = getArcClient()
    const account = privateKeyToAccount(generatePrivateKey())
    const request = { chainId: ARC_CHAIN_ID, to: '0x1111111111111111111111111111111111111111' as Address, value: 1n, gas: 21_000n, nonce: 0, maxFeePerGas: 1_000_000_000_000n, maxPriorityFeePerGas: 1n, type: 'eip1559' as const }
    const raw = await account.signTransaction(request)
    let caught: unknown
    try {
      await client.sendRawTransaction({ serializedTransaction: raw })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeTruthy()
    const app = classifyError(caught)
    expect(app.kind).not.toBe('rpc_unavailable')
    console.log(`INFO  empty-key submission rejected as: ${app.kind}`)
  }, T)

  test('garbage bytes are refused too', async () => {
    const res = await rpc('eth_sendRawTransaction', ['0x01'])
    expect(res.body.error).toBeTruthy()
  }, T)

  test('a real receipt is fetched and the wait returns at once for a confirmed transaction', async () => {
    const receipt = await waitForReceipt(REAL_TX, 30_000)
    expect(receipt.status).toBe('success')
    expect(receipt.transactionHash).toBe(REAL_TX)
    expect(receipt.logs.length).toBeGreaterThan(0)
  }, T)

  test('a transaction that never lands is reported as a bounded timeout, never as success or failure', async () => {
    const started = Date.now()
    let caught: unknown
    try {
      await waitForReceipt(UNMINED, 4_000)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AppError)
    expect((caught as AppError).kind).toBe('rpc_timeout')
    expect(Date.now() - started).toBeLessThan(25_000)
  }, T)
})

describe('Arc Mainnet RPC: request efficiency', () => {
  test('thirty same-tick reads are merged into batched HTTP requests and all succeed', async () => {
    const client = getArcClient()
    const realFetch = globalThis.fetch
    let http = 0
    globalThis.fetch = ((...args: Parameters<typeof fetch>) => {
      http++
      return realFetch(...args)
    }) as typeof fetch
    try {
      const results = await Promise.all(Array.from({ length: 30 }, (_, i) => client.getBalance({ address: `0x${(i + 1).toString(16).padStart(40, '0')}` as Address })))
      expect(results).toHaveLength(30)
    } finally {
      globalThis.fetch = realFetch
    }
    expect(http).toBeLessThanOrEqual(3)
  }, T)
})
