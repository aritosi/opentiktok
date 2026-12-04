import * as React from 'react'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'

import { api, qk } from '@/lib/wb'

import { ToastProvider } from '@/components/ui'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failureCount, error) => {
        const code = (error as { code?: string }).code
        if (code && !['CLI_TIMEOUT', 'REQUEST_TIMEOUT', 'API_ERROR'].includes(code)) return false
        return failureCount < 1
      },
      refetchOnWindowFocus: false
    }
  }
})

export function Providers({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = React.useState<'system' | 'light' | 'dark'>('system')

  React.useEffect(() => {
    void api.settings.get().then((result) => {
      if (result.ok) setTheme(result.data.theme)
    })
  }, [])

  React.useEffect(() => {
    const onTheme = (event: Event): void => {
      const value = (event as CustomEvent<string>).detail
      if (value === 'system' || value === 'light' || value === 'dark') setTheme(value)
    }
    window.addEventListener('wb-theme', onTheme)
    return () => window.removeEventListener('wb-theme', onTheme)
  }, [])

  React.useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        const open = document.querySelector('[data-wb-modal-open="true"]')
        if (open) return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <CliStatusBridge />
      <SyncBridge />
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  )
}

function SyncBridge() {
  const queryClient = useQueryClient()
  React.useEffect(() => {
    return api.sync.onEvent((event) => {
      queryClient.setQueryData(qk.sync, event.status)
      if (event.state === 'running') return
      void queryClient.invalidateQueries({ queryKey: qk.dashboard })
      void queryClient.invalidateQueries({ queryKey: ['contents'] })
      void queryClient.invalidateQueries({ queryKey: qk.chatThreads })
    })
  }, [queryClient])
  return null
}

function CliStatusBridge() {
  const queryClient = useQueryClient()
  React.useEffect(() => {
    return api.cli.onStatusChange((status) => {
      queryClient.setQueryData(qk.bootstrap, (previous: unknown) => {
        if (!previous || typeof previous !== 'object') return previous
        return { ...(previous as Record<string, unknown>), cli: status }
      })
    })
  }, [queryClient])
  return null
}
