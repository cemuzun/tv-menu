import { readFileSync } from 'node:fs'
import { Script, createContext } from 'node:vm'
import { describe, expect, test } from 'vitest'

describe('zero-touch morning start', () => {
  test('portrait rotates the packaged player and cover changes object-fit', () => {
    const css = readFileSync(new URL('../player/player.css', import.meta.url), 'utf8')
    const source = readFileSync(new URL('../player/player.js', import.meta.url), 'utf8')
    expect(css).toContain('body[data-orientation="portrait"]')
    expect(css).toContain('rotate(-90deg)')
    expect(css).toContain('body[data-fit="cover"] .slides img { object-fit: cover; }')
    expect(source).toContain("document.body.setAttribute('data-fit', manifest.screen && manifest.screen.fit === 'cover' ? 'cover' : 'contain')")
    const attrs: Record<string, string> = {}
    const stage = { innerHTML: '', querySelectorAll: () => [] }
    const sandbox = {
      console,
      URL,
      URLSearchParams,
      Promise,
      JSON,
      Intl,
      Number,
      String,
      Math,
      setInterval: () => 1,
      setTimeout: () => 1,
      clearInterval() {},
      clearTimeout() {},
      document: {
        body: { setAttribute(name: string, value: string) { attrs[name] = value }, appendChild() {}, querySelector: () => null },
        addEventListener() {},
        querySelectorAll: () => [],
        getElementById(id: string) {
          if (id === 'stage') return stage
          return { onclick: null, hidden: true, innerHTML: '', className: '', textContent: '' }
        },
      },
      localStorage: {
        getItem: (key: string) =>
          key === 'vitrin.device'
            ? JSON.stringify({
                serverUrl: 'https://vitrin.example',
                publicId: '4279',
                password: '1234',
                deviceToken: 'saved-device',
                manifestUrl: 'https://vitrin.example/api/player/manifest/4279',
              })
            : key === 'vitrin.manifest'
              ? JSON.stringify({
                  revision: 'saved',
                  screen: { name: 'TV', orientation: 'portrait', fit: 'cover', showQr: false, slideshowIntervalSec: 8 },
                  menu: { mode: 'IMAGES', images: [{ id: 'a', url: 'https://cdn.example/tall.jpg', sortOrder: 0 }], items: [] },
                })
              : null,
        setItem() {},
        removeItem() {},
      },
      location: { protocol: 'https:', origin: 'https://vitrin.example', search: '', href: 'https://vitrin.example/play/' },
      fetch: () => new Promise(() => undefined),
      indexedDB: undefined,
    }
    const context = createContext(sandbox)
    ;(sandbox as { window?: unknown; globalThis?: unknown }).window = sandbox
    ;(sandbox as { window?: unknown; globalThis?: unknown }).globalThis = sandbox
    new Script(source).runInContext(context)
    expect(attrs['data-orientation']).toBe('portrait')
    expect(attrs['data-fit']).toBe('cover')
    expect(stage.innerHTML).toContain('https://cdn.example/tall.jpg')
  })

  test('android boots into the menu and starts again after an update', () => {
    const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
    const receiver = readFileSync(new URL('../android/app/src/main/java/com/vitrin/menuboard/BootReceiver.kt', import.meta.url), 'utf8')
    expect(manifest).toContain('android.intent.category.HOME')
    expect(manifest).toContain('android.intent.category.LEANBACK_LAUNCHER')
    expect(manifest).toContain('android.intent.action.BOOT_COMPLETED')
    expect(manifest).toContain('android.intent.action.USER_UNLOCKED')
    expect(manifest).toContain('android.intent.action.MY_PACKAGE_REPLACED')
    expect(manifest).toContain('android.intent.action.QUICKBOOT_POWERON')
    expect(receiver).toContain('if (action == Intent.ACTION_LOCKED_BOOT_COMPLETED) return')
    expect(receiver).toContain('launchMenu')
  })

  test('samsung config stays resident and can prelaunch', () => {
    const config = readFileSync(new URL('../tizen/config.xml', import.meta.url), 'utf8')
    expect(config).toContain('background-support="disable"')
    expect(config).toContain('prelaunch.support')
  })

  test('a paired player paints the cached menu before asking the network', () => {
    const storage: Record<string, string> = {
      'vitrin.device': JSON.stringify({
        serverUrl: 'https://vitrin.example',
        publicId: '4279',
        password: '1234',
        deviceToken: 'saved-device',
        manifestUrl: 'https://vitrin.example/api/player/manifest/4279',
      }),
      'vitrin.manifest': JSON.stringify({
        revision: 'saved',
        removed: false,
        suspended: false,
        screen: { name: 'TV', orientation: 'landscape', showQr: true, slideshowIntervalSec: 8 },
        menu: {
          mode: 'IMAGES',
          name: 'Boards',
          images: [{ id: 'a', url: 'https://cdn.example/menu.jpg', sortOrder: 0 }],
          items: [],
        },
      }),
    }
    const stage = {
      innerHTML: '',
      querySelectorAll: () => [],
    }
    const body = {
      setAttribute() {},
      appendChild() {},
      querySelector: () => null,
    }
    let htmlBeforeNetwork = ''
    const fetches: string[] = []
    const sandbox = {
      console,
      URL,
      URLSearchParams,
      Promise,
      JSON,
      Intl,
      Number,
      String,
      Math,
      setInterval: () => 1,
      setTimeout: () => 1,
      clearInterval() {},
      clearTimeout() {},
      document: {
        body,
        addEventListener() {},
        querySelectorAll: () => [],
        getElementById(id: string) {
          if (id === 'stage') return stage
          if (id === 'awake-chip') return { onclick: null, className: '', textContent: '' }
          if (id === 'settings') return { hidden: true, innerHTML: '' }
          return { onclick: null, hidden: true, innerHTML: '', className: '', textContent: '' }
        },
      },
      localStorage: {
        getItem: (key: string) => storage[key] ?? null,
        setItem: (key: string, value: string) => {
          storage[key] = value
        },
        removeItem: (key: string) => {
          delete storage[key]
        },
      },
      location: { protocol: 'https:', origin: 'https://vitrin.example', search: '', href: 'https://vitrin.example/play/' },
      fetch: (url: string) => {
        if (!htmlBeforeNetwork) htmlBeforeNetwork = stage.innerHTML
        fetches.push(String(url))
        return new Promise(() => undefined)
      },
      indexedDB: undefined,
    }
    const context = createContext(sandbox)
    ;(sandbox as { window?: unknown; globalThis?: unknown }).window = sandbox
    ;(sandbox as { window?: unknown; globalThis?: unknown }).globalThis = sandbox
    const source = readFileSync(new URL('../player/player.js', import.meta.url), 'utf8')
    new Script(source).runInContext(context)
    expect(htmlBeforeNetwork).toContain('https://cdn.example/menu.jpg')
    expect(htmlBeforeNetwork).not.toContain('class="setup"')
    expect(htmlBeforeNetwork).not.toContain('live-qr')
    expect(fetches.some((url) => url.includes('/api/player/manifest/4279'))).toBe(true)
    expect(fetches.some((url) => url.includes('/api/player/bootstrap'))).toBe(false)
  })

  test('a show-code message overlays the pairing card without clearing the menu', () => {
    const storage: Record<string, string> = {
      'vitrin.device': JSON.stringify({
        serverUrl: 'https://vitrin.example',
        publicId: '4279',
        password: '2468',
        deviceToken: 'saved-device',
        editUrl: 'https://vitrin.example/tv/4279',
        qrSvg: '<svg data-testid="qr"></svg>',
        manifestUrl: 'https://vitrin.example/api/player/manifest/4279',
      }),
      'vitrin.manifest': JSON.stringify({
        revision: 'saved',
        screen: { name: 'TV', orientation: 'landscape', showQr: false },
        menu: { mode: 'IMAGES', images: [{ id: 'a', url: 'https://cdn.example/menu.jpg' }], items: [] },
      }),
    }
    const nodes: Array<{ id?: string; innerHTML: string; remove: () => void }> = []
    const stage = { innerHTML: '', querySelectorAll: () => [] }
    let socket: { onopen?: () => void; onmessage?: (event: { data: string }) => void } | null = null
    class Socket {
      constructor() {
        socket = this
      }
      close() {}
    }
    const body = {
      setAttribute() {},
      appendChild(node: { id?: string; innerHTML: string; remove: () => void }) {
        nodes.push(node)
      },
      querySelector: () => null,
    }
    const document = {
      body,
      addEventListener() {},
      querySelectorAll: () => [],
      getElementById(id: string) {
        if (id === 'stage') return stage
        if (id === 'pair-overlay') return nodes.find((node) => node.id === 'pair-overlay') ?? null
        if (id === 'pair-qr' || id === 'pair-dismiss') {
          return { insertAdjacentHTML() {}, onclick: null }
        }
        return { onclick: null, hidden: true, innerHTML: '', className: '', textContent: '' }
      },
      createElement() {
        const node = {
          id: '',
          className: '',
          innerHTML: '',
          remove() {
            const index = nodes.indexOf(node)
            if (index >= 0) nodes.splice(index, 1)
          },
        }
        return node
      },
    }
    const sandbox = {
      console,
      URL,
      URLSearchParams,
      Promise,
      JSON,
      Intl,
      Number,
      String,
      Math,
      WebSocket: Socket,
      setInterval: () => 1,
      setTimeout: () => 1,
      clearInterval() {},
      clearTimeout() {},
      document,
      localStorage: {
        getItem: (key: string) => storage[key] ?? null,
        setItem(key: string, value: string) {
          storage[key] = value
        },
        removeItem(key: string) {
          delete storage[key]
        },
      },
      location: { protocol: 'https:', origin: 'https://vitrin.example', search: '' },
      fetch: () => new Promise(() => undefined),
    }
    const context = createContext(sandbox)
    ;(sandbox as { window?: unknown; globalThis?: unknown }).window = sandbox
    ;(sandbox as { window?: unknown; globalThis?: unknown }).globalThis = sandbox
    new Script(readFileSync(new URL('../player/player.js', import.meta.url), 'utf8')).runInContext(context)
    expect(stage.innerHTML).toContain('https://cdn.example/menu.jpg')
    socket?.onmessage?.({ data: JSON.stringify({ type: 'showCode', seconds: 150 }) })
    const overlay = nodes.find((node) => node.id === 'pair-overlay')
    expect(overlay?.innerHTML).toContain('4279')
    expect(overlay?.innerHTML).toContain('2468')
    expect(stage.innerHTML).toContain('https://cdn.example/menu.jpg')
  })
})
