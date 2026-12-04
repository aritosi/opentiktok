import { useQuery } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'

export function useBootstrap() {
  return useQuery({
    queryKey: qk.bootstrap,
    queryFn: () => call(api.app.bootstrap()),
    staleTime: 10_000,
    refetchInterval: (query) => (query.state.data?.cli.probeState === 'pending' ? 1200 : false)
  })
}

export function useDashboard() {
  return useQuery({
    queryKey: qk.dashboard,
    queryFn: () => call(api.dashboard.get()),
    refetchInterval: 15_000,
    staleTime: 2_000,
    refetchOnMount: 'always'
  })
}
