import { useEffect, useState, type FormEvent } from 'react'
import { api, type Account, type Branch, type Menu, type Screen } from '../api'
import type { Lang } from '../i18n'
import { Banner, explain, formatSeen } from '../ui'

export function Dashboard({
  me,
  t,
  lang,
  go,
  businessId,
}: {
  me: Account
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
  businessId?: string
}) {
  const [screens, setScreens] = useState<Screen[]>([])
  const [menus, setMenus] = useState<Menu[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [menuName, setMenuName] = useState('')
  const [business, setBusiness] = useState<{ id: string; name: string; active: boolean; ownerEmail: string | null } | null>(null)
  const [users, setUsers] = useState<Array<{ id: string; name: string; email: string; role: string }>>([])
  const owner = me.role === 'OWNER' || (me.role === 'SUPER_ADMIN' && Boolean(businessId))
  const canAdd = owner || me.role === 'BRANCH_MANAGER'
  function q(path: string): string {
    if (!businessId) return path
    const join = path.includes('?') ? '&' : '?'
    return `${path}${join}businessId=${encodeURIComponent(businessId)}`
  }
  function bodyOf(data: Record<string, unknown>): string {
    return JSON.stringify(businessId ? { ...data, businessId } : data)
  }

  async function load(): Promise<void> {
    if (me.role === 'SUPER_ADMIN' && !businessId) return
    const [screenBody, menuBody, branchBody] = await Promise.all([
      api<{ screens: Screen[] }>(q('/api/screens')),
      api<{ menus: Menu[] }>(q('/api/menus')),
      api<{ branches: Branch[] }>(q('/api/branches')),
    ])
    setScreens(screenBody.screens)
    setMenus(menuBody.menus)
    setBranches(branchBody.branches)
    if (me.role === 'SUPER_ADMIN' && businessId) {
      const [businessBody, userBody] = await Promise.all([
        api<{ businesses: Array<{ id: string; name: string; active: boolean; ownerEmail: string | null }> }>('/api/businesses'),
        api<{ users: Array<{ id: string; name: string; email: string; role: string }> }>(`/api/businesses/${businessId}/users`),
      ])
      setBusiness(businessBody.businesses.find((row) => row.id === businessId) ?? null)
      setUsers(userBody.users)
    }
  }

  useEffect(() => {
    if (me.role === 'SUPER_ADMIN' && !businessId) {
      setError(t('noBusiness'))
      return
    }
    void load().catch((caught: unknown) => setError(explain(t, caught)))
    const timer = window.setInterval(() => {
      void load().catch(() => undefined)
    }, 15 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [businessId])

  useEffect(() => {
    const ids = screens.map((screen) => screen.publicId).join(',')
    if (!ids) return
    const sockets: WebSocket[] = []
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    for (const screen of screens) {
      const socket = new WebSocket(`${proto}//${window.location.host}/api/live/${screen.publicId}?role=panel`)
      socket.onmessage = () => {
        void load().catch(() => undefined)
      }
      sockets.push(socket)
    }
    return () => {
      for (const socket of sockets) socket.close()
    }
  }, [screens.map((screen) => screen.publicId).join(',')])

  async function claim(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setError(null)
    setNotice(null)
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    try {
      await api(q('/api/screens/claim'), {
        method: 'POST',
        body: bodyOf({
          publicId: String(form.get('publicId') || ''),
          password: String(form.get('password') || ''),
          name: String(form.get('name') || ''),
          branchId: String(form.get('branchId') || me.branchId || ''),
        }),
      })
      formEl.reset()
      setNotice(t('screenAdded'))
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function assign(screen: Screen, menuId: string): Promise<void> {
    setError(null)
    try {
      await api(`/api/screens/${screen.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ menuId: menuId || null }),
      })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function move(screen: Screen, branchId: string): Promise<void> {
    setError(null)
    try {
      await api(`/api/screens/${screen.id}`, { method: 'PATCH', body: JSON.stringify({ branchId }) })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function setIntervalSec(screen: Screen, value: string): Promise<void> {
    const seconds = Number(value)
    if (!Number.isInteger(seconds) || seconds < 3 || seconds > 300) return
    setError(null)
    try {
      await api(`/api/screens/${screen.id}`, { method: 'PATCH', body: JSON.stringify({ slideshowIntervalSec: seconds }) })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function remove(screen: Screen): Promise<void> {
    if (!window.confirm(t('removeConfirm'))) return
    await api(`/api/screens/${screen.id}`, { method: 'DELETE' })
    await load()
  }

  async function createMenu(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!menuName.trim()) return
    const body = await api<{ menu: Menu }>(q('/api/menus'), {
      method: 'POST',
      body: bodyOf({ name: menuName.trim(), mode: 'TEMPLATE' }),
    })
    setMenuName('')
    go(menuTo(body.menu.id))
  }

  async function createBranch(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setError(null)
    try {
      await api(q('/api/branches'), {
        method: 'POST',
        body: bodyOf({ name: String(form.get('name') || ''), address: String(form.get('address') || '') }),
      })
      formEl.reset()
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function renameBranch(branch: Branch, event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError(null)
    try {
      await api(q(`/api/branches/${branch.id}`), {
        method: 'PATCH',
        body: bodyOf({ name: String(form.get('name') || branch.name), address: String(form.get('address') || '') }),
      })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function deleteBranch(branch: Branch): Promise<void> {
    setError(null)
    try {
      await api(q(`/api/branches/${branch.id}`), { method: 'DELETE' })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function assignBranch(branchId: string, menuId: string): Promise<void> {
    if (!menuId) return
    setError(null)
    try {
      await api(q(`/api/branches/${branchId}/assign`), { method: 'POST', body: bodyOf({ menuId }) })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function assignAll(menuId: string): Promise<void> {
    if (!menuId) return
    setError(null)
    try {
      await api(q('/api/branches/assign-all'), { method: 'POST', body: bodyOf({ menuId }) })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function openUpload(branchId?: string): Promise<void> {
    setError(null)
    try {
      const existing = menus.find((menu) => menu.mode === 'IMAGES')
      let menuId = existing?.id
      if (!menuId) {
        const created = await api<{ menu: Menu }>(q('/api/menus'), {
          method: 'POST',
          body: bodyOf({ name: 'Ekran görselleri', mode: 'IMAGES' }),
        })
        menuId = created.menu.id
      }
      go(menuTo(menuId, branchId))
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function addManager(branch: Branch, event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setError(null)
    try {
      await api(q(`/api/branches/${branch.id}/managers`), {
        method: 'POST',
        body: bodyOf({
          name: String(form.get('name') || ''),
          email: String(form.get('email') || ''),
          password: String(form.get('password') || ''),
        }),
      })
      formEl.reset()
      setNotice(t('manager'))
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  function menuTo(menuId: string, branchId?: string): string {
    const params = new URLSearchParams()
    if (branchId) params.set('branch', branchId)
    if (businessId) params.set('from', `/app/businesses/${businessId}`)
    const query = params.toString()
    return query ? `/app/menus/${menuId}?${query}` : `/app/menus/${menuId}`
  }

  const loose = screens.filter((screen) => !branches.some((branch) => branch.id === screen.branchId))

  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{business?.name || me.businessName || t('dashboard')}</h1>
          <p className="muted">
            {(business ? business.active : me.businessActive) === false ? t('paused') : t('active')}
            {business?.ownerEmail ? ` · ${business.ownerEmail}` : ''}
          </p>
        </div>
        <div className="row">
          {owner ? (
            <button type="button" onClick={() => void openUpload()}>
              {t('uploadMenu')}
            </button>
          ) : null}
          {businessId ? (
            <button type="button" className="secondary" onClick={() => go('/app/businesses')}>
              {t('back')}
            </button>
          ) : null}
          <a className="btn secondary" href="/play/" target="_blank" rel="noreferrer">
            {t('openPlayer')}
          </a>
        </div>
      </div>
      <Banner message={error} />
      {notice ? <div className="banner ok">{notice}</div> : null}
      {me.role === 'SUPER_ADMIN' && !businessId ? (
        <p>
          <button type="button" onClick={() => go('/app/businesses')}>
            {t('businesses')}
          </button>
        </p>
      ) : null}
      {me.role === 'SUPER_ADMIN' && business ? (
        <form
          className="card row"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            setError(null)
            void api(`/api/businesses/${business.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ name: String(form.get('name') || business.name) }),
            })
              .then(() => load())
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          <input name="name" defaultValue={business.name} aria-label={t('businessName')} required />
          <button type="submit">{t('renameBusiness')}</button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void api(`/api/businesses/${business.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ active: !business.active }),
              })
                .then(() => load())
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            {business.active ? t('disable') : t('enable')}
          </button>
        </form>
      ) : null}

      {canAdd ? (
        <form className="card claim-card grid" onSubmit={(event) => void claim(event)}>
          <h2>{t('addScreen')}</h2>
          <p className="muted">{t('addScreenHelp')}</p>
          {branches.length === 0 ? <p className="banner">{t('noBranch')}</p> : null}
          <div className="grid two">
            <label>
              {t('screenId')}
              <input name="publicId" data-testid="claim-id" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required />
            </label>
            <label>
              {t('screenPassword')}
              <input name="password" data-testid="claim-password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required />
            </label>
          </div>
          <div className="grid two">
            <label>
              {t('screenName')}
              <input name="name" data-testid="claim-name" required placeholder="Kasa üstü" />
            </label>
            <label>
              {t('branch')}
              <select name="branchId" data-testid="claim-branch" required defaultValue={me.branchId || ''}>
                <option value="">{t('pickBranch')}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button type="submit" disabled={branches.length === 0}>
            {t('addScreen')}
          </button>
        </form>
      ) : null}

      {owner ? (
        <form className="card grid" onSubmit={(event) => void createBranch(event)}>
          <h2>{t('addBranch')}</h2>
          <p className="muted">{t('branchHelp')}</p>
          <div className="grid two">
            <label>
              {t('branchName')}
              <input name="name" required />
            </label>
            <label>
              {t('address')}
              <input name="address" />
            </label>
          </div>
          <button type="submit">{t('addBranch')}</button>
        </form>
      ) : null}

      {owner && menus.length > 0 ? (
        <label className="card">
          {t('assignAll')}
          <select defaultValue="" onChange={(event) => void assignAll(event.target.value)}>
            <option value="">{t('none')}</option>
            {menus.map((menu) => (
              <option key={menu.id} value={menu.id}>
                {menu.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {branches.map((branch) => {
        const group = screens.filter((screen) => screen.branchId === branch.id)
        return (
          <section className="grid" key={branch.id}>
            <div className="branch-head">
              <div>
                <h2>{branch.name}</h2>
                <p className="muted">
                  {branch.address ? `${branch.address} · ` : ''}
                  {branch.onlineCount} {t('onlineOf')} · {branch.offlineCount} {t('offlineOf')}
                </p>
              </div>
              <div className="row">
                <button type="button" onClick={() => void openUpload(branch.id)}>
                  {t('uploadMenu')}
                </button>
              </div>
              <label>
                {t('assignBranch')}
                <select defaultValue="" onChange={(event) => void assignBranch(branch.id, event.target.value)}>
                  <option value="">{t('none')}</option>
                  {menus.map((menu) => (
                    <option key={menu.id} value={menu.id}>
                      {menu.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {owner ? (
              <form className="card grid" onSubmit={(event) => void renameBranch(branch, event)}>
                <div className="grid two">
                  <input name="name" defaultValue={branch.name} aria-label={t('branchName')} required />
                  <input name="address" defaultValue={branch.address} aria-label={t('address')} />
                </div>
                <div className="row">
                  <button type="submit">{t('save')}</button>
                  <button type="button" className="danger" onClick={() => void deleteBranch(branch)}>
                    {t('deleteBranch')}
                  </button>
                </div>
              </form>
            ) : null}
            {owner ? (
              <form className="card grid" onSubmit={(event) => void addManager(branch, event)}>
                <h2>{t('manager')}</h2>
                <p className="muted">{t('managerHelp')}</p>
                <div className="grid two">
                  <input name="name" placeholder={t('name')} required />
                  <input name="email" type="email" placeholder={t('email')} required />
                </div>
                <input name="password" type="text" placeholder={t('password')} minLength={8} required />
                <button type="submit">{t('manager')}</button>
              </form>
            ) : null}
            <ScreenGrid
              screens={group}
              menus={menus}
              branches={branches}
              owner={owner}
              t={t}
              lang={lang}
              openMenu={(screen) => {
                if (screen.menuId) go(menuTo(screen.menuId, screen.branchId ?? undefined))
              }}
              assign={assign}
              move={move}
              setIntervalSec={setIntervalSec}
              remove={remove}
            />
          </section>
        )
      })}

      {loose.length > 0 ? (
        <section className="grid">
          <h2>{t('noBranch')}</h2>
          <ScreenGrid
            screens={loose}
            menus={menus}
            branches={branches}
            owner={owner}
            t={t}
            lang={lang}
            openMenu={(screen) => {
              if (screen.menuId) go(menuTo(screen.menuId, screen.branchId ?? undefined))
            }}
            assign={assign}
            move={move}
            setIntervalSec={setIntervalSec}
            remove={remove}
          />
        </section>
      ) : null}

      {me.role === 'SUPER_ADMIN' && users.length > 0 ? (
        <section className="grid">
          <h2>{t('users')}</h2>
          <div className="card" style={{ overflowX: 'auto' }}>
            <table>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.name}</td>
                    <td>{user.email}</td>
                    <td>{user.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="grid">
        <h2>{t('menus')}</h2>
        {canAdd ? (
          <form className="row" onSubmit={(event) => void createMenu(event)}>
            <input
              value={menuName}
              onChange={(event) => setMenuName(event.target.value)}
              placeholder={t('menuName')}
              aria-label={t('menuName')}
            />
            <button type="submit">{t('newMenu')}</button>
          </form>
        ) : null}
        {menus.length === 0 ? <p className="muted">{t('noMenus')}</p> : null}
        <div className="grid two">
          {menus.map((menu) => (
            <article className="card menu-card" key={menu.id}>
              <h2>{menu.name}</h2>
              <div className="meta">{menu.mode === 'IMAGES' ? t('modeImages') : t('modeTemplate')}</div>
              <button type="button" onClick={() => go(menuTo(menu.id))}>
                {t('editMenu')}
              </button>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

function ScreenGrid({
  screens,
  menus,
  branches,
  owner,
  t,
  lang,
  openMenu,
  assign,
  move,
  setIntervalSec,
  remove,
}: {
  screens: Screen[]
  menus: Menu[]
  branches: Branch[]
  owner: boolean
  t: (key: string) => string
  lang: Lang
  openMenu: (screen: Screen) => void
  assign: (screen: Screen, menuId: string) => Promise<void>
  move: (screen: Screen, branchId: string) => Promise<void>
  setIntervalSec: (screen: Screen, value: string) => Promise<void>
  remove: (screen: Screen) => Promise<void>
}) {
  if (screens.length === 0) return <p className="muted">{t('noScreens')}</p>
  return (
    <div className="grid two">
      {screens.map((screen) => (
        <article className="card screen-card" key={screen.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>{screen.name}</h2>
            <span className={screen.online ? 'pill on' : 'pill'}>
              <span className="dot" />
              {screen.online ? t('online') : t('offline')}
            </span>
          </div>
          <div className="id">{screen.publicId}</div>
          <div className="meta">
            {t('lastSeen')}: {formatSeen(screen.lastSeenAt, t('never'), lang)}
          </div>
          <label>
            {t('assign')}
            <select value={screen.menuId ?? ''} onChange={(event) => void assign(screen, event.target.value)}>
              <option value="">{t('none')}</option>
              {menus.map((menu) => (
                <option key={menu.id} value={menu.id}>
                  {menu.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('slideshowScreen')}
            <input
              type="number"
              min={3}
              max={300}
              defaultValue={screen.slideshowIntervalSec || 10}
              onBlur={(event) => void setIntervalSec(screen, event.target.value)}
            />
          </label>
          {owner ? (
            <label>
              {t('moveBranch')}
              <select value={screen.branchId ?? ''} onChange={(event) => void move(screen, event.target.value)}>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="row">
            {screen.menuId ? (
              <button type="button" onClick={() => openMenu(screen)}>
                {t('editMenu')}
              </button>
            ) : null}
            <button type="button" className="danger" onClick={() => void remove(screen)}>
              {t('deleteScreen')}
            </button>
          </div>
        </article>
      ))}
    </div>
  )
}
