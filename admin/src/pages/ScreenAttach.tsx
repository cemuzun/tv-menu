import { useEffect, useState, type FormEvent } from 'react'
import { api, type Branch, type Screen } from '../api'
import { explain } from '../ui'

export function ScreenAttach({
  t,
  businessId,
  branches,
  preferredBranchId,
  superAdmin,
  onAdded,
  setError,
}: {
  t: (key: string) => string
  businessId?: string
  branches: Array<Pick<Branch, 'id' | 'name'>>
  preferredBranchId?: string
  superAdmin: boolean
  onAdded: () => Promise<void> | void
  setError: (value: string | null) => void
}) {
  const [branchId, setBranchId] = useState(preferredBranchId || branches[0]?.id || '')
  const [unclaimed, setUnclaimed] = useState<Screen[]>([])

  useEffect(() => {
    if (preferredBranchId) setBranchId(preferredBranchId)
  }, [preferredBranchId])

  useEffect(() => {
    if (!superAdmin) return
    void api<{ screens: Screen[] }>('/api/admin/screens')
      .then((body) => setUnclaimed(body.screens.filter((screen) => !screen.businessId)))
      .catch(() => setUnclaimed([]))
  }, [superAdmin])

  if (branches.length === 0) {
    return <p className="muted">{t('noBranch')}</p>
  }

  return (
    <div className="grid">
      <form
        className="grid"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault()
          const formEl = event.currentTarget
          const form = new FormData(formEl)
          setError(null)
          void api('/api/screens/claim', {
            method: 'POST',
            body: JSON.stringify({
              publicId: String(form.get('publicId') || ''),
              password: String(form.get('password') || ''),
              name: String(form.get('name') || ''),
              branchId,
              ...(businessId ? { businessId } : {}),
            }),
          })
            .then(() => {
              formEl.reset()
              return onAdded()
            })
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}
      >
        <h3>{t('addScreen')}</h3>
        <p className="muted">{t('addScreenHelp')}</p>
        {branches.length > 1 ? (
          <label>
            {t('pickBranch')}
            <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="muted">{branches[0]?.name}</p>
        )}
        <label>
          {t('screenId')}
          <input name="publicId" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required />
        </label>
        <label>
          {t('screenPassword')}
          <input name="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required />
        </label>
        <label>
          {t('screenName')}
          <input name="name" required placeholder="Kasa üstü" />
        </label>
        <button type="submit" className="block">{t('addScreen')}</button>
      </form>
      {superAdmin ? (
        <div className="grid">
          <h3>{t('assignUnclaimed')}</h3>
          {unclaimed.length === 0 ? <p className="muted">{t('noUnclaimed')}</p> : null}
          {unclaimed.map((screen) => (
            <div className="row" key={screen.id}>
              <strong>{screen.name}</strong>
              <span className="id">{screen.publicId}</span>
              <button
                type="button"
                onClick={() => {
                  setError(null)
                  void api(`/api/admin/screens/${screen.id}/assign`, {
                    method: 'POST',
                    body: JSON.stringify({ businessId, branchId }),
                  })
                    .then(() => onAdded())
                    .catch((caught: unknown) => setError(explain(t, caught)))
                }}
              >
                {t('assignUnclaimed')}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
