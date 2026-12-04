import { create } from 'zustand'

interface UiState {
  sidebarCollapsed: boolean
  accountDialogOpen: boolean
  loginDialogOpen: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  setAccountDialogOpen: (open: boolean) => void
  setLoginDialogOpen: (open: boolean) => void
}

export const useUi = create<UiState>((set) => ({
  sidebarCollapsed: false,
  accountDialogOpen: false,
  loginDialogOpen: false,
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setAccountDialogOpen: (accountDialogOpen) => set({ accountDialogOpen }),
  setLoginDialogOpen: (loginDialogOpen) => set({ loginDialogOpen })
}))
