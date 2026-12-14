/* Fullscreen menu player shared by the browser, Android TV WebView, and Tizen. */
(function () {
  var STR = {
    tr: {
      kicker: 'Vitrin',
      setup: 'Bu ekranın menüsü',
      screenId: 'Ekran kimliği',
      password: 'Ekran şifresi',
      scan: 'QR kodu telefonla okutun. Şifreyi sitede yazın.',
      settings: 'Ayarlar',
      close: 'Kapat',
      server: 'Sunucu adresi',
      saveServer: 'Bağlan',
      serverHelp: 'Panelin adresini yazın. Örnek: https://vitrin.hesabiniz.workers.dev',
      empty: 'Menü henüz boş. Kimlik ile fiyatları ekleyin.',
      suspended: 'Bu ekranın aboneliği durduruldu.',
      removed: 'Bu ekran kaldırıldı.',
      newId: 'Yeni ekran kimliği',
      resetHint: 'Yeni kimlik bu televizyonu işletmeden ayırır. Emin olmak için bir kez daha basın.',
      offline: 'Bağlantı yok · son menü gösteriliyor',
      soldOut: 'Tükendi',
      awakeOk: 'Ekran uyanık',
      awakeWarn: 'TV ayarını kontrol edin',
      awakeBad: 'Ekran uyanık kalamıyor',
      reassert: 'Uyanıklığı yenile',
      log: 'Uyanıklık kaydı',
      keepScreenOn: 'FLAG_KEEP_SCREEN_ON',
      wakeLock: 'Wake lock',
      foregroundService: 'Ön plan servisi',
      tizenPower: 'tizen.power SCREEN_NORMAL',
      tizenScreensaver: 'setScreenSaver OFF',
      webWakeLock: 'Tarayıcı Wake Lock',
      screensaverSetting: 'Sistem ekran koruyucusu',
      screenTimeout: 'Uyku zamanlayıcısı',
      hdmiCecAutoOff: 'HDMI-CEC otomatik kapatma',
      batteryUnrestricted: 'Pil kısıtı yok',
      unknown: 'okunamadı',
      off: 'kapalı',
      on: 'açık',
      exitTitle: 'Uygulamadan çıkılsın mı?',
      exitBody: 'Menü kapanır. Televizyonu açınca Vitrin yine menüyü gösterir.',
      exitYes: 'Evet, çık',
      exitNo: 'Hayır',
    },
    en: {
      kicker: 'Vitrin',
      setup: 'This screen’s menu',
      screenId: 'Screen ID',
      password: 'Screen password',
      scan: 'Scan the QR code, then type the password on the site.',
      settings: 'Settings',
      close: 'Close',
      server: 'Server address',
      saveServer: 'Connect',
      serverHelp: 'Enter the panel URL. Example: https://vitrin.your-account.workers.dev',
      empty: 'The menu is empty. Add prices with the ID above.',
      suspended: 'This screen’s subscription is paused.',
      removed: 'This screen was removed.',
      newId: 'New screen identity',
      resetHint: 'A new identity detaches this TV. Press once more to confirm.',
      offline: 'Offline · showing the last menu',
      soldOut: 'Sold out',
      awakeOk: 'Screen staying on',
      awakeWarn: 'Check a TV setting',
      awakeBad: 'Cannot keep the screen on',
      reassert: 'Re-assert awake',
      log: 'Awake log',
      keepScreenOn: 'FLAG_KEEP_SCREEN_ON',
      wakeLock: 'Wake lock',
      foregroundService: 'Foreground service',
      tizenPower: 'tizen.power SCREEN_NORMAL',
      tizenScreensaver: 'setScreenSaver OFF',
      webWakeLock: 'Browser Wake Lock',
      screensaverSetting: 'System screensaver',
      screenTimeout: 'Sleep timer',
      hdmiCecAutoOff: 'HDMI-CEC auto off',
      batteryUnrestricted: 'Battery unrestricted',
      unknown: 'unreadable',
      off: 'off',
      on: 'on',
      exitTitle: 'Leave the app?',
      exitBody: 'The menu closes. Vitrin shows it again the next time the TV opens the app.',
      exitYes: 'Yes, leave',
      exitNo: 'No',
    },
  }

  var lang = localStorage.getItem('vitrin.lang') === 'en' ? 'en' : 'tr'
  var state = null
  var manifest = null
  var stale = false
  var settingsOpen = false
  var resetArmed = false
  var slide = 0
  var slideTimer = null
  var liveSocket = null
  var liveAttempt = 0
  var liveTimer = null
  var lastMode = ''
  var FALLBACK_MS = 15 * 60 * 1000
  var pollTimer = null
  var heartTimer = null
  var resetting = false
  var shownRevision = ''
  var imageUrls = ''

  function t(key) {
    var pack = STR[lang] || STR.tr
    return pack[key] || STR.tr[key] || key
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    })
  }

  function storageGet(key) {
    try {
      if (window.VitrinNative && VitrinNative.getItem) {
        var nativeValue = VitrinNative.getItem(key)
        if (nativeValue) return nativeValue
      }
    } catch (e) {}
    try {
      return localStorage.getItem(key)
    } catch (e2) {
      return null
    }
  }

  function storageSet(key, value) {
    try {
      if (window.VitrinNative && VitrinNative.setItem) VitrinNative.setItem(key, value)
    } catch (e) {}
    try {
      localStorage.setItem(key, value)
    } catch (e2) {}
  }

  function storageRemove(key) {
    try {
      if (window.VitrinNative && VitrinNative.removeItem) VitrinNative.removeItem(key)
    } catch (e) {}
    try {
      localStorage.removeItem(key)
    } catch (e2) {}
  }

  function loadState() {
    try {
      return JSON.parse(storageGet('vitrin.device') || 'null')
    } catch (e) {
      return null
    }
  }

  function saveState() {
    storageSet('vitrin.device', JSON.stringify(state))
  }

  function isHttpPage() {
    return location.protocol === 'http:' || location.protocol === 'https:'
  }

  function serverUrl() {
    if (state && state.serverUrl) return state.serverUrl.replace(/\/$/, '')
    if (isHttpPage()) return location.origin
    var fromQuery = new URLSearchParams(location.search).get('server')
    if (fromQuery) return fromQuery.replace(/\/$/, '')
    var saved = storageGet('vitrin.server')
    if (saved) return saved.replace(/\/$/, '')
    if (!isHttpPage()) return 'https://vitrin.cberkuzun.workers.dev'
    return ''
  }

  function hexColor(value, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(value || '') ? value : fallback
  }

  function money(cents, currency) {
    var amount = (Number(cents) || 0) / 100
    try {
      return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', {
        style: 'currency',
        currency: currency || 'TRY',
      }).format(amount)
    } catch (e) {
      return amount.toFixed(2) + ' ' + (currency || '')
    }
  }

  function idb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        resolve(null)
        return
      }
      var req = indexedDB.open('vitrin', 1)
      req.onupgradeneeded = function () {
        req.result.createObjectStore('images')
      }
      req.onsuccess = function () {
        resolve(req.result)
      }
      req.onerror = function () {
        reject(req.error)
      }
    })
  }

  function cacheGet(url) {
    return idb().then(function (db) {
      if (!db) return null
      return new Promise(function (resolve) {
        var tx = db.transaction('images', 'readonly')
        var req = tx.objectStore('images').get(url)
        req.onsuccess = function () {
          resolve(req.result || null)
        }
        req.onerror = function () {
          resolve(null)
        }
      })
    })
  }

  function cachePut(url, blob) {
    return idb().then(function (db) {
      if (!db) return
      var tx = db.transaction('images', 'readwrite')
      tx.objectStore('images').put(blob, url)
    })
  }

  function paintCached(img, url) {
    if (!url) return
    cacheGet(url).then(function (blob) {
      if (blob) img.src = URL.createObjectURL(blob)
      else img.src = url
    }).catch(function () {
      img.src = url
    })
  }

  function warmImages(urls) {
    urls.forEach(function (url) {
      fetch(url)
        .then(function (res) {
          if (!res.ok) return null
          return res.blob()
        })
        .then(function (blob) {
          if (blob) return cachePut(url, blob)
        })
        .catch(function () {})
    })
  }

  function checkLabel(check) {
    var name = t(check.id)
    var extra = ''
    if (check.id === 'screenTimeout' && check.detail) {
      var ms = Number(check.detail)
      if (isFinite(ms) && ms > 0 && ms < 2147483647) extra = ' · ' + Math.round(ms / 60000) + ' dk'
      else extra = ' · ' + t('off')
    } else if (check.detail === 'unknown') extra = ' · ' + t('unknown')
    else if (check.detail === '1') extra = ' · ' + t('on')
    else if (check.detail === '0') extra = ' · ' + t('off')
    else if (check.detail && check.id === 'tizenScreensaver') extra = ' · ' + check.detail
    return name + extra
  }

  function awakeSummary(report) {
    var bad = false
    var warn = false
    var nativeHold = false
    report.checks.forEach(function (check) {
      if (check.id === 'keepScreenOn' || check.id === 'wakeLock' || check.id === 'tizenPower') {
        if (check.ok) nativeHold = true
      }
      if (!check.ok && (check.id === 'screensaverSetting' || check.id === 'screenTimeout' || check.id === 'hdmiCecAutoOff' || check.id === 'batteryUnrestricted' || check.id === 'tizenScreensaver')) {
        warn = true
      }
    })
    if ((report.platform === 'android' || report.platform === 'tizen') && !nativeHold) bad = true
    if (report.platform === 'web') {
      var web = report.checks.filter(function (check) {
        return check.id === 'webWakeLock'
      })[0]
      if (!web || !web.ok) warn = true
    }
    return { bad: bad, warn: warn && !bad }
  }

  function renderAwakeChip() {
    var chip = document.getElementById('awake-chip')
    if (!window.VitrinAwake) return
    var report = VitrinAwake.report()
    var summary = awakeSummary(report)
    chip.className = summary.bad ? 'bad' : summary.warn ? 'warn' : ''
    chip.textContent = summary.bad ? t('awakeBad') : summary.warn ? t('awakeWarn') : t('awakeOk')
  }

  function renderSettings() {
    var root = document.getElementById('settings')
    if (!settingsOpen) {
      root.hidden = true
      root.innerHTML = ''
      return
    }
    root.hidden = false
    var report = window.VitrinAwake ? VitrinAwake.report() : { checks: [], log: [] }
    var checks = report.checks
      .map(function (check) {
        return (
          '<div class="check"><span>' +
          esc(checkLabel(check)) +
          '</span><span class="' +
          (check.ok ? 'ok' : 'no') +
          '">' +
          (check.ok ? 'OK' : '!') +
          '</span></div>'
        )
      })
      .join('')
    var creds = ''
    if (state && state.publicId) {
      creds =
        '<p data-testid="screen-id"><span class="kicker">' +
        esc(t('screenId')) +
        '</span><br><b>' +
        esc(state.publicId) +
        '</b></p><p data-testid="screen-password"><span class="kicker">' +
        esc(t('password')) +
        '</span><br><b>' +
        esc(state.password) +
        '</b></p>'
    }
    root.innerHTML =
      '<h2>' +
      esc(t('settings')) +
      '</h2><div class="grid"><div>' +
      creds +
      checks +
      '<p><button type="button" id="reassert">' +
      esc(t('reassert')) +
      '</button><button type="button" id="close-settings">' +
      esc(t('close')) +
      '</button><button type="button" id="new-id">' +
      esc(t('newId')) +
      '</button></p><p class="fine">' +
      esc(resetArmed ? t('resetHint') : '') +
      '</p><h3>' +
      esc(t('log')) +
      '</h3><pre id="awake-log" data-testid="awake-log">' +
      esc((report.log || []).join('\n')) +
      '</pre></div><div class="qr" id="settings-qr"></div></div>'
    var qr = document.getElementById('settings-qr')
    if (qr && state && state.qrSvg) qr.innerHTML = state.qrSvg
    document.getElementById('close-settings').onclick = function () {
      settingsOpen = false
      resetArmed = false
      renderSettings()
    }
    document.getElementById('reassert').onclick = function () {
      if (window.VitrinAwake) VitrinAwake.kick()
      renderSettings()
      renderAwakeChip()
    }
    document.getElementById('new-id').onclick = function () {
      if (!resetArmed) {
        resetArmed = true
        renderSettings()
        return
      }
      resetIdentity()
    }
  }

  function grouped(items) {
    var groups = []
    var index = {}
    items.forEach(function (item) {
      var key = item.category || ''
      if (index[key] == null) {
        index[key] = groups.length
        groups.push({ category: key, items: [] })
      }
      groups[index[key]].items.push(item)
    })
    return groups
  }

  function renderStage() {
    var stage = document.getElementById('stage')
    if (!manifest) {
      stage.innerHTML = ''
      return
    }
    document.body.setAttribute('data-orientation', manifest.screen && manifest.screen.orientation === 'portrait' ? 'portrait' : 'landscape')
    document.body.setAttribute('data-fit', manifest.screen && manifest.screen.fit === 'cover' ? 'cover' : 'contain')
    var imageMode = Boolean(manifest.menu && manifest.menu.mode === 'IMAGES' && manifest.menu.images && manifest.menu.images.length)
    document.body.setAttribute('data-mode', imageMode ? 'images' : 'board')
    if (imageMode && lastMode !== 'images' && window.VitrinAwake) VitrinAwake.kick()
    lastMode = imageMode ? 'images' : 'board'
    if (manifest.removed) {
      stage.innerHTML = '<section class="message"><div><p class="kicker">Vitrin</p><h1>' + esc(t('removed')) + '</h1></div></section>'
      return
    }
    if (manifest.suspended) {
      stage.innerHTML = '<section class="message"><div><p class="kicker">Vitrin</p><h1>' + esc(t('suspended')) + '</h1></div></section>'
      return
    }
    var menu = manifest.menu
    var images = menu && menu.images ? menu.images : []
    var items = menu && menu.items ? menu.items : []
    var showQr = imageMode ? false : !manifest.screen || manifest.screen.showQr !== false
    if ((!menu || (images.length === 0 && items.length === 0)) && state) {
      var setupName = manifest.screen && manifest.screen.name ? manifest.screen.name : ''
      stage.innerHTML =
        '<section class="setup"><div><p class="kicker">' +
        esc(t('kicker')) +
        '</p>' +
        (setupName ? '<p class="screen-name" data-testid="screen-name">' + esc(setupName) + '</p>' : '') +
        '<h1>' +
        esc(t('setup')) +
        '</h1><p class="fine">' +
        esc(t('empty')) +
        '</p><div class="creds"><div data-testid="screen-id"><span class="kicker">' +
        esc(t('screenId')) +
        '</span><b>' +
        esc(state.publicId) +
        '</b></div><div data-testid="screen-password"><span class="kicker">' +
        esc(t('password')) +
        '</span><b>' +
        esc(state.password) +
        '</b></div></div></div><div class="qr" id="setup-qr"><p>' +
        esc(t('scan')) +
        '</p><p class="fine">' +
        esc(state.editUrl || '') +
        '</p></div></section>'
      if (state.qrSvg) document.getElementById('setup-qr').insertAdjacentHTML('afterbegin', state.qrSvg)
      return
    }
    if (menu && menu.mode === 'IMAGES' && images.length) {
      stage.innerHTML =
        '<div class="slides">' +
        images
          .map(function (image, i) {
            return '<img alt="" data-src="' + esc(image.url) + '" class="' + (i === slide % images.length ? 'on' : '') + '">'
          })
          .join('') +
        (showQr && state && state.qrSvg ? '<div class="qr live-qr">' + state.qrSvg + '</div>' : '') +
        '</div>'
      Array.prototype.forEach.call(stage.querySelectorAll('img'), function (img) {
        paintCached(img, img.getAttribute('data-src'))
      })
      return
    }
    var accent = hexColor(menu && menu.accentColor, '#e07a4c')
    var bg = hexColor(menu && menu.backgroundColor, '#141210')
    var fg = hexColor(menu && menu.textColor, '#f4efe6')
    var html = grouped(items)
      .map(function (group) {
        return (
          '<section class="cat"><h2>' +
          esc(group.category || ' ') +
          '</h2>' +
          group.items
            .map(function (item) {
              return (
                '<div class="item' +
                (item.available ? '' : ' off') +
                '"><div class="name">' +
                esc(item.name) +
                (item.available ? '' : ' · ' + esc(t('soldOut'))) +
                '</div><div class="price" data-testid="item-price">' +
                esc(money(item.priceCents, menu.currency)) +
                '</div>' +
                (item.description ? '<div class="desc">' + esc(item.description) + '</div>' : '') +
                '</div>'
              )
            })
            .join('') +
          '</section>'
        )
      })
      .join('')
    stage.innerHTML =
      '<section class="board" style="--accent:' +
      accent +
      ';--bg:' +
      bg +
      ';--fg:' +
      fg +
      '"><header><div><p class="kicker">' +
      esc(t('kicker')) +
      '</p><h1>' +
      esc((menu && (menu.title || menu.name)) || '') +
      '</h1></div></header><div class="cats">' +
      html +
      '</div><footer class="foot"><span>' +
      esc(manifest.screen ? manifest.screen.name : '') +
      '</span>' +
      (showQr && state && state.qrSvg ? '<div class="qr">' + state.qrSvg + '</div>' : '') +
      '</footer></section>'
  }

  function render() {
    renderStage()
    renderAwakeChip()
    var existing = document.querySelector('.ribbon')
    if (stale) {
      if (!existing) {
        var ribbon = document.createElement('div')
        ribbon.className = 'ribbon'
        ribbon.textContent = t('offline')
        document.body.appendChild(ribbon)
      }
    } else if (existing) existing.remove()
  }

  function applyManifest(next) {
    if (next && next.removed) {
      if (!resetting) resetIdentity()
      return
    }
    var urls = next.menu && next.menu.images ? next.menu.images.map(function (image) { return image.url }).join('|') : ''
    if (urls !== imageUrls) {
      imageUrls = urls
      slide = 0
    }
    manifest = next
    storageSet('vitrin.manifest', JSON.stringify(next))
    if (next.manifestUrl && state && next.manifestUrl !== state.manifestUrl) {
      state.manifestUrl = next.manifestUrl
      saveState()
    }
    if (next.revision !== shownRevision) {
      shownRevision = next.revision
      if (next.menu && next.menu.images) warmImages(next.menu.images.map(function (image) { return image.url }))
      render()
      armSlideshow()
    } else renderAwakeChip()
  }

  function armSlideshow() {
    if (slideTimer) clearInterval(slideTimer)
    slideTimer = null
    if (!manifest || !manifest.menu || manifest.menu.mode !== 'IMAGES') return
    var images = manifest.menu.images || []
    if (images.length < 2) return
    var seconds = (manifest.screen && manifest.screen.slideshowIntervalSec) || 10
    slideTimer = setInterval(function () {
      var nodes = document.querySelectorAll('.slides img')
      if (!nodes.length) return
      nodes[slide % nodes.length].className = ''
      slide = (slide + 1) % nodes.length
      nodes[slide].className = 'on'
    }, Math.max(3, seconds) * 1000)
  }

  function poll() {
    if (!state || !state.manifestUrl) return
    fetch(state.manifestUrl, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('manifest ' + res.status)
        return res.json()
      })
      .then(function (body) {
        stale = false
        applyManifest(body)
      })
      .catch(function () {
        stale = true
        if (!manifest) {
          try {
            var cached = JSON.parse(storageGet('vitrin.manifest') || 'null')
            if (cached) manifest = cached
          } catch (e) {}
        }
        render()
      })
  }

  function checkAppUpdate() {
    if (!window.VitrinNative || !VitrinNative.versionCode || !VitrinNative.offerUpdate) return
    var server = serverUrl()
    if (!server) return
    var current = Number(VitrinNative.versionCode())
    if (!current) return
    fetch(server + '/api/app/version', { cache: 'no-store' })
      .then(function (res) {
        return res.ok ? res.json() : null
      })
      .then(function (body) {
        if (!body || Number(body.versionCode) <= current) return
        VitrinNative.offerUpdate(body.apkUrl || server + '/apk')
      })
      .catch(function () {})
  }

  function heartbeat() {
    if (liveSocket && liveSocket.readyState === 1) return
    if (!state || !state.deviceToken) return
    fetch(serverUrl() + '/api/player/heartbeat', {
      method: 'POST',
      headers: { authorization: 'Device ' + state.deviceToken },
    }).catch(function () {})
  }

  function liveUrl() {
    var http = serverUrl()
    if (!http || !state || !state.publicId) return ''
    return http.replace(/^http/, 'ws') + '/api/live/' + encodeURIComponent(state.publicId) + '?role=player'
  }

  function scheduleLive() {
    if (liveTimer) clearTimeout(liveTimer)
    var delay = Math.min(30000, 1000 * Math.pow(2, liveAttempt))
    liveAttempt += 1
    liveTimer = setTimeout(connectLive, delay)
  }

  function connectLive() {
    var url = liveUrl()
    if (!url || !window.WebSocket) return
    if (liveSocket && (liveSocket.readyState === 0 || liveSocket.readyState === 1)) return
    try {
      liveSocket = new WebSocket(url)
    } catch (error) {
      scheduleLive()
      return
    }
    liveSocket.onopen = function () {
      liveAttempt = 0
      poll()
    }
    liveSocket.onmessage = function (event) {
      var data = {}
      try {
        data = JSON.parse(event.data)
      } catch (error) {}
      if (data.type === 'showCode') {
        showPairing(Number(data.seconds) || 150)
        return
      }
      if (data.type === 'credentials' && state && typeof data.password === 'string') {
        state.password = data.password
        saveState()
        if (document.getElementById('pair-overlay')) showPairing(30)
        return
      }
      if (!data.type || data.type === 'manifest') poll()
    }
    liveSocket.onclose = function () {
      liveSocket = null
      scheduleLive()
    }
    liveSocket.onerror = function () {
      try {
        liveSocket.close()
      } catch (error) {}
    }
  }

  function armLoops() {
    if (pollTimer) clearInterval(pollTimer)
    if (heartTimer) clearInterval(heartTimer)
    poll()
    heartbeat()
    checkAppUpdate()
    pollTimer = setInterval(poll, FALLBACK_MS)
    heartTimer = setInterval(heartbeat, FALLBACK_MS)
    connectLive()
  }

  function afterBootstrap(body) {
    state = {
      serverUrl: serverUrl(),
      publicId: body.publicId,
      password: body.password,
      deviceToken: body.deviceToken,
      editUrl: body.editUrl,
      manifestUrl: body.manifestUrl,
      pollIntervalMs: body.pollIntervalMs,
      heartbeatMs: body.heartbeatMs,
      qrSvg: body.qrSvg,
    }
    saveState()
    storageSet('vitrin.server', state.serverUrl)
    resetting = false
    armLoops()
  }

  function bootstrap() {
    var server = serverUrl()
    if (!server) {
      showServerForm()
      return
    }
    fetch(server + '/api/player/bootstrap', { method: 'POST' })
      .then(function (res) {
        if (!res.ok) throw new Error('bootstrap failed')
        return res.json()
      })
      .then(afterBootstrap)
      .catch(function (error) {
        var stage = document.getElementById('stage')
        stage.innerHTML = '<section class="message"><div><h1>' + esc(t('offline')) + '</h1><p>' + esc(String(error)) + '</p></div></section>'
      })
  }

  function showServerForm() {
    var stage = document.getElementById('stage')
    stage.innerHTML =
      '<form class="server-form" id="server-form"><p class="kicker">Vitrin</p><h1>' +
      esc(t('server')) +
      '</h1><p class="fine">' +
      esc(t('serverHelp')) +
      '</p><input id="server-input" data-testid="server-url" autocomplete="url" placeholder="https://" /><button type="submit">' +
      esc(t('saveServer')) +
      '</button></form>'
    document.getElementById('server-form').onsubmit = function (event) {
      event.preventDefault()
      var value = document.getElementById('server-input').value.trim().replace(/\/$/, '')
      if (!/^https?:\/\//.test(value)) return
      storageSet('vitrin.server', value)
      state = { serverUrl: value }
      bootstrap()
    }
  }

  function resetIdentity() {
    resetting = true
    var finish = function () {
      storageRemove('vitrin.device')
      storageRemove('vitrin.manifest')
      state = { serverUrl: serverUrl() }
      manifest = null
      shownRevision = ''
      settingsOpen = false
      resetArmed = false
      bootstrap()
    }
    if (state && state.deviceToken) {
      fetch(serverUrl() + '/api/player/reset', {
        method: 'POST',
        headers: { authorization: 'Device ' + state.deviceToken },
      }).then(finish, finish)
    } else finish()
  }

  function openSettings() {
    settingsOpen = !settingsOpen
    resetArmed = false
    renderSettings()
  }

  var pairTimer = null
  var holdTimer = null

  function hidePairing() {
    if (pairTimer) clearTimeout(pairTimer)
    pairTimer = null
    var overlay = document.getElementById('pair-overlay')
    if (overlay) overlay.remove()
  }

  function showPairing(seconds) {
    if (!state || !state.publicId) return
    hidePairing()
    var overlay = document.createElement('section')
    overlay.id = 'pair-overlay'
    overlay.className = 'setup pair-overlay'
    overlay.innerHTML =
      '<div><p class="kicker">Vitrin</p><h1>' +
      esc(t('setup')) +
      '</h1><div class="creds"><div data-testid="screen-id"><span class="kicker">' +
      esc(t('screenId')) +
      '</span><b>' +
      esc(state.publicId) +
      '</b></div><div data-testid="screen-password"><span class="kicker">' +
      esc(t('password')) +
      '</span><b>' +
      esc(state.password || '') +
      '</b></div></div><button type="button" id="pair-dismiss">' +
      esc(t('close')) +
      '</button></div><div class="qr" id="pair-qr"><p>' +
      esc(t('scan')) +
      '</p><p class="fine">' +
      esc(state.editUrl || '') +
      '</p></div>'
    document.body.appendChild(overlay)
    if (state.qrSvg) document.getElementById('pair-qr').insertAdjacentHTML('afterbegin', state.qrSvg)
    document.getElementById('pair-dismiss').onclick = hidePairing
    var stay = Math.max(5, Number(seconds) || 30)
    pairTimer = setTimeout(hidePairing, stay * 1000)
  }

  function centerKey(event) {
    var key = event.key || ''
    var code = event.keyCode
    return key === 'Enter' || key === 'OK' || key === 'Accept' || code === 13 || code === 23 || code === 66
  }

  function isReturnKey(event) {
    var key = event.key || ''
    var code = event.keyCode
    return key === 'XF86Back' || key === 'Back' || code === 10009
  }

  function hideExitConfirm() {
    var box = document.getElementById('exit-confirm')
    if (box) box.remove()
  }

  function leaveApp() {
    try {
      if (window.tizen && tizen.application && tizen.application.getCurrentApplication) {
        tizen.application.getCurrentApplication().exit()
      }
    } catch (error) {}
  }

  function showExitConfirm() {
    if (document.getElementById('exit-confirm')) return
    var box = document.createElement('section')
    box.id = 'exit-confirm'
    box.className = 'exit-confirm'
    box.setAttribute('role', 'dialog')
    box.innerHTML =
      '<div><h1>' +
      esc(t('exitTitle')) +
      '</h1><p>' +
      esc(t('exitBody')) +
      '</p><button type="button" id="exit-yes">' +
      esc(t('exitYes')) +
      '</button><button type="button" id="exit-no">' +
      esc(t('exitNo')) +
      '</button></div>'
    document.body.appendChild(box)
    document.getElementById('exit-yes').onclick = leaveApp
    document.getElementById('exit-no').onclick = hideExitConfirm
    document.getElementById('exit-yes').focus()
  }

  function menuKey(event) {
    var key = event.key || ''
    var code = event.keyCode
    return key === 'Menu' || key === 'ContextMenu' || key === 'XF86Menu' || code === 18 || code === 82 || code === 1013
  }

  document.addEventListener('keydown', function (event) {
    if (menuKey(event)) {
      if (event.repeat) return
      event.preventDefault()
      showPairing(30)
      return
    }
    if (isReturnKey(event)) {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return
      event.preventDefault()
      if (document.getElementById('pair-overlay')) {
        hidePairing()
        return
      }
      if (settingsOpen) {
        settingsOpen = false
        renderSettings()
        return
      }
      if (document.getElementById('exit-confirm')) {
        hideExitConfirm()
        return
      }
      showExitConfirm()
      return
    }
    if (!centerKey(event)) return
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return
    if (event.repeat || holdTimer) return
    holdTimer = setTimeout(function () {
      holdTimer = null
      showPairing(30)
    }, 700)
  })

  document.addEventListener('keyup', function (event) {
    if (!centerKey(event)) return
    if (holdTimer) clearTimeout(holdTimer)
    holdTimer = null
  })

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (slideTimer) clearInterval(slideTimer)
      slideTimer = null
      return
    }
    if (manifest) armSlideshow()
    if (window.VitrinAwake) VitrinAwake.kick()
  })

  document.getElementById('awake-chip').onclick = openSettings

  state = loadState()
  if (window.VitrinAwake) VitrinAwake.start()
  renderAwakeChip()
  setInterval(function () {
    renderAwakeChip()
    if (settingsOpen) renderSettings()
  }, 5000)

  if (!state || !state.deviceToken) {
    if (!serverUrl()) showServerForm()
    else bootstrap()
  } else {
    try {
      manifest = JSON.parse(storageGet('vitrin.manifest') || 'null')
      if (manifest) {
        shownRevision = manifest.revision
        render()
        armSlideshow()
      }
    } catch (e) {}
    armLoops()
  }
})()
