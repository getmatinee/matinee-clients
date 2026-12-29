// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// The phone setup page the TV serves, one HTML file with its style and script inline and no request beyond the TV itself

import { setupWordmark } from './setupWordmark.generated'

type Translate = (key: string, vars?: Record<string, string | number>) => string

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

// Text the script fills in later travels as JSON inside a data block, where only a literal < could end the block early
function dataBlock(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

const STYLE = `
:root{--text:#f2efea;--muted:#c1b9b5;--primary:#b5502e;--gold:#e7be72;--surface:#211b1b;--border:rgba(242,239,234,.15);--error:#f2a48c;color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100svh;display:flex;padding:24px 16px;background:radial-gradient(ellipse at 50% 0%,#411918,transparent 75%),#100c0c;color:var(--text);font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;min-width:0;max-width:448px;margin:auto;padding:clamp(20px,6vw,32px);background:#120e0e;border:1px solid var(--border);border-radius:16px;box-shadow:0 16px 48px #0006;overflow-wrap:anywhere}
[hidden]{display:none!important}
.brand{display:block;width:178px;height:auto;max-width:100%;margin:0 auto 24px}
h1{margin:0 0 20px;font-size:20px;line-height:1.25;letter-spacing:-.02em;text-align:center;text-wrap:balance}
.label,label{display:block;margin:0 0 8px;font-size:14px;font-weight:600}
.servers{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-bottom:20px}
.choice{position:relative;display:block;width:100%;min-height:48px;padding:12px 32px 12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font:inherit;text-align:left}
.choice strong{display:block;font-weight:600}
.choice span{display:block;color:var(--muted);font-size:14px}
.choice::after{position:absolute;right:16px;top:50%;content:"";width:8px;height:8px;border:solid var(--gold);border-width:2px 2px 0 0;transform:translateY(-50%) rotate(45deg)}
input{width:100%;min-height:46px;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit}
.hint,.error,.server{margin:8px 0 0;color:var(--muted);font-size:14px}
.server{margin:-12px 0 20px;color:var(--gold);text-align:center}
.error{color:var(--error)}
.server:empty,.error:empty{display:none}
#loading,#tv,#done,#lost{text-align:center}
#done p,#tv p{margin:0}
#sign-in-form label{margin-top:16px}
#sign-in-form label:first-child{margin-top:0}
.button{display:flex;align-items:center;justify-content:center;width:100%;min-height:46px;margin-top:20px;padding:10px 14px;border:0;border-radius:8px;font:inherit;font-size:15px;font-weight:600;text-align:center;text-decoration:none;background:var(--primary);color:#fff}
.link{display:block;margin:8px auto -8px;min-height:44px;padding:8px;border:0;background:none;color:var(--gold);font:inherit;font-size:14px;font-weight:500}
button{cursor:pointer}
button:disabled,input:disabled{opacity:.55;cursor:default}
input:focus,button:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
`

const SCRIPT = `
(function () {
  'use strict'
  var S = JSON.parse(document.getElementById('setup-strings').textContent)
  var api = location.pathname.replace(/\\/+$/, '') + '/api'
  var steps = ['loading', 'server', 'credentials', 'tv', 'done', 'lost']
  var shown = 'loading'
  var view = null
  var listed = ''
  var version = 0
  var busy = false
  var polling = false
  var failures = 0
  var lost = false
  var gone = false
  var checkedFixed = false
  var $ = function (id) { return document.getElementById(id) }

  function post(payload) {
    return fetch(api, {
      method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    }).then(function (response) {
      if (response.status === 404) throw { gone: true }
      return response.json().catch(function () { return {} }).then(function (body) {
        return { status: response.status, body: body && typeof body === 'object' ? body : {} }
      })
    })
  }

  function show(name) {
    shown = name
    steps.forEach(function (step) { $(step).hidden = step !== name })
  }

  function lose(error) {
    lost = true
    gone = gone || Boolean(error && error.gone)
    setBusy('server', false, 'server-submit', S.connect, S.checking)
    setBusy('credentials', false, 'sign-in-submit', S.signIn, S.signingIn)
    show('lost')
  }

  function setBusy(section, on, button, idle, working) {
    busy = on
    $(section).setAttribute('aria-busy', on ? 'true' : 'false')
    Array.prototype.forEach.call($(section).querySelectorAll('button, input'), function (node) { node.disabled = on })
    if (button) $(button).textContent = on ? working : idle
  }

  function errorOf(answer) {
    if (answer.body.error) return answer.body.error
    return answer.status >= 400 && answer.status !== 409 ? S.failed : ''
  }

  function serverButton(server) {
    var button = document.createElement('button')
    var name = document.createElement('strong')
    var address = document.createElement('span')
    button.type = 'button'
    button.className = 'choice'
    name.textContent = S.nearbyServer.split('{name}').join(server.name)
    address.textContent = server.label
    button.appendChild(name)
    button.appendChild(address)
    button.addEventListener('click', function () { choose(server.address) })
    return button
  }

  function render(next) {
    if (!next || typeof next.step !== 'string' || steps.indexOf(next.step) < 0) return
    if (next.version < version) return
    var previousVersion = version
    var otherServer = !view || view.server !== next.server
    view = next
    version = next.version
    if (version !== previousVersion) $('server-error').textContent = next.error || ''
    Array.prototype.forEach.call(document.querySelectorAll('[data-server]'), function (node) { node.textContent = next.server || '' })
    Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (node) { node.hidden = Boolean(next.fixed) })
    var list = Array.isArray(next.servers) ? next.servers : []
    $('nearby').hidden = next.fixed || list.length === 0
    if (JSON.stringify(list) !== listed) {
      listed = JSON.stringify(list)
      $('servers').replaceChildren.apply($('servers'), list.map(serverButton))
    }
    $('address-field').hidden = Boolean(next.fixed)
    $('address').required = !next.fixed
    $('code-field').hidden = !next.code
    $('code').required = Boolean(next.code)
    var step = next.step
    if (step !== shown || otherServer) {
      $('password').value = ''
      $('code').value = ''
    }
    if (step === 'done') $('username').value = ''
    show(step)
    if (next.fixed && next.step === 'server' && !checkedFixed) {
      checkedFixed = true
      choose('')
    }
  }

  function poll() {
    if (polling || lost) return
    polling = true
    post({ action: 'state', seen: version }).then(function (answer) {
      polling = false
      failures = 0
      if (!busy) render(answer.body)
      setTimeout(poll, answer.status === 200 ? 250 : 1500)
    }, function (error) {
      polling = false
      if (view && view.step === 'done') return
      if (error && error.gone) return lose(error)
      failures += 1
      if (failures >= 3) return lose(error)
      setTimeout(poll, 1500)
    })
  }

  function choose(address) {
    if (busy) return
    $('server-error').textContent = ''
    setBusy('server', true, 'server-submit', S.connect, S.checking)
    post({ action: 'server', address: address }).then(function (answer) {
      setBusy('server', false, 'server-submit', S.connect, S.checking)
      render(answer.body)
      $('server-error').textContent = errorOf(answer)
    }, lose)
  }

  $('server-form').addEventListener('submit', function (event) {
    event.preventDefault()
    choose($('address').value.trim())
  })

  Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (node) {
    node.addEventListener('click', function () {
      if (busy) return
      post({ action: 'back' }).then(function (answer) {
        render(answer.body)
        $('server-error').textContent = ''
      }, lose)
    })
  })

  $('sign-in-form').addEventListener('submit', function (event) {
    event.preventDefault()
    if (busy) return
    var payload = { action: 'credentials', username: $('username').value.trim(), password: $('password').value }
    if (view && view.code) payload.code = $('code').value.trim()
    $('sign-in-error').textContent = ''
    setBusy('credentials', true, 'sign-in-submit', S.signIn, S.signingIn)
    post(payload).then(function (answer) {
      setBusy('credentials', false, 'sign-in-submit', S.signIn, S.signingIn)
      render(answer.body)
      $('sign-in-error').textContent = errorOf(answer)
      if (view && view.step === 'credentials' && view.code && !$('code').value) $('code').focus()
    }, lose)
  })

  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !lost || gone) return
    lost = false
    failures = 0
    show(view ? view.step : 'loading')
    poll()
  })

  show('loading')
  poll()
})()
`

export function setupPage(lang: string, t: Translate): string {
  const h = (key: string) => escapeHtml(t(key))
  const strings = {
    nearbyServer: t('phone.authNearbyServer', { name: '{name}' }),
    connect: t('connect.connect'),
    checking: t('connect.checking'),
    signIn: t('login.submit'),
    signingIn: t('tv.connectConnecting'),
    failed: t('tv.connectFailed'),
  }
  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${h('tv.setupTitle')}</title>
<style>${STYLE}</style>
</head>
<body>
<main aria-label="${h('tv.setupTitle')}">
<img class="brand" src="${setupWordmark}" width="507" height="160" alt="Matinee">
<section id="loading"><p class="hint">${h('connect.checking')}</p></section>
<section id="server" hidden>
<h1>${h('tv.setupServerHeading')}</h1>
<p class="server" data-server></p>
<div id="nearby" hidden><p class="label">${h('phone.authNearbyHeading')}</p><div class="servers" id="servers"></div></div>
<form id="server-form">
<div id="address-field">
<label for="address">${h('connect.serverUrl')}</label>
<input id="address" name="address" type="text" inputmode="url" autocomplete="url" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="https://matinee.example.com">
</div>
<p class="error" id="server-error" role="alert"></p>
<button class="button" type="submit" id="server-submit">${h('connect.connect')}</button>
</form>
</section>
<section id="credentials" hidden>
<h1>${h('tv.setupSignInHeading')}</h1>
<p class="server" data-server></p>
<form id="sign-in-form">
<label for="username">${h('login.identifier')}</label>
<input id="username" name="username" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required>
<label for="password">${h('common.password')}</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<div id="code-field" hidden>
<label for="code">${h('login.authCode')}</label>
<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" autocapitalize="none" pattern="[0-9]*" maxlength="8" aria-describedby="code-hint">
<p class="hint" id="code-hint">${h('login.authCodeHint')}</p>
</div>
<p class="error" id="sign-in-error" role="alert"></p>
<button class="button" type="submit" id="sign-in-submit">${h('login.submit')}</button>
</form>
<button class="link" type="button" data-back>${h('tv.setupOtherServer')}</button>
</section>
<section id="tv" hidden><h1>${h('tv.setupSignInHeading')}</h1><p>${h('tv.setupContinueOnTv')}</p></section>
<section id="done" hidden><h1>${h('tv.setupDoneTitle')}</h1><p>${h('tv.setupDoneBody')}</p></section>
<section id="lost" hidden><p class="error">${h('tv.setupLost')}</p></section>
</main>
<script type="application/json" id="setup-strings">${dataBlock(strings)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`
}
