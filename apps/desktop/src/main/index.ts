import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, Menu, session, shell } from 'electron'

import { createContext } from './context'
import { registerIpc } from './ipc'
import { assertExternalUrl } from './security/ipc'

const isDev = !app.isPackaged
const devUrl = process.env.ELECTRON_RENDERER_URL ?? null

if (process.env.WB_USER_DATA) {
  app.setPath('userData', process.env.WB_USER_DATA)
}

let mainWindow: BrowserWindow | null = null

function getWindow(): BrowserWindow | null {
  return mainWindow
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1280,
    minHeight: 800,
    show: false,
    title: '抖音工作台',
    backgroundColor: '#f5f5f7',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: join(fileURLToPath(new URL('.', import.meta.url)), '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: isDev,
      spellcheck: false
    }
  })

  window.once('ready-to-show', () => window.show())

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    const current = window.webContents.getURL()
    if (url !== current) {
      event.preventDefault()
    }
  })
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())

  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(join(fileURLToPath(new URL('.', import.meta.url)), '../renderer/index.html'))
  }
  return window
}

function installSecurity(): void {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.webRequest.onHeadersReceived((details, callback) => {
    const csp = isDev
      ? [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https:",
          "media-src 'self' blob: https:",
          "font-src 'self' data:",
          "connect-src 'self' ws: http://localhost:* ws://localhost:*",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'"
        ].join('; ')
      : [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https:",
          "media-src 'self' blob: https:",
          "font-src 'self' data:",
          "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'"
        ].join('; ')
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      try {
        const target = assertExternalUrl(url)
        event.preventDefault()
        void shell.openExternal(target.toString())
      } catch {
        event.preventDefault()
      }
    })
  })
}

function installMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: '编辑',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: '视图',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    installSecurity()
    installMenu()
    const ctx = createContext(getWindow)
    mainWindow = createWindow()
    registerIpc(ctx, getWindow, devUrl)
    try {
      await ctx.cli.initialize()
    } catch (error) {
      ctx.logger.error({ module: 'cli', action: 'initialize' }, String(error))
    }
    ctx.logger.info({ module: 'app', action: 'ready' }, `应用启动 ${ctx.appVersion}`)
    ctx.automation.start()
    void ctx.sync.initialize()

    const cleanup = (): void => {
      try {
        const days = ctx.settings.get().rawRetentionDays
        const cleared = ctx.repos.maintenance.clearResponses(days)
        if (cleared > 0) {
          ctx.logger.info({ module: 'app', action: 'retention' }, `清理 ${cleared} 条过期原始响应`)
        }
      } catch (error) {
        ctx.logger.warn({ module: 'app', action: 'retention' }, String(error))
      }
    }
    setTimeout(cleanup, 30_000).unref()
    setInterval(cleanup, 6 * 3600 * 1000).unref()
    setInterval(() => {
      void ctx.cli.reprobe().catch((error) => {
        ctx.logger.warn({ module: 'cli', action: 'daily_probe' }, String(error))
      })
    }, 24 * 3600 * 1000).unref()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createWindow()
      }
    })
    app.on('before-quit', () => {
      ctx.automation.stop()
      ctx.gateway.shutdown()
      ctx.logger.close()
      ctx.db.close()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
