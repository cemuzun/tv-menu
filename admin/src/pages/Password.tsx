import { useState, type FormEvent } from 'react'
import { api } from '../api'
import { Banner, ConfirmDialog, explain } from '../ui'

export function ResetPassword({
  userId,
  t,
  onDone,
  setError,
}: {
  userId: string
  t: (key: string) => string
  onDone: () => void
  setError: (value: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  if (!open) {
    return (
      <>
        <button type="button" className="secondary" onClick={() => setConfirming(true)}>
          {t('resetPassword')}
        </button>
        {confirming ? (
          <ConfirmDialog
            title={t('resetPassword')}
            body={t('resetPasswordConfirm')}
            confirmLabel={t('confirm')}
            cancelLabel={t('cancel')}
            onClose={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false)
              setOpen(true)
            }}
          />
        ) : null}
      </>
    )
  }
  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault()
        const password = String(new FormData(event.currentTarget).get('password') || '')
        setError(null)
        void api(`/api/users/${userId}/password`, { method: 'POST', body: JSON.stringify({ password }) })
          .then(() => {
            setOpen(false)
            onDone()
          })
          .catch((caught: unknown) => setError(explain(t, caught)))
      }}
    >
      <input name="password" type="text" minLength={8} required placeholder={t('newUserPassword')} aria-label={t('newUserPassword')} />
      <button type="submit">{t('save')}</button>
    </form>
  )
}

export function EmailEdit({
  userId,
  email,
  t,
  onDone,
  setError,
}: {
  userId: string
  email: string
  t: (key: string) => string
  onDone: () => void
  setError: (value: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        {t('editEmail')}
      </button>
    )
  }
  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault()
        const next = String(new FormData(event.currentTarget).get('email') || '')
        setError(null)
        void api(`/api/users/${userId}`, { method: 'PATCH', body: JSON.stringify({ email: next }) })
          .then(() => {
            setOpen(false)
            onDone()
          })
          .catch((caught: unknown) => setError(explain(t, caught)))
      }}
    >
      <input name="email" type="email" required defaultValue={email} aria-label={t('ownerEmail')} />
      <button type="submit">{t('save')}</button>
    </form>
  )
}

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
