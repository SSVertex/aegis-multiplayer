// Online multiplayer entry modal, cosmetic armor skin selector, PvP toggle,
// 5-minute world reset countdown HUD pill, and attribution footer (100% English).

import { ARMOR_SKINS, getSkinById, ARMOR_ABILITY_KEY_LABEL } from './skins.js'
import { formatCountdown } from './world-reset.js'

const ATTRIBUTION_URL = 'https://github.com/Mnilax/aegis'
const AUTHOR_URL = 'https://x.com/mnilax'

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function statusText(snap) {
  if (snap.connStatus === 'connected') {
    if (snap.transportKind === 'supabase') return 'Online server connected'
    return 'Local multi-tab mode active'
  }
  if (snap.connStatus === 'connecting') return 'Connecting...'
  if (snap.connStatus === 'reconnecting') return 'Reconnecting...'
  if (snap.connStatus === 'error') return snap.connDetail || 'Connection issue'
  return 'Ready'
}

export function mountMultiplayerUI({ controller, onEnterGame, onCloseModal }) {
  const root = document.getElementById('mpRoot')
  const footer = document.getElementById('mpFooter')
  if (footer) {
    footer.innerHTML =
      `Original game: AEGIS by Mnilax — Non-commercial multiplayer fan mod. ` +
      `Source: <a href="${ATTRIBUTION_URL}" target="_blank" rel="noopener noreferrer">${ATTRIBUTION_URL}</a> · ` +
      `<a href="${AUTHOR_URL}" target="_blank" rel="noopener noreferrer">x.com/mnilax</a>`
  }

  const skinButtonsHtml = ARMOR_SKINS.map(s => `
    <button type="button" class="mp-skin-btn" data-skin-id="${esc(s.id)}" title="${esc(s.label)}${s.ability ? ` — [${ARMOR_ABILITY_KEY_LABEL}] ${esc(s.ability.label)} (${s.ability.cooldown}s cooldown)` : ' (cosmetic only)'}">
      <span class="mp-skin-swatch" style="background:linear-gradient(135deg, ${esc(s.swatch)} 55%, ${esc(s.accent)} 100%)"></span>
      <span class="mp-skin-text">
        <span class="mp-skin-name">${esc(s.label)}</span>
        <small class="mp-skin-ability">${s.ability ? `[${ARMOR_ABILITY_KEY_LABEL}] ${esc(s.ability.label)} · ${s.ability.cooldown}s` : 'Cosmetic only'}</small>
      </span>
    </button>
  `).join('')

  root.innerHTML = `
    <div id="mpHudStrip" aria-live="polite">
      <div id="mpHudBadge" hidden>
        <i class="mp-status-dot" id="mpHudDot"></i>
        <b>ONLINE</b>
        <span id="mpHudCount">1 pilot</span>
        <small id="mpHudPing"></small>
      </div>
      <div id="mpResetBadge" title="Automatic world reset countdown">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8.5 8.5 0 1 1 1 6M4 4v6h6"/></svg>
        <span id="mpResetClock">05:00</span>
      </div>
    </div>

    <div id="mpToastWrap" aria-live="polite"></div>

    <div id="mpOverlay" role="dialog" aria-modal="true" aria-labelledby="mpModalTitle">
      <div class="mp-card">
        <div class="mp-head">
          <div class="mp-brand">
            <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-wing"/></svg>
            <div>
              <div class="mp-brand-title" id="mpModalTitle">AEGIS</div>
              <span class="mp-brand-sub">Online Multiplayer Fan Mod</span>
            </div>
          </div>
          <div class="mp-head-actions">
            <button type="button" class="mp-icon-btn" id="mpSettingsToggle" aria-pressed="false" title="Settings (saved locally)" aria-label="Multiplayer Settings">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M10 2h4l.6 2.8 1.8 1 2.7-.85 2 3.5-2.1 2v3.1l2.1 2-2 3.5-2.7-.85-1.8 1L14 22h-4l-.6-2.8-1.8-1-2.7.85-2 3.5 2.1-2v-3.1l-2.1-2 2-3.5 2.7.85 1.8-1Z"/></svg>
            </button>
            <button type="button" class="mp-icon-btn" id="mpCloseBtn" hidden title="Close" aria-label="Close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 5 14 14M5 19 19 5"/></svg>
            </button>
          </div>
        </div>

        <div class="mp-notice" id="mpConnNotice">
          <div style="display:flex;align-items:center">
            <i class="mp-status-dot" id="mpConnDot"></i>
            <span id="mpConnText">Ready</span>
          </div>
          <small id="mpConnPing" style="font-variant-numeric:tabular-nums"></small>
        </div>

        <form id="mpJoinForm" autocomplete="off">
          <div class="mp-field">
            <label class="mp-label" for="mpUsername">
              <span>Pilot Name</span>
              <span class="mp-hint">Visible only to other players</span>
            </label>
            <input id="mpUsername" class="mp-input" type="text" maxlength="18" placeholder="e.g. SkyVanguard" spellcheck="false" />
          </div>

          <div class="mp-field">
            <div class="mp-label">
              <span>PvP Damage</span>
              <span class="mp-hint">Both pilots need PVP ON to deal damage</span>
            </div>
            <button type="button" class="mp-pvp-toggle" id="mpPvpToggle" role="switch" aria-checked="true">
              <i class="mp-pvp-dot"></i>
              <span id="mpPvpLabel">PVP ON</span>
            </button>
          </div>

          <div class="mp-field">
            <div class="mp-label">
              <span>Armor Skin</span>
              <span class="mp-hint">Same stats · special abilities on patterned skins</span>
            </div>
            <div class="mp-skin-grid" id="mpSkinGrid" role="radiogroup" aria-label="Armor skins">
              ${skinButtonsHtml}
            </div>
            <div class="mp-ability-info" id="mpAbilityInfo" aria-live="polite"></div>
          </div>

          <div class="mp-error" id="mpErrorBox" hidden role="alert"></div>

          <div class="mp-cta-row">
            <button type="submit" class="mp-primary-btn" id="mpJoinBtn">Enter Online</button>
            <button type="button" class="mp-secondary-btn mp-danger-btn" id="mpLeaveBtn" hidden>Sign Out</button>
          </div>
        </form>

        <div class="mp-settings-panel" id="mpSettingsPanel" hidden>
          <div class="mp-settings-title">
            <span>Browser Settings</span>
            <small id="mpSavedLabel">Saved automatically in browser</small>
          </div>

          <label class="mp-toggle">
            <span>Show other players' name tags</span>
            <input type="checkbox" id="mpOptNames" />
          </label>
          <label class="mp-toggle">
            <span>Show in-game network &amp; ping badge</span>
            <input type="checkbox" id="mpOptHud" />
          </label>
          <label class="mp-toggle">
            <span>Sync building destruction</span>
            <input type="checkbox" id="mpOptDestroy" />
          </label>

          <div class="mp-settings-divider">Custom Backend (Optional)</div>
          <div class="mp-field">
            <label class="mp-label" for="mpSupaUrl">Supabase Project URL</label>
            <input id="mpSupaUrl" class="mp-input" type="text" placeholder="https://xxxx.supabase.co" spellcheck="false" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpSupaKey">Supabase Anon Key</label>
            <input id="mpSupaKey" class="mp-input" type="password" placeholder="eyJ..." spellcheck="false" autocomplete="new-password" />
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:6px">
            <button type="button" class="mp-secondary-btn" id="mpResetSettings">Reset Settings</button>
          </div>
        </div>

        <div class="mp-attribution">
          Original game: <strong>AEGIS by Mnilax</strong> — Non-commercial multiplayer fan mod.<br />
          Source: <a href="${ATTRIBUTION_URL}" target="_blank" rel="noopener noreferrer">${ATTRIBUTION_URL}</a>
          &nbsp;·&nbsp; <a href="${AUTHOR_URL}" target="_blank" rel="noopener noreferrer">x.com/mnilax</a>
        </div>
      </div>
    </div>
  `

  const by = id => document.getElementById(id)
  const overlay = by('mpOverlay')
  const usernameInput = by('mpUsername')
  const errorBox = by('mpErrorBox')
  const joinBtn = by('mpJoinBtn')
  const leaveBtn = by('mpLeaveBtn')
  const closeBtn = by('mpCloseBtn')
  const settingsBtn = by('mpSettingsToggle')
  const settingsPanel = by('mpSettingsPanel')
  const savedLabel = by('mpSavedLabel')
  const connNotice = by('mpConnNotice')
  const connDot = by('mpConnDot')
  const connText = by('mpConnText')
  const connPing = by('mpConnPing')
  const hudBadge = by('mpHudBadge')
  const hudDot = by('mpHudDot')
  const hudCount = by('mpHudCount')
  const hudPing = by('mpHudPing')
  const resetClock = by('mpResetClock')
  const resetBadge = by('mpResetBadge')
  const pvpToggle = by('mpPvpToggle')
  const pvpLabel = by('mpPvpLabel')
  const toastWrap = by('mpToastWrap')
  const skinGrid = by('mpSkinGrid')

  const optNames = by('mpOptNames')
  const optHud = by('mpOptHud')
  const optDestroy = by('mpOptDestroy')
  const supaUrlInput = by('mpSupaUrl')
  const supaKeyInput = by('mpSupaKey')

  let modalOpen = true
  let settingsOpen = false

  function showError(msg) {
    errorBox.textContent = msg || ''
    errorBox.hidden = !msg
  }

  function showSavedFlash(ok) {
    savedLabel.textContent = ok ? 'Saved in browser ✓' : 'Session only'
  }

  function syncSettingsInputs(s) {
    if (document.activeElement !== usernameInput) usernameInput.value = s.username || ''
    optNames.checked = !!s.showRemoteNames
    optHud.checked = !!s.showHudBadge
    optDestroy.checked = !!s.syncDestruction
    const pvpOn = s.pvp !== false
    pvpToggle.classList.toggle('off', !pvpOn)
    pvpToggle.setAttribute('aria-checked', String(pvpOn))
    pvpLabel.textContent = pvpOn ? 'PVP ON' : 'PVP OFF'
    if (document.activeElement !== supaUrlInput) supaUrlInput.value = s.customSupabaseUrl || ''
    if (document.activeElement !== supaKeyInput) supaKeyInput.value = s.customSupabaseAnonKey || ''
    skinGrid.querySelectorAll('.mp-skin-btn').forEach(btn => {
      const active = btn.dataset.skinId === (s.skin || 'default')
      btn.classList.toggle('active', active)
      btn.setAttribute('aria-checked', String(active))
    })
    const abilityInfo = by('mpAbilityInfo')
    if (abilityInfo) {
      const skin = getSkinById(s.skin || 'default')
      const ab = skin.ability
      if (ab) {
        abilityInfo.innerHTML =
          `<b>${esc(skin.label)}</b> · <kbd>${esc(ARMOR_ABILITY_KEY_LABEL)}</kbd> ${esc(ab.label)} ` +
          `<small>${ab.cooldown}s cooldown</small><br><small>${esc(ab.description)}</small>`
      } else {
        abilityInfo.innerHTML =
          `<b>${esc(skin.label)}</b> <small>Cosmetic only · no special ability</small>`
      }
    }
  }

  function render(snap) {
    syncSettingsInputs(snap.settings)

    connDot.className = 'mp-status-dot ' + snap.connStatus
    connText.textContent = statusText(snap)
    connPing.textContent = snap.pingMs > 0 ? `${snap.pingMs} ms` : ''
    connNotice.classList.toggle('warn', !snap.supabaseConfigured && snap.transportKind === 'local-tabs')

    if (!snap.supabaseConfigured && snap.transportKind === 'local-tabs' && !snap.joined) {
      connText.textContent = 'Running in local multi-tab mode (add Supabase keys for global online)'
    }

    joinBtn.disabled = snap.joining
    joinBtn.textContent = snap.joining
      ? 'Checking...'
      : snap.joined
        ? 'Return to Game'
        : 'Enter Online'

    leaveBtn.hidden = !snap.joined
    closeBtn.hidden = !snap.joined

    const showHud = snap.joined && snap.settings.showHudBadge
    hudBadge.hidden = !showHud
    if (showHud) {
      hudDot.className = 'mp-status-dot ' + snap.connStatus
      const total = Math.max(1, snap.roster.length)
      hudCount.textContent = total === 1 ? '1 pilot' : `${total} pilots`
      hudPing.textContent = snap.pingMs > 0 ? `${snap.pingMs} ms` : ''
    }

    if (resetClock) {
      resetClock.textContent = formatCountdown(snap.worldResetRemaining)
      resetBadge.classList.toggle('soon', snap.worldResetRemaining <= 30)
    }

  }

  function open(focusInput = true) {
    modalOpen = true
    showError('')
    overlay.hidden = false
    if (document.pointerLockElement) {
      try { document.exitPointerLock() } catch {}
    }
    render(controller.getSnapshot())
    Promise.resolve(controller.browseLobby()).catch(() => {})
    if (focusInput && !controller.joined) {
      setTimeout(() => usernameInput.focus({ preventScroll: true }), 40)
    }
  }

  function close() {
    modalOpen = false
    overlay.hidden = true
    onCloseModal?.()
  }

  function showToast(text, kind = 'info') {
    const el = document.createElement('div')
    el.className = `mp-toast ${kind}`
    el.textContent = text
    toastWrap.appendChild(el)
    setTimeout(() => {
      el.style.opacity = '0'
      el.style.transition = 'opacity 0.25s'
      setTimeout(() => el.remove(), 260)
    }, 3400)
  }

  pvpToggle.addEventListener('click', () => {
    const current = controller.getSnapshot().settings.pvp !== false
    showSavedFlash(controller.updateSettings({ pvp: !current }))
  })

  skinGrid.addEventListener('click', e => {
    const btn = e.target.closest('.mp-skin-btn')
    if (!btn) return
    const id = btn.dataset.skinId
    showSavedFlash(controller.updateSettings({ skin: id }))
  })

  usernameInput.addEventListener('input', () => {
    showError('')
    showSavedFlash(controller.updateSettings({ username: usernameInput.value }))
  })

  settingsBtn.addEventListener('click', () => {
    settingsOpen = !settingsOpen
    settingsPanel.hidden = !settingsOpen
    settingsBtn.setAttribute('aria-pressed', String(settingsOpen))
  })

  for (const [el, key] of [
    [optNames, 'showRemoteNames'],
    [optHud, 'showHudBadge'],
    [optDestroy, 'syncDestruction']
  ]) {
    el.addEventListener('change', () => {
      showSavedFlash(controller.updateSettings({ [key]: el.checked }))
    })
  }

  supaUrlInput.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ customSupabaseUrl: supaUrlInput.value.trim() }))
    Promise.resolve(controller.browseLobby()).catch(() => {})
  })
  supaKeyInput.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ customSupabaseAnonKey: supaKeyInput.value.trim() }))
    Promise.resolve(controller.browseLobby()).catch(() => {})
  })

  by('mpResetSettings').addEventListener('click', () => {
    const s = controller.resetSettings()
    syncSettingsInputs(s)
    showSavedFlash(true)
    showToast('Settings reset to defaults.', 'info')
  })

  by('mpJoinForm').addEventListener('submit', async e => {
    e.preventDefault()
    showError('')
    const snap = controller.getSnapshot()
    if (snap.joined) {
      close()
      onEnterGame?.()
      return
    }
    try {
      const res = await Promise.resolve(controller.join(usernameInput.value))
      if (!res?.ok) {
        showError(res?.error || 'Could not join online session.')
        return
      }
      showToast(`Connected as ${res.username}.`, 'success')
      close()
      onEnterGame?.()
    } catch (err) {
      showError(err?.message || 'Connection failed.')
    }
  })

  leaveBtn.addEventListener('click', () => {
    controller.leave()
    showError('')
    showToast('Signed out. Your username is now available.', 'info')
    render(controller.getSnapshot())
  })

  closeBtn.addEventListener('click', () => close())

  overlay.addEventListener('keydown', e => {
    if (e.key === 'Escape' && controller.joined) {
      e.preventDefault()
      close()
    }
    e.stopPropagation()
  })

  render(controller.getSnapshot())
  Promise.resolve(controller.browseLobby()).catch(() => {})

  return {
    get isOpen() { return modalOpen },
    open,
    close,
    render,
    showToast
  }
}
