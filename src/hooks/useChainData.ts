import { useQuery } from '@tanstack/react-query'
import { erc20Abi, type Address } from 'viem'
import { ARC_CHAIN_ID, USDC } from '@/chain'
import { getArcClient } from '@/lib/rpc'

const BALANCE_REFRESH_MS = 60_000

/** Wallet USDC (ERC-20 view, 6 decimals). On Arc this is the same pool that pays gas. */
export function useWalletUsdc(address: Address | undefined) {
  return useQuery({
    queryKey: ['arvexa', 'usdc-balance', ARC_CHAIN_ID, address],
    enabled: Boolean(address),
    refetchInterval: BALANCE_REFRESH_MS,
    // Coming back to the tab refreshes a balance that is more than 15 s old: one cheap read.
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    queryFn: () =>
      getArcClient().readContract({
        address: USDC.address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [address as Address],
      }),
  })
}
