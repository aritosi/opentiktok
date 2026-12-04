import type { BrowserWindow } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'

import { AppError } from '../../shared/errors'

export function assertTrustedFrame(
  event: IpcMainInvokeEvent,
  window: BrowserWindow | null,
  devUrl: string | null
): void {
  if (!window || event.sender.id !== window.webContents.id) {
    throw new AppError('UNTRUSTED_FRAME', 'IPC 来源窗口不受信任')
  }
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame) {
    throw new AppError('UNTRUSTED_FRAME', 'IPC 来源不是主 frame')
  }
  const url = frame.url || ''
  if (devUrl) {
    if (!url.startsWith(devUrl)) throw new AppError('UNTRUSTED_FRAME', 'IPC 来源地址不受信任')
    return
  }
  if (!url.startsWith('file://') || !url.includes('/out/renderer/')) {
    throw new AppError('UNTRUSTED_FRAME', 'IPC 来源地址不受信任')
  }
}

const EXTERNAL_ALLOWED = [
  'open.douyin.com',
  'developer.open-douyin.com',
  'lf-aihub.douyinpic.com',
  'lf3-cdn-tos.draftstatic.com',
  'www.douyin.com'
]

export function assertExternalUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new AppError('INVALID_ARGUMENT', '链接格式不正确')
  }
  if (url.protocol !== 'https:') throw new AppError('INVALID_ARGUMENT', '只允许 https 链接')
  const allowed = EXTERNAL_ALLOWED.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
  )
  if (!allowed) throw new AppError('INVALID_ARGUMENT', '链接域名不在白名单内')
  return url
}
