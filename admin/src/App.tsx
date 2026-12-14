import { useEffect, useState } from 'react'
import { api, getToken, setToken, type Account, type Me } from './api'
import { useI18n } from './i18n'
import { Businesses } from './pages/Businesses'
import { Dashboard } from './pages/Dashboard'
import { Gate, TvPage } from './pages/Gate'
import { MenuEditor } from './pages/MenuEditor'
import { PasswordForm } from './pages/Password'
import { usePath } from './ui'

function panelLinks(account: Account, path: string, t: (key: string) => string): Array<{ href: string; label: string; active: boolean }> {
  if (account.role === 'BRANCH_MANAGER') {
    return [{ href: '/app', label: t('branch'), active: path === '/app' || path.startsWith('/app/branches') }]
  }
  if (account.role === 'SUPER_ADMIN') {
    const from = new URLSearchParams(window.location.search).get('from') || ''
    const inPath = /^\/app\/businesses\/([^/]+)/.exec(path)
    const inFrom = /^\/app\/businesses\/([^/]+)/.exec(from)
    const businessId = inPath?.[1] || (path.startsWith('/app/menus') ? inFrom?.[1] : undefined)
    if (!businessId) {
      return [{ href: '/app/businesses', label: t('businesses'), active: path.startsWith('/app/businesses') }]
    }
    const base = `/app/businesses/${businessId}`
    return [
      { href: base, label: t('navBranches'), active: path === base || path.startsWith(`${base}/branches`) },
      { href: `${base}/menus`, label: t('navMenus'), active: path === `${base}/menus` || path.startsWith('/app/menus') },
      { href: `${base}/settings`, label: t('navSettings'), active: path === `${base}/settings` },
    ]
  }
  return [
    { href: '/app', label: t('navBranches'), active: path === '/app' || path.startsWith('/app/branches') },
    { href: '/app/menus', label: t('navMenus'), active: path === '/app/menus' || path.startsWith('/app/menus/') },
    { href: '/app/settings', label: t('navSettings'), active: path === '/app/settings' },
  ]
}

export function App() {
  const { lang, setLang, t } = useI18n()
  const { path, go } = usePath()
  const [me, setMe] = useState<Me | null | undefined>(undefined)

  async function refresh(): Promise<void> {
    if (!getToken()) {
      setMe(null)
      return
    }
    try {
      const body = await api<{ user: Me | null }>('/api/auth/me')
      setMe(body.user)
    } catch {
      setToken(null)
      setMe(null)
    }
  }

  useEffect(() => {
    void refresh()
  }, [path])

  useEffect(() => {
    if (!me) return
    if (me.role === 'SCREEN' && (path === '/' || path.startsWith('/app'))) go('/edit')
    if (me.role === 'SUPER_ADMIN' && (path === '/' || path === '/signup' || path === '/app')) go('/app/businesses')
    if (me.role !== 'SCREEN' && me.role !== 'SUPER_ADMIN' && (path === '/' || path === '/signup')) go('/app')
    if (me.role === 'BRANCH_MANAGER' && (path === '/app/menus' || path === '/app/settings' || path.startsWith('/app/businesses'))) go('/app')
  }, [me, path])

  async function logout(): Promise<void> {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    setToken(null)
    setMe(null)
    go('/')
  }

  const langSwitch = (
    <div className="lang">
      <button type="button" aria-pressed={lang === 'tr'} onClick={() => setLang('tr')}>
        TR
      </button>
      <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
        EN
      </button>
    </div>
  )

  const tv = /^\/tv\/([^/]+)$/.exec(path)
  const menuPath = /^\/app\/menus\/([^/]+)$/.exec(path)
  const saScreen = /^\/app\/businesses\/([^/]+)\/branches\/([^/]+)\/screens\/([^/]+)$/.exec(path)
  const saBranch = /^\/app\/businesses\/([^/]+)\/branches\/([^/]+)$/.exec(path)
  const saMenus = /^\/app\/businesses\/([^/]+)\/menus$/.exec(path)
  const saSettings = /^\/app\/businesses\/([^/]+)\/settings$/.exec(path)
  const saBusiness = /^\/app\/businesses\/([^/]+)$/.exec(path)
  const ownScreen = /^\/app\/branches\/([^/]+)\/screens\/([^/]+)$/.exec(path)
  const ownBranch = /^\/app\/branches\/([^/]+)$/.exec(path)
  const account = me && me.role !== 'SCREEN' ? me : null
  const screenSession = me && me.role === 'SCREEN' ? me : null

  let body = <p className="muted">{t('loading')}</p>
  if (me !== undefined) {
    if (tv) body = <TvPage publicId={decodeURIComponent(tv[1] ?? '')} me={account} t={t} go={go} onAuth={() => void refresh()} />
    else if (path === '/app/password' && account) body = <PasswordForm t={t} mode="user" />
    else if (path === '/password' && screenSession) body = <PasswordForm t={t} mode="screen" />
    else if (saScreen && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={saScreen[3]}
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(saScreen[1] ?? '')}
          view="screen"
          branchId={decodeURIComponent(saScreen[2] ?? '')}
          screenId={decodeURIComponent(saScreen[3] ?? '')}
        />
      )
    } else if (saBranch && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={saBranch[2]}
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(saBranch[1] ?? '')}
          view="branch"
          branchId={decodeURIComponent(saBranch[2] ?? '')}
        />
      )
    } else if (saMenus && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(saMenus[1] ?? '')}
          view="menus"
        />
      )
    } else if (saSettings && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(saSettings[1] ?? '')}
          view="settings"
        />
      )
    } else if (saBusiness && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={saBusiness[1]}
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(saBusiness[1] ?? '')}
          view="business"
        />
      )
    } else if (path === '/app/businesses' && account?.role === 'SUPER_ADMIN') body = <Businesses t={t} go={go} />
    else if (ownScreen && account && account.role !== 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={ownScreen[2]}
          me={account}
          t={t}
          lang={lang}
          go={go}
          view="screen"
          branchId={decodeURIComponent(ownScreen[1] ?? '')}
          screenId={decodeURIComponent(ownScreen[2] ?? '')}
        />
      )
    } else if (ownBranch && account && account.role !== 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={ownBranch[1]}
          me={account}
          t={t}
          lang={lang}
          go={go}
          view="branch"
          branchId={decodeURIComponent(ownBranch[1] ?? '')}
        />
      )
    }
    else if (menuPath && account) {
      const from = new URLSearchParams(window.location.search).get('from')
      const backTo = from && from.startsWith('/app/') ? from : account.role === 'SUPER_ADMIN' ? '/app/businesses' : '/app'
      body = (
        <MenuEditor
          menuId={decodeURIComponent(menuPath[1] ?? '')}
          t={t}
          go={go}
          backTo={backTo}
          role={account.role}
        />
      )
    }
    else if (path === '/edit' && screenSession?.screen.menuId) {
      body = (
        <MenuEditor
          menuId={screenSession.screen.menuId}
          t={t}
          go={go}
          backTo="/"
          screen={screenSession.screen}
        />
      )
    } else if (path === '/app' && account?.role === 'SUPER_ADMIN') body = <p className="muted">{t('loading')}</p>
    else if (path === '/app/menus' && account?.role === 'OWNER') {
      body = <Dashboard me={account} t={t} lang={lang} go={go} view="menus" />
    } else if (path === '/app/settings' && account?.role === 'OWNER') {
      body = <Dashboard me={account} t={t} lang={lang} go={go} view="settings" />
    } else if (path === '/app' && account?.role === 'BRANCH_MANAGER') {
      body = <Dashboard me={account} t={t} lang={lang} go={go} view="branch" branchId={account.branchId ?? ''} />
    } else if (path === '/app' && account) body = <Dashboard me={account} t={t} lang={lang} go={go} view="business" />
    else body = <Gate t={t} go={go} onAuth={() => void refresh()} initial={path === '/signup' ? 'signup' : 'screen'} />
  }

  const showBar = path.startsWith('/app') || path === '/edit' || path === '/password'
  return (
    <>
      {showBar && account ? (
        <header className="topbar">
          <a
            className="brand"
            href={account.role === 'SUPER_ADMIN' ? '/app/businesses' : '/app'}
            onClick={(event) => {
              event.preventDefault()
              go(account.role === 'SUPER_ADMIN' ? '/app/businesses' : '/app')
            }}
          >
            {t('brand')}
          </a>
          <nav>
            {panelLinks(account, path, t).map((link) => (
              <a
                key={link.href}
                className={link.active ? 'active' : ''}
                href={link.href}
                onClick={(event) => {
                  event.preventDefault()
                  go(link.href)
                }}
              >
                {link.label}
              </a>
            ))}
          </nav>
          {langSwitch}
          <a
            href="/app/password"
            onClick={(event) => {
              event.preventDefault()
              go('/app/password')
            }}
          >
            {t('changePassword')}
          </a>
          <button type="button" className="secondary" onClick={() => void logout()}>
            {t('logout')}
          </button>
        </header>
      ) : null}
      {showBar && screenSession ? (
        <header className="topbar">
          <span className="brand">{t('brand')}</span>
          <a
            href="/password"
            onClick={(event) => {
              event.preventDefault()
              go('/password')
            }}
          >
            {t('changePassword')}
          </a>
          {langSwitch}
          <button type="button" className="secondary" onClick={() => void logout()}>
            {t('logout')}
          </button>
        </header>
      ) : null}
      {!showBar ? <div style={{ position: 'absolute', top: 12, right: 12 }}>{langSwitch}</div> : null}
      {body}
    </>
  )
}
