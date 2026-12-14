import { readFileSync, rmSync } from 'node:fs'
import { createApp } from '../src/app.js'
import type { Config } from '../src/types.js'
import { openNodeDb } from '../src/db-node.js'
import { MemoryMedia } from '../src/media.js'
import { migrate } from '../src/migrate.js'
import { ANDROID_RELEASE } from '../src/release.js'
import { SCHEMA_SQL } from '../src/schema.js'
import { describe, expect, test } from 'vitest'

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    jwtSecret: 'test-secret-which-is-long-enough-for-hmac',
    superAdminEmail: 'cem@vitrin.local',
    superAdminPassword: 'super-secret-1',
    superAdminName: 'Cem',
    seedDemo: false,
    publicBaseUrl: 'http://tv.local',
    r2PublicBaseUrl: null,
    pollIntervalMs: 5000,
    heartbeatMs: 45000,
    cookieSecure: false,
    ...overrides,
  }
}

function makeApp(overrides: Partial<Config> = {}) {
  return createApp({
    db: openNodeDb(':memory:'),
    media: new MemoryMedia(),
    config: testConfig(overrides),
  })
}

async function login(app: ReturnType<typeof makeApp>, email: string, password: string): Promise<string> {
  const response = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  expect(response.status).toBe(200)
  const body = (await response.json()) as { token: string }
  return body.token
}

describe('vitrin api', () => {
  test('android release metadata matches the signed APK version', () => {
    const gradle = readFileSync(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8')
    expect(gradle).toContain(`versionCode = ${ANDROID_RELEASE.versionCode}`)
    expect(gradle).toContain(`versionName = "${ANDROID_RELEASE.versionName}"`)
  })

  test('apk shortcut redirects and the version endpoint matches the release', async () => {
    const app = makeApp()
    const apk = await app.request('/apk')
    expect(apk.status).toBe(302)
    expect(apk.headers.get('location')).toBe(ANDROID_RELEASE.apkDownloadUrl)
    const version = await app.request('/api/app/version')
    expect(version.status).toBe(200)
    const body = (await version.json()) as { versionCode: number; versionName: string; apkUrl: string; wgtUrl: string | null }
    expect(body.versionCode).toBe(ANDROID_RELEASE.versionCode)
    expect(body.versionName).toBe(ANDROID_RELEASE.versionName)
    expect(body.apkUrl).toBe('http://localhost/apk')
    expect(body.wgtUrl).toBeNull()
  })

  test('schema file matches the embedded SQL', () => {
    const file = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8')
    expect(file.trim()).toBe(SCHEMA_SQL.trim())
  })

  test('health and super admin login, password is not stored raw', async () => {
    const db = openNodeDb(':memory:')
    const app = createApp({ db, media: new MemoryMedia(), config: testConfig() })
    const health = await app.request('/api/health')
    expect(health.status).toBe(200)
    const token = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE email = ?', [
      'cem@vitrin.local',
    ])
    expect(row?.password_hash.includes('super-secret-1')).toBe(false)
    expect(row?.password_hash.startsWith('pbkdf2-sha256$')).toBe(true)
    const me = await app.request('/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
    const body = (await me.json()) as { user: { role: string } }
    expect(body.user.role).toBe('SUPER_ADMIN')
  })

  test('screen password edits a price and the TV manifest updates', async () => {
    const app = makeApp()
    const boot = await app.request('/api/player/bootstrap', { method: 'POST' })
    expect(boot.status).toBe(200)
    const created = (await boot.json()) as {
      publicId: string
      password: string
      deviceToken: string
      manifestUrl: string
      editUrl: string
      qrSvg: string
    }
    expect(created.publicId).toMatch(/^\d{4}$/)
    expect(created.password).toMatch(/^\d{4}$/)
    expect(created.password).not.toBe(created.publicId)
    expect(created.editUrl).toBe(`http://tv.local/tv/${created.publicId}`)
    expect(created.qrSvg).toContain('<svg')
    const qr = await app.request(`/api/player/qr.svg?publicId=${created.publicId}`)
    expect(qr.status).toBe(200)
    expect(qr.headers.get('content-type')).toContain('image/svg+xml')

    const screenLogin = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: created.publicId.toLowerCase(), password: created.password }),
    })
    expect(screenLogin.status).toBe(200)
    const session = (await screenLogin.json()) as { token: string; screen: { menuId: string } }
    const auth = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' }

    const added = await app.request(`/api/menus/${session.screen.menuId}/items`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ category: 'Kahveler', name: 'Latte', price: '95,00' }),
    })
    expect(added.status).toBe(201)
    const item = (await added.json()) as { item: { id: string; priceCents: number } }
    expect(item.item.priceCents).toBe(9500)

    const manifest1 = await (await app.request(new URL(created.manifestUrl).pathname)).json() as {
      revision: string
      menu: { items: Array<{ name: string; priceCents: number }> }
    }
    expect(manifest1.menu.items[0]?.name).toBe('Latte')
    expect(manifest1.menu.items[0]?.priceCents).toBe(9500)

    const patched = await app.request(`/api/menus/${session.screen.menuId}/items/${item.item.id}`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ price: 110 }),
    })
    expect(patched.status).toBe(200)
    const manifest2 = await (await app.request(new URL(created.manifestUrl).pathname)).json() as {
      revision: string
      menu: { items: Array<{ priceCents: number }> }
    }
    expect(manifest2.menu.items[0]?.priceCents).toBe(11000)
    expect(manifest2.revision).not.toBe(manifest1.revision)

    const beat = await app.request('/api/player/heartbeat', {
      method: 'POST',
      headers: { authorization: `Device ${created.deviceToken}` },
    })
    expect(beat.status).toBe(200)
    const wrong = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: created.publicId, password: 'WRONG-PASS' }),
    })
    expect(wrong.status).toBe(401)
  })

  test('businesses are isolated and a subscription pause clears the TV menu', async () => {
    const app = makeApp()
    const superToken = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const signup = async (email: string, businessName: string) => {
      const response = await app.request('/api/auth/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'password1', name: 'Owner', businessName }),
      })
      expect(response.status).toBe(200)
      return (await response.json()) as { token: string }
    }
    const cafeA = await signup('a@cafe.test', 'Kafe A')
    const cafeB = await signup('b@cafe.test', 'Kafe B')

    const createdA = await app.request('/api/menus', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafeA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Gizli menü' }),
    })
    expect(createdA.status).toBe(201)
    const menuA = (await createdA.json()) as { menu: { id: string } }

    const peek = await app.request(`/api/menus/${menuA.menu.id}`, {
      headers: { authorization: `Bearer ${cafeB.token}` },
    })
    expect(peek.status).toBe(404)

    const boot = await app.request('/api/player/bootstrap', { method: 'POST' })
    const screen = (await boot.json()) as { publicId: string; password: string; manifestUrl: string }
    const branchA = await app.request('/api/branches', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafeA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Kadıköy', address: 'Moda' }),
    })
    expect(branchA.status).toBe(201)
    const branch = (await branchA.json()) as { branch: { id: string } }
    const claimA = await app.request('/api/screens/claim', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafeA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: screen.publicId, password: screen.password, name: 'Salon', branchId: branch.branch.id }),
    })
    expect(claimA.status).toBe(200)
    const claimB = await app.request('/api/screens/claim', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafeB.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: screen.publicId, password: screen.password }),
    })
    expect(claimB.status).toBe(409)

    const listB = await app.request('/api/screens', { headers: { authorization: `Bearer ${cafeB.token}` } })
    const listed = (await listB.json()) as { screens: Array<{ publicId: string }> }
    expect(listed.screens.some((row) => row.publicId === screen.publicId)).toBe(false)

    const businesses = await app.request('/api/businesses', {
      headers: { authorization: `Bearer ${superToken}` },
    })
    const all = (await businesses.json()) as { businesses: Array<{ id: string; name: string; active: boolean }> }
    const businessA = all.businesses.find((row) => row.name === 'Kafe A')
    expect(businessA?.active).toBe(true)
    if (!businessA) throw new Error('missing business')

    const paused = await app.request(`/api/businesses/${businessA.id}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${superToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ active: false }),
    })
    expect(paused.status).toBe(200)
    const manifest = (await (await app.request(new URL(screen.manifestUrl).pathname)).json()) as {
      suspended: boolean
      menu: unknown
    }
    expect(manifest.suspended).toBe(true)
    expect(manifest.menu).toBeNull()

    const denied = await app.request('/api/businesses', { headers: { authorization: `Bearer ${cafeA.token}` } })
    expect(denied.status).toBe(403)
  })

  test('image upload is published to the screen and a foreign screen cannot change it', async () => {
    const app = makeApp()
    const boot = await (await app.request('/api/player/bootstrap', { method: 'POST' })).json() as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const other = await (await app.request('/api/player/bootstrap', { method: 'POST' })).json() as {
      password: string
      publicId: string
    }
    const session = (await (
      await app.request('/api/screen-auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publicId: boot.publicId, password: boot.password }),
      })
    ).json()) as { token: string; screen: { menuId: string; id: string } }
    const otherSession = (await (
      await app.request('/api/screen-auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ publicId: other.publicId, password: other.password }),
      })
    ).json()) as { token: string }

    const form = new FormData()
    form.set('file', new File([PNG], 'dot.png', { type: 'image/png' }))
    const uploaded = await app.request(`/api/menus/${session.screen.menuId}/images`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session.token}` },
      body: form,
    })
    expect(uploaded.status).toBe(201)
    const saved = (await uploaded.json()) as { image: { id: string; url: string } }
    const image = await app.request(new URL(saved.image.url).pathname)
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/png')

    const switched = await app.request(`/api/menus/${session.screen.menuId}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'IMAGES' }),
    })
    expect(switched.status).toBe(200)
    const placed = await app.request(`/api/menus/${session.screen.menuId}/placements`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ pages: [{ imageId: saved.image.id, screenIds: [session.screen.id] }] }),
    })
    expect(placed.status).toBe(200)
    const paced = await app.request(`/api/screens/${session.screen.id}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ slideshowIntervalSec: 8 }),
    })
    expect(paced.status).toBe(200)
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      screen: { slideshowIntervalSec: number; showQr: boolean }
      menu: { mode: string; images: Array<{ url: string }>; slideshowIntervalSec: number }
    }
    expect(manifest.menu.mode).toBe('IMAGES')
    expect(manifest.screen.slideshowIntervalSec).toBe(8)
    expect(manifest.menu.slideshowIntervalSec).toBe(8)
    expect(manifest.menu.images).toHaveLength(1)

    const blocked = await app.request(`/api/menus/${session.screen.menuId}/items`, {
      method: 'POST',
      headers: { authorization: `Bearer ${otherSession.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nope', price: 1 }),
    })
    expect(blocked.status).toBe(404)
  })

  test('a screen locks after five wrong passwords and a branch groups its screens', async () => {
    const app = makeApp()
    const owner = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'sube@cafe.test', password: 'password1', name: 'Owner', businessName: 'Burger 61' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const created = await app.request('/api/branches', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Kadıköy' }),
    })
    const branch = (await created.json()) as { branch: { id: string } }
    const other = await app.request('/api/branches', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Beşiktaş', address: 'Barbaros' }),
    })
    const second = (await other.json()) as { branch: { id: string } }
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const wrongPassword = boot.password === '0000' ? '1111' : '0000'
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await app.request('/api/screen-auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
        body: JSON.stringify({ publicId: boot.publicId, password: wrongPassword }),
      })
      expect(wrong.status).toBe(401)
    }
    const locked = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password }),
    })
    expect(locked.status).toBe(429)
    expect(((await locked.json()) as { code: string }).code).toBe('LOCKED')

    const fresh = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
    }
    const claim = await app.request('/api/screens/claim', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.20' },
      body: JSON.stringify({ publicId: fresh.publicId, password: fresh.password, name: 'Kasa üstü', branchId: branch.branch.id }),
    })
    expect(claim.status).toBe(200)
    const screen = (await claim.json()) as { screen: { id: string; name: string; branchId: string } }
    expect(screen.screen.name).toBe('Kasa üstü')
    const moved = await app.request(`/api/screens/${screen.screen.id}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ branchId: second.branch.id }),
    })
    expect(moved.status).toBe(200)
    const menu = await app.request('/api/menus', {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ortak', mode: 'IMAGES' }),
    })
    const menuId = ((await menu.json()) as { menu: { id: string } }).menu.id
    const bulk = await app.request(`/api/branches/${second.branch.id}/assign`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ menuId }),
    })
    expect(bulk.status).toBe(200)
    const listed = (await (
      await app.request('/api/branches', { headers: { authorization: `Bearer ${cafe.token}` } })
    ).json()) as { branches: Array<{ name: string; screenCount: number }> }
    expect(listed.branches.find((row) => row.name === 'Beşiktaş')?.screenCount).toBe(1)
    const blocked = await app.request(`/api/branches/${second.branch.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${cafe.token}` },
    })
    expect(blocked.status).toBe(409)
    expect(owner).toBeTruthy()
  })

  test('each uploaded page can be shown on a different screen', async () => {
    const app = makeApp()
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'pages@cafe.test', password: 'password1', name: 'Owner', businessName: 'Pages' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const ownerHeaders = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ name: 'Salon' }),
      })
    ).json()) as { branch: { id: string } }
    const boot = async () =>
      (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
        publicId: string
        password: string
        manifestUrl: string
      }
    const first = await boot()
    const second = await boot()
    const claim = async (screen: { publicId: string; password: string }, name: string) => {
      const response = await app.request('/api/screens/claim', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ publicId: screen.publicId, password: screen.password, name, branchId: branch.branch.id }),
      })
      expect(response.status).toBe(200)
      return ((await response.json()) as { screen: { id: string } }).screen.id
    }
    const screenA = await claim(first, 'TV1')
    const screenB = await claim(second, 'TV2')
    const menu = (await (
      await app.request('/api/menus', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ name: 'PDF', mode: 'IMAGES' }),
      })
    ).json()) as { menu: { id: string } }
    const upload = async (name: string) => {
      const form = new FormData()
      form.set('file', new File([PNG], name, { type: 'image/png' }))
      const response = await app.request(`/api/menus/${menu.menu.id}/images`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cafe.token}` },
        body: form,
      })
      expect(response.status).toBe(201)
      return ((await response.json()) as { image: { id: string } }).image.id
    }
    const pageOne = await upload('one.png')
    const pageTwo = await upload('two.png')
    const saved = await app.request(`/api/menus/${menu.menu.id}/placements`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        branchId: branch.branch.id,
        pages: [
          { imageId: pageOne, screenIds: [screenA] },
          { imageId: pageTwo, screenIds: [screenB] },
        ],
      }),
    })
    expect(saved.status).toBe(200)
    const manifestA = (await (await app.request(new URL(first.manifestUrl).pathname)).json()) as {
      menu: { images: Array<{ id: string }> }
    }
    const manifestB = (await (await app.request(new URL(second.manifestUrl).pathname)).json()) as {
      menu: { images: Array<{ id: string }> }
    }
    expect(manifestA.menu.images.map((image) => image.id)).toEqual([pageOne])
    expect(manifestB.menu.images.map((image) => image.id)).toEqual([pageTwo])
    const detail = (await (await app.request(`/api/menus/${menu.menu.id}`, { headers: ownerHeaders })).json()) as {
      screens: Array<{ id: string; branchName: string | null }>
    }
    expect(detail.screens.map((row) => row.branchName)).toEqual(['Salon', 'Salon'])
    const menuList = (await (await app.request('/api/menus', { headers: ownerHeaders })).json()) as { menus: Array<{ name: string }> }
    expect(menuList.menus.map((row) => row.name)).toContain('PDF')

    const superToken = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const denied = await app.request('/api/branches', { headers: { authorization: `Bearer ${superToken}` } })
    expect(denied.status).toBe(400)
    expect(((await denied.json()) as { code: string }).code).toBe('BUSINESS_REQUIRED')
    const mine = await app.request('/api/auth/me', { headers: { authorization: `Bearer ${cafe.token}` } })
    const owner = (await mine.json()) as { user: { businessId: string } }
    const listed = await app.request(`/api/branches?businessId=${owner.user.businessId}`, {
      headers: { authorization: `Bearer ${superToken}` },
    })
    expect(listed.status).toBe(200)
    const listedBody = (await listed.json()) as { branches: Array<{ id: string }> }
    expect(listedBody.branches.map((row) => row.id)).toContain(branch.branch.id)
    const menus = await app.request(`/api/menus?businessId=${owner.user.businessId}`, {
      headers: { authorization: `Bearer ${superToken}` },
    })
    expect(menus.status).toBe(200)
    const menuBody = (await menus.json()) as { menus: Array<{ id: string; name: string }> }
    expect(menuBody.menus.map((row) => row.id)).toContain(menu.menu.id)
    const users = await app.request(`/api/businesses/${owner.user.businessId}/users`, {
      headers: { authorization: `Bearer ${superToken}` },
    })
    expect(users.status).toBe(200)
    const userBody = (await users.json()) as { users: Array<{ email: string; role: string }> }
    expect(userBody.users.some((row) => row.role === 'OWNER' && row.email === 'pages@cafe.test')).toBe(true)
  })

  test('a changed password survives the next startup seed', async () => {
    const file = `/tmp/vitrin-seed-${crypto.randomUUID()}.sqlite`
    try {
      const db = openNodeDb(file)
      const config = testConfig()
      const app = createApp({ db, media: new MemoryMedia(), config })
      await app.request('/api/health')
      const token = await login(app, 'cem@vitrin.local', 'super-secret-1')
      const changed = await app.request('/api/auth/password', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'super-secret-1', newPassword: 'new-secret-2' }),
      })
      expect(changed.status).toBe(200)
      const restarted = createApp({ db, media: new MemoryMedia(), config })
      await restarted.request('/api/health')
      const oldLogin = await restarted.request('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'cem@vitrin.local', password: 'super-secret-1' }),
      })
      expect(oldLogin.status).toBe(401)
      await login(restarted, 'cem@vitrin.local', 'new-secret-2')
    } finally {
      rmSync(file, { force: true })
      rmSync(`${file}-shm`, { force: true })
      rmSync(`${file}-wal`, { force: true })
    }
  })

  test('screen password can be changed and a deleted screen tells the TV to pair again', async () => {
    const notes: string[] = []
    const app = createApp({
      db: openNodeDb(':memory:'),
      media: new MemoryMedia(),
      config: testConfig(),
      notify: async (publicId) => {
        notes.push(publicId)
      },
    })
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const screenLogin = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password }),
    })
    const screenSession = (await screenLogin.json()) as { token: string }
    const changed = await app.request('/api/screen-auth/password', {
      method: 'POST',
      headers: { authorization: `Bearer ${screenSession.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword: boot.password, newPassword: '2468' }),
    })
    expect(changed.status).toBe(200)
    const oldScreen = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password }),
    })
    expect(oldScreen.status).toBe(401)
    const freshScreen = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: '2468' }),
    })
    expect(freshScreen.status).toBe(200)

    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@burger61.test', password: 'password1', name: 'Owner', businessName: 'Burger 61' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const ownerHeaders = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers: ownerHeaders, body: JSON.stringify({ name: 'Kadıköy' }) })
    ).json()) as { branch: { id: string } }
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ publicId: boot.publicId, password: '2468', name: 'TV', branchId: branch.branch.id }),
    })
    expect(claimed.status).toBe(200)
    const screen = ((await claimed.json()) as { screen: { id: string } }).screen
    const superToken = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const menus = await app.request(`/api/menus?businessId=${((await (await app.request('/api/auth/me', { headers: { authorization: `Bearer ${cafe.token}` } })).json()) as { user: { businessId: string } }).user.businessId}`, {
      headers: { authorization: `Bearer ${superToken}` },
    })
    expect(menus.status).toBe(200)
    expect(((await menus.json()) as { menus: Array<{ name: string }> }).menus.length).toBeGreaterThan(0)
    notes.length = 0
    const removed = await app.request(`/api/screens/${screen.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${superToken}` },
    })
    expect(removed.status).toBe(200)
    expect(notes).toEqual([boot.publicId])
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as { removed: boolean; screen: null }
    expect(manifest.removed).toBe(true)
    expect(manifest.screen).toBeNull()
    const gone = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: '2468' }),
    })
    expect(gone.status).toBe(401)
  })

  test('super admin can assign an unpaired screen to a business', async () => {
    const app = makeApp()
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as { publicId: string }
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@pages.test', password: 'password1', name: 'Owner', businessName: 'Burger 61' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const branch = (await (
      await app.request('/api/branches', {
        method: 'POST',
        headers: { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Salon' }),
      })
    ).json()) as { branch: { id: string } }
    const superToken = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const listed = (await (
      await app.request('/api/admin/screens', { headers: { authorization: `Bearer ${superToken}` } })
    ).json()) as { screens: Array<{ id: string; publicId: string; businessId: string | null }> }
    const screen = listed.screens.find((row) => row.publicId === boot.publicId)
    expect(screen?.businessId).toBeNull()
    const me = (await (await app.request('/api/auth/me', { headers: { authorization: `Bearer ${cafe.token}` } })).json()) as {
      user: { businessId: string }
    }
    const assigned = await app.request(`/api/admin/screens/${screen?.id}/assign`, {
      method: 'POST',
      headers: { authorization: `Bearer ${superToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ businessId: me.user.businessId, branchId: branch.branch.id }),
    })
    expect(assigned.status).toBe(200)
    const body = (await assigned.json()) as { screen: { businessId: string; branchId: string } }
    expect(body.screen.businessId).toBe(me.user.businessId)
    expect(body.screen.branchId).toBe(branch.branch.id)
  })

  test('a screen page order and password stay on that screen', async () => {
    const app = makeApp()
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'order@cafe.test', password: 'password1', name: 'Owner', businessName: 'Order' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Salon' }) })
    ).json()) as { branch: { id: string } }
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password, name: 'TV1', branchId: branch.branch.id }),
    })
    const screen = ((await claimed.json()) as { screen: { id: string } }).screen
    const menu = (await (
      await app.request('/api/menus', { method: 'POST', headers, body: JSON.stringify({ name: 'Boards', mode: 'IMAGES' }) })
    ).json()) as { menu: { id: string } }
    const upload = async (name: string) => {
      const form = new FormData()
      form.set('file', new File([PNG], name, { type: 'image/png' }))
      const response = await app.request(`/api/menus/${menu.menu.id}/images`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cafe.token}` },
        body: form,
      })
      return ((await response.json()) as { image: { id: string } }).image.id
    }
    const first = await upload('a.png')
    const second = await upload('b.png')
    const placed = await app.request(`/api/menus/${menu.menu.id}/placements`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        branchId: branch.branch.id,
        pages: [
          { imageId: first, screenIds: [screen.id] },
          { imageId: second, screenIds: [screen.id] },
        ],
      }),
    })
    expect(placed.status).toBe(200)
    const ordered = await app.request(`/api/screens/${screen.id}/pages/order`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ids: [second, first] }),
    })
    expect(ordered.status).toBe(200)
    const pages = (await (await app.request(`/api/screens/${screen.id}/pages`, { headers })).json()) as {
      pages: Array<{ id: string }>
    }
    expect(pages.pages.map((page) => page.id)).toEqual([second, first])
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      menu: { images: Array<{ id: string }> }
    }
    expect(manifest.menu.images.map((image) => image.id)).toEqual([second, first])
    const secret = await app.request(`/api/screens/${screen.id}/password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ password: '1357' }),
    })
    expect(secret.status).toBe(200)
    const oldLogin = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password }),
    })
    expect(oldLogin.status).toBe(401)
    const nextLogin = await app.request('/api/screen-auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicId: boot.publicId, password: '1357' }),
    })
    expect(nextLogin.status).toBe(200)
  })

  test('deleting a menu clears its pages and updates the TV', async () => {
    const notes: string[] = []
    const app = createApp({
      db: openNodeDb(':memory:'),
      media: new MemoryMedia(),
      config: testConfig(),
      notify: async (publicId) => {
        notes.push(publicId)
      },
    })
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'drop@cafe.test', password: 'password1', name: 'Owner', businessName: 'Drop' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Salon' }) })
    ).json()) as { branch: { id: string } }
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password, name: 'TV1', branchId: branch.branch.id }),
    })
    const screen = ((await claimed.json()) as { screen: { id: string; menuId: string } }).screen
    const form = new FormData()
    form.set('file', new File([PNG], 'page.png', { type: 'image/png' }))
    const uploaded = await app.request(`/api/menus/${screen.menuId}/images`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cafe.token}` },
      body: form,
    })
    const imageId = ((await uploaded.json()) as { image: { id: string } }).image.id
    await app.request(`/api/menus/${screen.menuId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ mode: 'IMAGES' }),
    })
    await app.request(`/api/menus/${screen.menuId}/placements`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ pages: [{ imageId, screenIds: [screen.id] }] }),
    })
    notes.length = 0
    const removed = await app.request(`/api/menus/${screen.menuId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${cafe.token}` },
    })
    expect(removed.status).toBe(200)
    expect(notes).toContain(boot.publicId)
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as { menu: unknown }
    expect(manifest.menu).toBeNull()
    const gone = await app.request(`/api/menus/${screen.menuId}`, { headers: { authorization: `Bearer ${cafe.token}` } })
    expect(gone.status).toBe(404)
  })

  test('a branch assignment fills every screen and a password reset cannot touch the super admin', async () => {
    const app = makeApp()
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@show.test', password: 'password1', name: 'Owner', businessName: 'Show' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Herlev' }) })
    ).json()) as { branch: { id: string } }
    const boot = async (name: string) => {
      const created = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
        publicId: string
        password: string
        manifestUrl: string
      }
      const claimed = await app.request('/api/screens/claim', {
        method: 'POST',
        headers,
        body: JSON.stringify({ publicId: created.publicId, password: created.password, name, branchId: branch.branch.id }),
      })
      const screen = ((await claimed.json()) as { screen: { id: string } }).screen
      return { ...created, id: screen.id }
    }
    const first = await boot('TV1')
    const second = await boot('TV2')
    const menu = (await (
      await app.request('/api/menus', { method: 'POST', headers, body: JSON.stringify({ name: 'Boards', mode: 'IMAGES' }) })
    ).json()) as { menu: { id: string } }
    const form = new FormData()
    form.set('file', new File([PNG], 'one.png', { type: 'image/png' }))
    const image = ((await (
      await app.request(`/api/menus/${menu.menu.id}/images`, { method: 'POST', headers: { authorization: `Bearer ${cafe.token}` }, body: form })
    ).json()) as { image: { id: string } }).image
    const assigned = await app.request(`/api/branches/${branch.branch.id}/assign`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ menuId: menu.menu.id }),
    })
    expect(assigned.status).toBe(200)
    const assignedBody = (await assigned.json()) as { updated: number; screens: Array<{ pageCount: number }> }
    expect(assignedBody.updated).toBe(2)
    expect(assignedBody.screens.every((row) => row.pageCount === 1)).toBe(true)
    const narrowed = await app.request(`/api/screens/${first.id}/show`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ menuId: menu.menu.id, imageIds: [], slideshowIntervalSec: 12 }),
    })
    expect(narrowed.status).toBe(200)
    const manifest = (await (await app.request(new URL(first.manifestUrl).pathname)).json()) as {
      menu: { images: unknown[]; slideshowIntervalSec: number }
    }
    expect(manifest.menu.images).toHaveLength(0)
    expect(manifest.menu.slideshowIntervalSec).toBe(10)
    const other = (await (await app.request(new URL(second.manifestUrl).pathname)).json()) as { menu: { images: Array<{ id: string }> } }
    expect(other.menu.images.map((row) => row.id)).toEqual([image.id])

    const superToken = await login(app, 'cem@vitrin.local', 'super-secret-1')
    const me = (await (await app.request('/api/auth/me', { headers })).json()) as { user: { id: string; businessId: string } }
    const reset = await app.request(`/api/users/${me.user.id}/password`, {
      method: 'POST',
      headers: { authorization: `Bearer ${superToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'password2' }),
    })
    expect(reset.status).toBe(200)
    expect(JSON.stringify(await reset.json())).not.toContain('password_hash')
    const oldOwner = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@show.test', password: 'password1' }),
    })
    expect(oldOwner.status).toBe(401)
    const superUser = (await (await app.request('/api/auth/me', { headers: { authorization: `Bearer ${superToken}` } })).json()) as {
      user: { id: string }
    }
    const blocked = await app.request(`/api/users/${superUser.user.id}/password`, {
      method: 'POST',
      headers: { authorization: `Bearer ${superToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'password2' }),
    })
    expect(blocked.status).toBe(403)
    const renamed = await app.request(`/api/users/${me.user.id}`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${superToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner2@show.test' }),
    })
    expect(renamed.status).toBe(200)
    const listed = (await (
      await app.request('/api/businesses', { headers: { authorization: `Bearer ${superToken}` } })
    ).json()) as { businesses: Array<{ name: string; screenCount: number; ownerEmail: string | null }> }
    const show = listed.businesses.find((row) => row.name === 'Show')
    expect(show?.screenCount).toBe(2)
    expect(show?.ownerEmail).toBe('owner2@show.test')
  })

  test('one existing image stays fixed and a screen can play pages from two menus', async () => {
    const db = openNodeDb(':memory:')
    for (const statement of SCHEMA_SQL.split(';').map((part) => part.trim()).filter((part) => part.length > 0)) {
      await db.exec(statement.endsWith(';') ? statement : `${statement};`)
    }
    const now = new Date().toISOString()
    await db.run(
      `INSERT INTO menus (id, business_id, name, mode, slideshow_interval_sec, title, currency, accent_color, background_color, text_color, show_qr, updated_at, created_at)
       VALUES ('menu-1', NULL, 'Boards', 'IMAGES', 10, '', 'TRY', '#e07a4c', '#141210', '#f4efe6', 0, ?, ?)`,
      [now, now],
    )
    await db.run(
      `INSERT INTO menu_images (id, menu_id, storage_key, mime_type, sort_order, created_at) VALUES ('img-1', 'menu-1', 'media/a.png', 'image/png', 0, ?)`,
      [now],
    )
    await db.run(
      `INSERT INTO screens (id, public_id, password_hash, device_token_hash, business_id, name, menu_id, orientation, last_seen_at, updated_at, created_at)
       VALUES ('screen-1', '0001', 'hash', 'device-fixed', NULL, 'TV', 'menu-1', 'landscape', NULL, ?, ?)`,
      [now, now],
    )
    await migrate(db)
    const linked = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM screen_images WHERE screen_id = ?', ['screen-1'])
    expect(linked?.count).toBe(1)
    await db.run(
      `INSERT INTO menu_images (id, menu_id, storage_key, mime_type, sort_order, created_at) VALUES ('img-2', 'menu-1', 'media/b.png', 'image/png', 1, ?)`,
      [now],
    )
    await migrate(db)
    const still = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM screen_images WHERE screen_id = ?', ['screen-1'])
    expect(still?.count).toBe(1)

    const app = createApp({ db, media: new MemoryMedia(), config: testConfig() })
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'two@cafe.test', password: 'password1', name: 'Owner', businessName: 'Two' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Salon' }) })
    ).json()) as { branch: { id: string } }
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password, name: 'Ekran 2', branchId: branch.branch.id }),
    })
    const screen = ((await claimed.json()) as { screen: { id: string } }).screen
    const makeMenu = async (name: string) => {
      const created = (await (
        await app.request('/api/menus', { method: 'POST', headers, body: JSON.stringify({ name, mode: 'IMAGES' }) })
      ).json()) as { menu: { id: string } }
      const form = new FormData()
      form.set('file', new File([PNG], `${name}.png`, { type: 'image/png' }))
      const uploaded = (await (
        await app.request(`/api/menus/${created.menu.id}/images`, {
          method: 'POST',
          headers: { authorization: `Bearer ${cafe.token}` },
          body: form,
        })
      ).json()) as { image: { id: string } }
      return uploaded.image.id
    }
    const pageA = await makeMenu('Kahve')
    const pageB = await makeMenu('Tatlı')
    const shown = await app.request(`/api/screens/${screen.id}/show`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ imageIds: [pageB, pageA], slideshowIntervalSec: 15 }),
    })
    expect(shown.status).toBe(200)
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      menu: { mode: string; images: Array<{ id: string }>; slideshowIntervalSec: number }
      screen: { slideshowIntervalSec: number }
    }
    expect(manifest.menu.mode).toBe('IMAGES')
    expect(manifest.menu.images.map((image) => image.id)).toEqual([pageB, pageA])
    expect(manifest.screen.slideshowIntervalSec).toBe(15)
    const fixed = await app.request(`/api/screens/${screen.id}/show`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ imageIds: [pageA], slideshowIntervalSec: 3 }),
    })
    expect(fixed.status).toBe(200)
    const single = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      menu: { images: unknown[] }
      screen: { slideshowIntervalSec: number }
    }
    expect(single.menu.images).toHaveLength(1)
    expect(single.screen.slideshowIntervalSec).not.toBe(3)
  })

  test('publishing notifies the screen hub', async () => {
    const notes: string[] = []
    const app = createApp({
      db: openNodeDb(':memory:'),
      media: new MemoryMedia(),
      config: testConfig(),
      notify: async (publicId) => {
        notes.push(publicId)
      },
    })
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as { publicId: string }
    expect(notes).toEqual([boot.publicId])
  })

  test('showing the screen code pushes a temporary overlay command', async () => {
    const notes: Array<{ id: string; command?: { type: string; seconds?: number } }> = []
    const app = createApp({
      db: openNodeDb(':memory:'),
      media: new MemoryMedia(),
      config: testConfig(),
      notify: async (publicId, command) => {
        notes.push({ id: publicId, command })
      },
    })
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'code@cafe.test', password: 'password1', name: 'Owner', businessName: 'Code' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Salon' }) })
    ).json()) as { branch: { id: string } }
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
    }
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password, name: 'TV', branchId: branch.branch.id }),
    })
    const screen = ((await claimed.json()) as { screen: { id: string } }).screen
    const shown = await app.request(`/api/screens/${screen.id}/show-code`, { method: 'POST', headers })
    expect(shown.status).toBe(200)
    const body = (await shown.json()) as { seconds: number }
    expect(body.seconds).toBe(150)
    expect(notes.some((note) => note.id === boot.publicId && note.command?.type === 'showCode' && note.command.seconds === 150)).toBe(true)
    const deleted = await app.request(`/api/screens/${screen.id}`, { method: 'DELETE', headers })
    expect(deleted.status).toBe(200)
  })

  test('fit is additive and portrait cover is published with list thumbnails', async () => {
    const sql = readFileSync(new URL('../migrations/0003_screen_fit.sql', import.meta.url), 'utf8')
    expect(sql).toContain("ADD COLUMN fit TEXT NOT NULL DEFAULT 'contain'")
    expect(sql.toLowerCase()).not.toMatch(/\b(drop|delete|update)\b/)

    const db = openNodeDb(':memory:')
    for (const statement of SCHEMA_SQL.split(';').map((part) => part.trim()).filter((part) => part.length > 0)) {
      await db.exec(statement.endsWith(';') ? statement : `${statement};`)
    }
    const now = new Date().toISOString()
    await db.run(
      `INSERT INTO users (id, email, password_hash, name, role, business_id, created_at)
       VALUES ('user-keep', 'keep@cafe.test', 'hash', 'Keep', 'OWNER', NULL, ?)`,
      [now],
    )
    await db.run(
      `INSERT INTO screens (id, public_id, password_hash, device_token_hash, business_id, name, menu_id, orientation, last_seen_at, updated_at, created_at)
       VALUES ('screen-keep', '1111', 'hash', 'device-keep', NULL, 'TV', NULL, 'landscape', NULL, ?, ?)`,
      [now, now],
    )
    await migrate(db)
    await migrate(db)
    const kept = await db.get<{ email: string }>('SELECT email FROM users WHERE id = ?', ['user-keep'])
    expect(kept?.email).toBe('keep@cafe.test')
    const stored = await db.get<{ fit: string; orientation: string }>('SELECT fit, orientation FROM screens WHERE id = ?', ['screen-keep'])
    expect(stored?.fit).toBe('contain')
    expect(stored?.orientation).toBe('landscape')

    const app = makeApp()
    const boot = (await (await app.request('/api/player/bootstrap', { method: 'POST' })).json()) as {
      publicId: string
      password: string
      manifestUrl: string
    }
    const fresh = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      screen: { orientation: string; fit: string }
    }
    expect(fresh.screen.orientation).toBe('landscape')
    expect(fresh.screen.fit).toBe('contain')

    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'fit@cafe.test', password: 'password1', name: 'Owner', businessName: 'Fit' }),
    })
    const cafe = (await signup.json()) as { token: string }
    const headers = { authorization: `Bearer ${cafe.token}`, 'content-type': 'application/json' }
    const branch = (await (
      await app.request('/api/branches', { method: 'POST', headers, body: JSON.stringify({ name: 'Salon' }) })
    ).json()) as { branch: { id: string; thumbnailUrl: string | null; screenCount: number } }
    expect(branch.branch.thumbnailUrl).toBeNull()
    expect(branch.branch.screenCount).toBe(0)
    const claimed = await app.request('/api/screens/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicId: boot.publicId, password: boot.password, name: 'Duvar', branchId: branch.branch.id }),
    })
    const screen = ((await claimed.json()) as { screen: { id: string; fit: string; orientation: string } }).screen
    expect(screen.fit).toBe('contain')
    expect(screen.orientation).toBe('landscape')

    const created = (await (
      await app.request('/api/menus', { method: 'POST', headers, body: JSON.stringify({ name: 'Ekran görselleri', mode: 'IMAGES' }) })
    ).json()) as { menu: { id: string } }
    const form = new FormData()
    form.set('file', new File([PNG], 'page.png', { type: 'image/png' }))
    const uploaded = (await (
      await app.request(`/api/menus/${created.menu.id}/images`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cafe.token}` },
        body: form,
      })
    ).json()) as { image: { id: string } }
    const shown = await app.request(`/api/screens/${screen.id}/show`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ imageIds: [uploaded.image.id] }),
    })
    expect(shown.status).toBe(200)

    const listedScreens = (await (await app.request('/api/screens', { headers })).json()) as {
      screens: Array<{ id: string; thumbnailUrl: string | null; pageCount: number; fit: string }>
    }
    const listed = listedScreens.screens.find((row) => row.id === screen.id)
    expect(listed?.pageCount).toBe(1)
    expect(listed?.thumbnailUrl).toContain('/media/')
    const listedBranches = (await (await app.request('/api/branches', { headers })).json()) as {
      branches: Array<{ thumbnailUrl: string | null; screenCount: number; offlineCount: number }>
    }
    expect(listedBranches.branches[0]?.screenCount).toBe(1)
    expect(listedBranches.branches[0]?.thumbnailUrl).toBe(listed?.thumbnailUrl)
    const listedMenus = (await (await app.request('/api/menus?images=1', { headers })).json()) as {
      menus: Array<{ name: string; imageCount: number; previewUrls: string[]; images?: Array<{ id: string }> }>
    }
    const folder = listedMenus.menus.find((menu) => menu.name === 'Ekran görselleri')
    expect(folder?.imageCount).toBe(1)
    expect(folder?.previewUrls).toHaveLength(1)
    expect(folder?.images?.[0]?.id).toBe(uploaded.image.id)

    const rejected = await app.request(`/api/screens/${screen.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fit: 'stretch' }),
    })
    expect(rejected.status).toBe(400)
    const patched = await app.request(`/api/screens/${screen.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ orientation: 'portrait', fit: 'cover' }),
    })
    expect(patched.status).toBe(200)
    const body = (await patched.json()) as { screen: { orientation: string; fit: string } }
    expect(body.screen.orientation).toBe('portrait')
    expect(body.screen.fit).toBe('cover')
    const manifest = (await (await app.request(new URL(boot.manifestUrl).pathname)).json()) as {
      screen: { orientation: string; fit: string }
      menu: { images: unknown[] }
    }
    expect(manifest.screen.orientation).toBe('portrait')
    expect(manifest.screen.fit).toBe('cover')
    expect(manifest.menu.images).toHaveLength(1)
  })
})
