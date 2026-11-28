import { useEffect, useState } from 'react'
import { api, getToken, setToken, type Me } from './api'
import { useI18n } from './i18n'
import { Businesses } from './pages/Businesses'
import { Dashboard } from './pages/Dashboard'
import { Gate, TvPage } from './pages/Gate'
import { MenuEditor } from './pages/MenuEditor'
import { PasswordForm } from './pages/Password'
import { usePath } from './ui'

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
  const businessPath = /^\/app\/businesses\/([^/]+)$/.exec(path)
  const account = me && me.role !== 'SCREEN' ? me : null
  const screenSession = me && me.role === 'SCREEN' ? me : null

  let body = <p className="muted">{t('loading')}</p>
  if (me !== undefined) {
    if (tv) body = <TvPage publicId={decodeURIComponent(tv[1] ?? '')} me={account} t={t} go={go} onAuth={() => void refresh()} />
    else if (path === '/app/password' && account) body = <PasswordForm t={t} mode="user" />
    else if (path === '/password' && screenSession) body = <PasswordForm t={t} mode="screen" />
    else if (businessPath && account?.role === 'SUPER_ADMIN') {
      body = (
        <Dashboard
          key={decodeURIComponent(businessPath[1] ?? '')}
          me={account}
          t={t}
          lang={lang}
          go={go}
          businessId={decodeURIComponent(businessPath[1] ?? '')}
        />
      )
    } else if (path === '/app/businesses' && account?.role === 'SUPER_ADMIN') body = <Businesses t={t} go={go} />
    else if (menuPath && account) {
      const from = new URLSearchParams(window.location.search).get('from')
      const backTo = from && from.startsWith('/app/') ? from : account.role === 'SUPER_ADMIN' ? '/app/businesses' : '/app'
      body = (
        <MenuEditor
          menuId={decodeURIComponent(menuPath[1] ?? '')}
          t={t}
          go={go}
          backTo={backTo}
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
    else if (path === '/app' && account) body = <Dashboard me={account} t={t} lang={lang} go={go} />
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
            {account.role === 'SUPER_ADMIN' ? (
              <a
                className={path.startsWith('/app/businesses') ? 'active' : ''}
                href="/app/businesses"
                onClick={(event) => {
                  event.preventDefault()
                  go('/app/businesses')
                }}
              >
                {t('businesses')}
              </a>
            ) : (
              <a className={path === '/app' ? 'active' : ''} href="/app" onClick={(event) => { event.preventDefault(); go('/app') }}>
                {t('dashboard')}
              </a>
            )}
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
