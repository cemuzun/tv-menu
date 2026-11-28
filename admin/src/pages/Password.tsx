import { useState, type FormEvent } from 'react'
import { api } from '../api'
import { Banner, explain } from '../ui'

export function PasswordForm({
  t,
  mode,
}: {
  t: (key: string) => string
  mode: 'user' | 'screen'
}) {
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const screen = mode === 'screen'

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    const next = String(form.get('newPassword') || '')
    const confirm = String(form.get('confirmPassword') || '')
    setError(null)
    setNotice(null)
    if (next !== confirm) {
      setError(t('passwordMismatch'))
      return
    }
    try {
      await api(screen ? '/api/screen-auth/password' : '/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: String(form.get('currentPassword') || ''),
          newPassword: next,
        }),
      })
      formEl.reset()
      setNotice(t('passwordChanged'))
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  return (
    <main className="wrap">
      <h1>{t('changePassword')}</h1>
      <Banner message={error} />
      {notice ? <div className="banner ok">{notice}</div> : null}
      <form className="card grid" onSubmit={(event) => void submit(event)}>
        {screen ? <p className="muted">{t('screenPasswordRule')}</p> : null}
        <label>
          {t('currentPassword')}
          <input name="currentPassword" type="password" required minLength={screen ? 4 : 8} maxLength={screen ? 4 : 200} autoComplete="current-password" />
        </label>
        <label>
          {t('newPassword')}
          <input name="newPassword" type="password" required minLength={screen ? 4 : 8} maxLength={screen ? 4 : 200} autoComplete="new-password" />
        </label>
        <label>
          {t('confirmPassword')}
          <input name="confirmPassword" type="password" required minLength={screen ? 4 : 8} maxLength={screen ? 4 : 200} autoComplete="new-password" />
        </label>
        <button type="submit">{t('changePassword')}</button>
      </form>
    </main>
  )
}
