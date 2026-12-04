import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'"
].join('; ')

const injectProductionCsp = {
  name: 'wb-inject-production-csp',
  apply: 'build' as const,
  transformIndexHtml(html: string): string {
    return html.replace(
      '</head>',
      `    <meta http-equiv='Content-Security-Policy' content="${PRODUCTION_CSP}" />\n  </head>`
    )
  }
}

const alias = {
  '@shared': resolve('src/shared'),
  '@main': resolve('src/main')
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias },
    build: {
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        output: { format: 'cjs', entryFileNames: 'index.cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: {
      alias: {
        '@': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), tailwindcss(), injectProductionCsp],
    build: {
      rollupOptions: { input: resolve('src/renderer/index.html') }
    }
  }
})
