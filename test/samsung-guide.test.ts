import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

describe('samsung install path', () => {
  test('the landing page sends Samsung owners to the installed app and the stick', () => {
    const guide = readFileSync(new URL('../admin/src/pages/Install.tsx', import.meta.url), 'utf8')
    const samsung = guide.slice(guide.indexOf('installSamsung'))
    expect(samsung).toContain('/kurulum/samsung.html')
    expect(samsung).toContain('installSamsungStick')
    expect(samsung).not.toContain('/play/')
    expect(samsung).not.toContain('installBrowser')
  })

  test('the Turkish guide names the certificate secrets and does not pretend a browser install works', () => {
    const doc = readFileSync(new URL('../docs/samsung-kurulum.md', import.meta.url), 'utf8')
    for (const line of [
      'TIZEN_AUTHOR_P12_BASE64',
      'TIZEN_AUTHOR_PASSWORD',
      'TIZEN_DISTRIBUTOR_P12_BASE64',
      'TIZEN_DISTRIBUTOR_PASSWORD',
      'DUID',
      'sdb connect',
      'Seller Office',
      'HDMI',
    ]) {
      expect(doc).toContain(line)
    }
    expect(doc).not.toContain('/play/')
  })

  test('CI signs only when both Samsung certificates are present', () => {
    const workflow = readFileSync(new URL('../.github/workflows/tizen-wgt.yml', import.meta.url), 'utf8')
    expect(workflow).toContain('TIZEN_DISTRIBUTOR_P12_BASE64')
    expect(workflow).toContain('scripts/tizen-ci-sign.sh')
    expect(workflow).toContain('vitrin-tizen-unsigned')
    expect(workflow).toContain('A TV will not install it')
  })
})
