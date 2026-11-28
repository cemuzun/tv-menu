import { useEffect, useState, type FormEvent } from 'react'
import { api, setToken, type Account } from '../api'
import { Banner, explain } from '../ui'
import { InstallGuide } from './Install'

type Mode = 'screen' | 'login' | 'signup'

export function Gate({
  t,
  go,
  onAuth,
  initial,
}: {
  t: (key: string) => string
  go: (to: string) => void
  onAuth: () => void
  initial: Mode
}) {
  const [mode, setMode] = useState<Mode>(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const form = new FormData(event.currentTarget)
    try {
      if (mode === 'screen') {
        const body = await api<{ token: string }>('/api/screen-auth/login', {
          method: 'POST',
          body: JSON.stringify({
            publicId: String(form.get('publicId') || ''),
            password: String(form.get('password') || ''),
          }),
        })
        setToken(body.token)
        onAuth()
        go('/edit')
      } else if (mode === 'login') {
        const body = await api<{ token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: String(form.get('email') || ''), password: String(form.get('password') || '') }),
        })
        setToken(body.token)
        onAuth()
        go('/app')
      } else {
        const body = await api<{ token: string }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            businessName: String(form.get('businessName') || ''),
            name: String(form.get('name') || ''),
            email: String(form.get('email') || ''),
            password: String(form.get('password') || ''),
          }),
        })
        setToken(body.token)
        onAuth()
        go('/app')
      }
    } catch (caught) {
      setError(explain(t, caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gate">
      <section className="hero">
        <div>
          <div className="kicker" style={{ letterSpacing: '0.18em', textTransform: 'uppercase', color: '#e07a4c' }}>
            {t('brand')}
          </div>
          <h1>{t('tagline')}</h1>
        </div>
        <p>{t('heroNote')}</p>
        <a className="install-jump" href="#install">{t('installTitle')}</a>
      </section>
      <section className="panel">
        <div className="switch">
          <button type="button" aria-pressed={mode === 'screen'} onClick={() => setMode('screen')}>
            {t('screenEdit')}
          </button>
          <button type="button" aria-pressed={mode === 'login'} onClick={() => setMode('login')}>
            {t('businessLogin')}
          </button>
          <button type="button" aria-pressed={mode === 'signup'} onClick={() => setMode('signup')}>
            {t('createAccount')}
          </button>
        </div>
        <form className="card grid" onSubmit={(event) => void submit(event)}>
          <Banner message={error} />
          {mode === 'screen' ? (
            <>
              <label>
                {t('screenId')}
                <input name="publicId" data-testid="public-id" autoComplete="off" required />
              </label>
              <label>
                {t('screenPassword')}
                <input name="password" data-testid="screen-password" autoComplete="off" required />
              </label>
            </>
          ) : null}
          {mode === 'signup' ? (
            <>
              <label>
                {t('businessName')}
                <input name="businessName" required />
              </label>
              <label>
                {t('name')}
                <input name="name" required />
              </label>
            </>
          ) : null}
          {mode !== 'screen' ? (
            <>
              <label>
                {t('email')}
                <input name="email" type="email" autoComplete="username" required />
              </label>
              <label>
                {t('password')}
                <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
              </label>
            </>
          ) : null}
          <button type="submit" disabled={busy}>
            {mode === 'signup' ? t('signUp') : mode === 'login' ? t('signIn') : t('continue')}
          </button>
        </form>
      </section>
      <InstallGuide t={t} />
    </div>
  )
}

export function TvPage({
  publicId,
  me,
  t,
  go,
  onAuth,
}: {
  publicId: string
  me: Account | null
  t: (key: string) => string
  go: (to: string) => void
  onAuth: () => void
}) {
  const [name, setName] = useState('')
  const [claimed, setClaimed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    void api<{ name: string; claimed: boolean }>(`/api/tv/${encodeURIComponent(publicId)}`)
      .then((body) => {
        setName(body.name)
        setClaimed(body.claimed)
      })
      .catch(() => setMissing(true))
  }, [publicId])

  async function run(form: HTMLFormElement, claim: boolean): Promise<void> {
    setError(null)
    const password = String(new FormData(form).get('password') || '')
    try {
      if (claim && me?.role === 'OWNER') {
        await api('/api/screens/claim', {
          method: 'POST',
          body: JSON.stringify({ publicId, password }),
        })
        go('/app')
        return
      }
      const body = await api<{ token: string }>('/api/screen-auth/login', {
        method: 'POST',
        body: JSON.stringify({ publicId, password }),
      })
      setToken(body.token)
      onAuth()
      go('/edit')
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  return (
    <div className="gate">
      <section className="hero">
        <div>
          <p className="kicker" style={{ color: '#e07a4c' }}>{t('screenEdit')}</p>
          <h1>{name || publicId}</h1>
          <p>{missing ? t('err.NOT_FOUND') : claimed ? t('claimed') : t('unclaimed')}</p>
        </div>
      </section>
      <section className="panel">
        <form
          className="card grid"
          onSubmit={(event) => {
            event.preventDefault()
            void run(event.currentTarget, false)
          }}
        >
          <Banner message={error} />
          <label>
            {t('screenId')}
            <input name="publicId" value={publicId} readOnly data-testid="public-id" />
          </label>
          <label>
            {t('screenPassword')}
            <input name="password" data-testid="screen-password" required />
          </label>
          <div className="row">
            <button type="submit">{t('continue')}</button>
            {me?.role === 'OWNER' ? (
              <button
                type="button"
                className="secondary"
                onClick={(event) => {
                  const form = event.currentTarget.form
                  if (form) void run(form, true)
                }}
              >
                {t('claim')}
              </button>
            ) : (
              <button type="button" className="secondary" onClick={() => go('/')}>
                {t('createAccount')}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}
