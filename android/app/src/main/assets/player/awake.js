/* Vitrin screen-awake self-check. Loaded before player.js on every TV shell. */
(function () {
  var log = []
  var webLock = null
  var tizenPower = false
  var tizenScreensaver = 'missing'
  var started = false

  function push(message) {
    var stamp = new Date().toISOString().slice(11, 19)
    var line = stamp + ' ' + message
    log.push(line)
    if (log.length > 24) log.shift()
    try {
      console.log('[VitrinAwake] ' + line)
    } catch (e) {}
    try {
      localStorage.setItem('vitrin.awakeLog', JSON.stringify(log))
    } catch (e2) {}
  }

  try {
    var saved = JSON.parse(localStorage.getItem('vitrin.awakeLog') || '[]')
    if (saved && saved.splice) log = saved.slice(-24)
  } catch (e) {}

  function requestWebLock() {
    if (!navigator.wakeLock || !navigator.wakeLock.request) {
      return Promise.resolve(false)
    }
    if (webLock) return Promise.resolve(true)
    return navigator.wakeLock
      .request('screen')
      .then(function (sentinel) {
        webLock = sentinel
        push('Wake Lock API acquired')
        sentinel.addEventListener('release', function () {
          webLock = null
          push('Wake Lock API released by the system')
        })
        return true
      })
      .catch(function (error) {
        push('Wake Lock API denied: ' + error)
        return false
      })
  }

  function registerTizenKeys() {
    try {
      if (window.tizen && tizen.tvinputdevice && tizen.tvinputdevice.registerKeyBatch) {
        tizen.tvinputdevice.registerKeyBatch(['Menu', 'Exit', 'Info'])
        push('tizen.tvinputdevice.registerKeyBatch(Menu, Exit, Info)')
      }
    } catch (error) {
      push('registerKeyBatch failed: ' + error)
    }
  }

  function tizenTick() {
    if (!window.tizen && !window.webapis) return
    registerTizenKeys()
    try {
      if (window.tizen && tizen.power && tizen.power.request) {
        tizen.power.request('SCREEN', 'SCREEN_NORMAL')
        if (tizen.power.turnScreenOn) tizen.power.turnScreenOn()
        if (!tizenPower) push('tizen.power.request(SCREEN, SCREEN_NORMAL) ok')
        tizenPower = true
      }
    } catch (error) {
      tizenPower = false
      push('tizen.power.request failed: ' + error)
    }
    try {
      if (window.webapis && webapis.appcommon && webapis.appcommon.setScreenSaver) {
        var off = 0
        var states = webapis.appcommon.AppCommonScreenSaverState
        if (states && states.SCREEN_SAVER_OFF !== undefined) off = states.SCREEN_SAVER_OFF
        webapis.appcommon.setScreenSaver(
          off,
          function () {
            if (tizenScreensaver !== 'ok') push('webapis.appcommon.setScreenSaver OFF ok')
            tizenScreensaver = 'ok'
          },
          function (error) {
            tizenScreensaver = 'failed'
            push('setScreenSaver failed: ' + JSON.stringify(error))
          },
        )
      }
    } catch (error2) {
      tizenScreensaver = 'failed'
      push('setScreenSaver threw: ' + error2)
    }
  }

  function nativeReport() {
    try {
      if (window.VitrinNative && VitrinNative.awakeReport) return JSON.parse(VitrinNative.awakeReport())
    } catch (error) {
      push('native awake report failed: ' + error)
    }
    return null
  }

  function report() {
    var native = nativeReport()
    var checks = native && native.checks ? native.checks.slice() : []
    checks.push({ id: 'webWakeLock', ok: !!webLock })
    if (window.tizen || window.webapis) {
      checks.push({ id: 'tizenPower', ok: tizenPower })
      checks.push({
        id: 'tizenScreensaver',
        ok: tizenScreensaver === 'ok',
        detail: tizenScreensaver,
      })
    }
    var warnings = native && native.warnings ? native.warnings.slice() : []
    if ((window.tizen || window.webapis) && !tizenPower) warnings.push('tizenPower')
    if ((window.tizen || window.webapis) && tizenScreensaver === 'failed') warnings.push('tizenScreensaver')
    var mergedLog = log.slice()
    if (native && native.log) mergedLog = native.log.concat(mergedLog).slice(-24)
    var platform = native && native.platform ? native.platform : window.tizen ? 'tizen' : 'web'
    return { platform: platform, checks: checks, warnings: warnings, log: mergedLog }
  }

  function kick() {
    push('re-assert')
    requestWebLock()
    tizenTick()
    try {
      if (window.VitrinNative && VitrinNative.reassertAwake) VitrinNative.reassertAwake()
    } catch (error) {
      push('native reassert failed: ' + error)
    }
  }

  function start() {
    if (started) {
      kick()
      return
    }
    started = true
    push('awake loop start')
    kick()
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        push('page visible, re-assert')
        kick()
      }
    })
    window.addEventListener('pageshow', function () {
      kick()
    })
    setInterval(kick, 60000)
  }

  window.VitrinAwake = { start: start, kick: kick, report: report, push: push }
})()
