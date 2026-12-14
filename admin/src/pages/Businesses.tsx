import { useEffect, useState, type FormEvent } from 'react'
import { api, type Branch, type Screen } from '../api'
import { EmailEdit, ResetPassword } from './Password'
import { Banner, ConfirmDialog, Crumbs, explain, formatSeen } from '../ui'
import { useI18n } from '../i18n'

type Business = {
  id: string
  name: string
  active: boolean
  ownerId: string | null
  ownerEmail: string | null
  ownerName: string | null
  screenCount: number
}

export function Businesses({ t, go }: { t: (key: string) => string; go: (to: string) => void }) {
  const { lang } = useI18n()
  const [rows, setRows] = useState<Business[]>([])
  const [screens, setScreens] = useState<Screen[]>([])
  const [error, setError] = useState<string | null>(null)
  const [assignBusiness, setAssignBusiness] = useState<Record<string, string>>({})
  const [branchChoices, setBranchChoices] = useState<Record<string, Branch[]>>({})
  const [removeScreen, setRemoveScreen] = useState<Screen | null>(null)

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

  async function chooseBusiness(screenId: string, businessId: string): Promise<void> {
    setAssignBusiness({ ...assignBusiness, [screenId]: businessId })
    if (!businessId) return
    const body = await api<{ branches: Branch[] }>(`/api/branches?businessId=${encodeURIComponent(businessId)}`)
    setBranchChoices({ ...branchChoices, [screenId]: body.branches })
  }

  async function assign(screen: Screen, event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError(null)
    try {
      await api(`/api/admin/screens/${screen.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          businessId: String(form.get('businessId') || ''),
          branchId: String(form.get('branchId') || ''),
        }),
      })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function remove(screen: Screen): Promise<void> {
    setError(null)
    try {
      await api(`/api/screens/${screen.id}`, { method: 'DELETE' })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  return (
    <main className="wrap">
      <Crumbs crumbs={[{ label: t('businesses'), href: '/app/businesses' }]} go={go} />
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
                <td>
                  <div className="grid">
                    <span>{business.ownerEmail}</span>
                    {business.ownerId ? <EmailEdit userId={business.ownerId} email={business.ownerEmail ?? ''} t={t} onDone={() => void load()} setError={setError} /> : null}
                  </div>
                </td>
                <td>{business.screenCount} {t('screensCount')}</td>
                <td>
                  <div className="row">
                    <button type="button" onClick={() => go(`/app/businesses/${business.id}`)}>
                      {t('openBusiness')}
                    </button>
                    <button type="button" className="secondary" onClick={() => void toggle(business)}>
                      {business.active ? t('disable') : t('enable')}
                    </button>
                    {business.ownerId ? (
                      <ResetPassword userId={business.ownerId} t={t} onDone={() => void load()} setError={setError} />
                    ) : null}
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
          <article className={screen.businessId ? 'card' : 'card claim-card'} key={screen.id}>
            {!screen.businessId ? <strong>{t('unclaimedTitle')}</strong> : null}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{screen.name}</strong>
              <span className={screen.online ? 'pill on' : 'pill'}>{screen.online ? t('online') : t('offline')}</span>
            </div>
            <div className="id">{screen.publicId}</div>
            <div className="meta">{formatSeen(screen.lastSeenAt, t('never'), lang)}</div>
            {screen.businessId ? (
              <div className="row">
                <span className="meta">{screen.businessName}</span>
                <button type="button" onClick={() => go(`/app/businesses/${screen.businessId}`)}>
                  {t('openBusiness')}
                </button>
              </div>
            ) : (
              <form className="grid" onSubmit={(event) => void assign(screen, event)}>
                <p className="muted">{t('unclaimedHint')}</p>
                <select
                  name="businessId"
                  required
                  defaultValue=""
                  aria-label={t('pickBusiness')}
                  onChange={(event) => void chooseBusiness(screen.id, event.target.value)}
                >
                  <option value="">{t('pickBusiness')}</option>
                  {rows.map((business) => (
                    <option key={business.id} value={business.id}>
                      {business.name}
                    </option>
                  ))}
                </select>
                <select name="branchId" required defaultValue="" aria-label={t('pickBranch')} disabled={!assignBusiness[screen.id]}>
                  <option value="">{t('pickBranch')}</option>
                  {(branchChoices[screen.id] ?? []).map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
                <button type="submit" disabled={!assignBusiness[screen.id]}>
                  {t('assignScreen')}
                </button>
              </form>
            )}
            <button type="button" className="danger" onClick={() => setRemoveScreen(screen)}>
              {t('deleteScreen')}
            </button>
          </article>
        ))}
      </div>
      {removeScreen ? (
        <ConfirmDialog
          title={t('deleteScreen')}
          body={t('removeConfirm')}
          confirmLabel={t('confirm')}
          cancelLabel={t('cancel')}
          danger
          onClose={() => setRemoveScreen(null)}
          onConfirm={() => {
            const screen = removeScreen
            setRemoveScreen(null)
            void remove(screen)
          }}
        />
      ) : null}
    </main>
  )
}
