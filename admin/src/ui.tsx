import { useEffect, useState, type ReactNode } from 'react'
import { ApiError } from './api'
import type { Lang } from './i18n'

export function usePath(): { path: string; go: (to: string) => void } {
  const [path, setPath] = useState(window.location.pathname)
  const [, setSearch] = useState(window.location.search)
  useEffect(() => {
    const onPop = () => {
      setPath(window.location.pathname)
      setSearch(window.location.search)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  function go(to: string): void {
    window.history.pushState({}, '', to)
    setPath(window.location.pathname)
    setSearch(window.location.search)
  }
  return { path, go }
}

export function explain(t: (key: string) => string, error: unknown): string {
  if (error instanceof ApiError) {
    const key = `err.${error.code}`
    const translated = t(key)
    if (translated !== key) return translated
    return error.message
  }
  return t('err.generic')
}

export function formatSeen(iso: string | null, neverLabel: string, lang: Lang): string {
  if (!iso) return neverLabel
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return neverLabel
  return date.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function Banner({ message }: { message: string | null }) {
  if (!message) return null
  return <div className="banner">{message}</div>
}

export function Modal({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>{title}</h2>
          <button type="button" className="secondary" onClick={onClose}>{closeLabel}</button>
        </div>
        {children}
      </div>
    </div>
  )
}
