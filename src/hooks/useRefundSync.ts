import { useQuery } from '@tanstack/react-query'
import type { Address } from 'viem'
import { ARC_CHAIN_ID } from '@/chain'
import { syncRefunds, useRefunds } from '@/lib/payments/refunds'

/**
 * Keeps pending refunds up to date with the chain. While any refund is waiting it reads its receipt every 10
 * seconds (reading only) and stops when none is waiting. It never sends or retries a transaction.
 */
export function useRefundSync(owner: Address | undefined) {
  const refunds = useRefunds(owner)
  const waiting = refunds.some((refund) => refund.state === 'pending')
  const query = useQuery({
    queryKey: ['arvexa', 'refund-sync', ARC_CHAIN_ID, owner],
    enabled: Boolean(owner) && waiting,
    queryFn: () => syncRefunds(owner as Address),
    refetchInterval: 10_000,
    staleTime: 5_000,
  })
  return { refunds, waiting, checkNow: () => void query.refetch(), isChecking: query.isFetching }
}
