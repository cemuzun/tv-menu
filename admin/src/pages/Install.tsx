import { useEffect, useState } from 'react'
import { api } from '../api'

type Release = { apkUrl: string; wgtUrl: string | null }

export function InstallGuide({ t }: { t: (key: string) => string }) {
  const [release, setRelease] = useState<Release>({ apkUrl: '/apk', wgtUrl: null })

  useEffect(() => {
    void api<Release>('/api/app/version')
      .then((body) => setRelease({ apkUrl: body.apkUrl || '/apk', wgtUrl: body.wgtUrl }))
      .catch(() => undefined)
  }, [])

  return (
    <section className="install" id="install" aria-label={t('installTitle')}>
      <h2>{t('installTitle')}</h2>
      <article className="card install-card">
        <h3>{t('installAndroid')}</h3>
        <p>{t('installAndroidHelp')}</p>
        <a className="block" href="/apk">{t('installDownload')}</a>
        <p className="install-url">
          <span>{t('installShortUrl')}</span>
          <a href={release.apkUrl}>{release.apkUrl}</a>
        </p>
        <p>{t('installDownloader')}</p>
      </article>
      <article className="card install-card">
        <h3>{t('installSamsung')}</h3>
        <p>{t('installSamsungHelp')}</p>
        <p>{t('installSamsungStick')}</p>
        <a className="block" href="/kurulum/samsung.html">{t('installSamsungSteps')}</a>
        {release.wgtUrl ? (
          <a className="block" href={release.wgtUrl}>{t('installWgt')}</a>
        ) : (
          <p>{t('installSamsungMissing')}</p>
        )}
      </article>
    </section>
  )
}
