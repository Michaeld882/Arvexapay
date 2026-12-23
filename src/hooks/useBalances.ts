import type { Address } from 'viem'
import { useWalletUsdc } from '@/hooks/useChainData'

/**
 * Wallet USDC (ERC-20 view, 6 decimals). On Arc the native gas balance is the SAME pool as wallet USDC,
 * so it is never queried or added again. total is undefined until the read has succeeded.
 */
export function useBalances(address: Address | undefined) {
  const wallet = useWalletUsdc(address)
  const walletRaw = wallet.data

  return {
    wallet,
    walletRaw,
    total: walletRaw,
    isFetching: wallet.isFetching,
    isLoading: wallet.isPending,
    isError: wallet.isError,
    refetch: () => {
      void wallet.refetch()
    },
  }
}
