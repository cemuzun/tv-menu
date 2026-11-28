import { useEffect, useState, type FormEvent } from 'react'
import { api, type Account, type Menu, type Screen } from '../api'
import type { Lang } from '../i18n'
import { Banner, explain, formatSeen } from '../ui'

export function Dashboard({
  me,
  t,
  lang,
  go,
}: {
  me: Account
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
}) {
  const [screens, setScreens] = useState<Screen[]>([])
  const [menus, setMenus] = useState<Menu[]>([])
  const [error, setError] = useState<string | null>(null)
  const [menuName, setMenuName] = useState('')

  async function load(): Promise<void> {
    const [screenBody, menuBody] = await Promise.all([
      api<{ screens: Screen[] }>('/api/screens'),
      api<{ menus: Menu[] }>('/api/menus'),
    ])
    setScreens(screenBody.screens)
    setMenus(menuBody.menus)
  }

  useEffect(() => {
    void load().catch((caught: unknown) => setError(explain(t, caught)))
    const timer = window.setInterval(() => {
      void load().catch(() => undefined)
    }, 15000)
    return () => window.clearInterval(timer)
  }, [])

  async function claim(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setError(null)
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    try {
      await api('/api/screens/claim', {
        method: 'POST',
        body: JSON.stringify({
          publicId: String(form.get('publicId') || ''),
          password: String(form.get('password') || ''),
          name: String(form.get('name') || ''),
        }),
      })
      formEl.reset()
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
        body: JSON.stringify({ menuId: menuId || null, orientation: screen.orientation }),
      })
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
    const body = await api<{ menu: Menu }>('/api/menus', {
      method: 'POST',
      body: JSON.stringify({ name: menuName.trim(), mode: 'TEMPLATE' }),
    })
    setMenuName('')
    go(`/app/menus/${body.menu.id}`)
  }

  return (
    <main className="wrap">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{me.businessName || t('dashboard')}</h1>
          <p className="muted">{me.businessActive === false ? t('paused') : t('active')}</p>
        </div>
        <a className="btn secondary" href="/play/" target="_blank" rel="noreferrer">
          {t('openPlayer')}
        </a>
      </div>
      <p className="muted">{t('playerHelp')}</p>
      <Banner message={error} />
      {me.role === 'OWNER' ? (
        <form className="card grid" onSubmit={(event) => void claim(event)}>
          <h2>{t('addScreen')}</h2>
          <p className="muted">{t('addScreenHelp')}</p>
          <div className="grid two">
            <label>
              {t('screenId')}
              <input name="publicId" data-testid="claim-id" required />
            </label>
            <label>
              {t('screenPassword')}
              <input name="password" data-testid="claim-password" required />
            </label>
          </div>
          <label>
            {t('screenName')}
            <input name="name" />
          </label>
          <button type="submit">{t('addScreen')}</button>
        </form>
      ) : null}
      <section className="grid">
        <h2>{t('dashboard')}</h2>
        {screens.length === 0 ? <p className="muted">{t('noScreens')}</p> : null}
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
                {screen.businessName ? ` · ${screen.businessName}` : ''}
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
              <div className="row">
                {screen.menuId ? (
                  <button type="button" onClick={() => go(`/app/menus/${screen.menuId}`)}>
                    {t('editMenu')}
                  </button>
                ) : null}
                <button type="button" className="danger" onClick={() => void remove(screen)}>
                  {t('removeScreen')}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className="grid">
        <h2>{t('menus')}</h2>
        {me.role === 'OWNER' ? (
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
              <button type="button" onClick={() => go(`/app/menus/${menu.id}`)}>
                {t('editMenu')}
              </button>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}
