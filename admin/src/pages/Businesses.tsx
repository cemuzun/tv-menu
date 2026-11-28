import { useEffect, useState, type FormEvent } from 'react'
import { api, type Screen } from '../api'
import { Banner, explain, formatSeen } from '../ui'
import { useI18n } from '../i18n'

type Business = {
  id: string
  name: string
  active: boolean
  ownerEmail: string | null
  ownerName: string | null
  screenCount: number
}

export function Businesses({ t, go }: { t: (key: string) => string; go: (to: string) => void }) {
  const { lang } = useI18n()
  const [rows, setRows] = useState<Business[]>([])
  const [screens, setScreens] = useState<Screen[]>([])
  const [error, setError] = useState<string | null>(null)

  async function load(): Promise<void> {
    const [businessBody, screenBody] = await Promise.all([
      api<{ businesses: Business[] }>('/api/businesses'),
      api<{ screens: Screen[] }>('/api/admin/screens'),
    ])
    setRows(businessBody.businesses)
    setScreens(screenBody.screens)
  }

  useEffect(() => {
    void load().catch((caught: unknown) => setError(explain(t, caught)))
  }, [])

  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setError(null)
    try {
      await api('/api/businesses', {
        method: 'POST',
        body: JSON.stringify({
          name: String(form.get('name') || ''),
          ownerName: String(form.get('ownerName') || ''),
          ownerEmail: String(form.get('ownerEmail') || ''),
          ownerPassword: String(form.get('ownerPassword') || ''),
        }),
      })
      formEl.reset()
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function toggle(business: Business): Promise<void> {
    await api(`/api/businesses/${business.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !business.active }),
    })
    await load()
  }

  return (
    <main className="wrap">
      <h1>{t('businesses')}</h1>
      <Banner message={error} />
      <form className="card grid" onSubmit={(event) => void create(event)}>
        <h2>{t('createBusiness')}</h2>
        <div className="grid two">
          <label>
            {t('businessName')}
            <input name="name" required />
          </label>
          <label>
            {t('ownerName')}
            <input name="ownerName" required />
          </label>
          <label>
            {t('ownerEmail')}
            <input name="ownerEmail" type="email" required />
          </label>
          <label>
            {t('ownerPassword')}
            <input name="ownerPassword" type="text" required minLength={8} />
          </label>
        </div>
        <button type="submit">{t('createBusiness')}</button>
      </form>
      <div className="card" style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>{t('businessName')}</th>
              <th>{t('ownerEmail')}</th>
              <th>{t('screensCount')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((business) => (
              <tr key={business.id}>
                <td>{business.name}</td>
                <td>{business.ownerEmail}</td>
                <td>{business.screenCount}</td>
                <td>
                  <div className="row">
                    <button type="button" onClick={() => go(`/app/businesses/${business.id}`)}>
                      {t('openBusiness')}
                    </button>
                    <button type="button" className="secondary" onClick={() => void toggle(business)}>
                      {business.active ? t('disable') : t('enable')}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>{t('allScreens')}</h2>
      <div className="grid two">
        {screens.map((screen) => (
          <article className="card" key={screen.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{screen.name}</strong>
              <span className={screen.online ? 'pill on' : 'pill'}>{screen.online ? t('online') : t('offline')}</span>
            </div>
            <div className="id">{screen.publicId}</div>
            <div className="meta">
              {screen.businessName || t('unclaimed')} · {formatSeen(screen.lastSeenAt, t('never'), lang)}
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
