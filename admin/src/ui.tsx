import { useEffect, useState } from 'react'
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
