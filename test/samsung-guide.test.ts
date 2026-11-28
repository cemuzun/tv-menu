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

  test('store signing uses the author certificate and Return exits through a confirm dialog', () => {
    const player = readFileSync(new URL('../player/player.js', import.meta.url), 'utf8')
    const awake = readFileSync(new URL('../player/awake.js', import.meta.url), 'utf8')
    const config = readFileSync(new URL('../tizen/config.xml', import.meta.url), 'utf8')
    expect(player).toContain('showExitConfirm')
    expect(player).toContain('https://vitrin.cberkuzun.workers.dev')
    expect(player).toContain('visibilitychange')
    expect(awake).toContain('setScreenSaver')
    expect(awake).not.toContain("'Exit'")
    expect(config).toContain('required_version="4.0"')
    expect(config).toContain('package="vitrinmenu"')
    expect(config).toContain('background-support="disable"')
    expect(config).not.toContain('application.launch')
    const privacy = readFileSync(new URL('../public/gizlilik.html', import.meta.url), 'utf8')
    expect(privacy).toContain('4 haneli ekran şifresi')
    expect(privacy).toContain('last menu manifest')
    expect(privacy).toContain('Cem Berk Uzun')
    expect(privacy).toContain('cberkuzun@gmail.com')
    expect(privacy).not.toContain('[DESTEK E-POSTASI]')
    const workflow = readFileSync(new URL('../.github/workflows/tizen-wgt.yml', import.meta.url), 'utf8')
    expect(workflow).toContain('gnome-keyring')
    expect(workflow).toContain('TIZEN_DISTRIBUTOR_P12_BASE64')
    expect(workflow).toContain('scripts/tizen-ci-sign.sh')
    expect(workflow).toContain('vitrin-tizen-unsigned')
    expect(workflow).toContain('tizen-store-sign.sh')
    expect(workflow).toContain('same one')
  })
})
