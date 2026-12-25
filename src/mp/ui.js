// Entry modal, LAN player roster, invite notifications, saved settings panel,
// in-game HUD pill and attribution footer for AEGIS Multiplayer & LAN fan mod.

import { suits } from '../suits.js'
import { normalizeRoomCode } from './storage.js'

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
    if (snap.transportKind === 'supabase') return 'Supabase bağlı'
    if (snap.transportKind === 'local') return 'Yerel LAN sunucusu bağlı'
    return 'Aynı tarayıcı demo modu (sekme senkronu)'
  }
  if (snap.connStatus === 'connecting') return 'Bağlanılıyor...'
  if (snap.connStatus === 'reconnecting') return 'Yeniden bağlanılıyor...'
  if (snap.connStatus === 'error') return snap.connDetail || 'Bağlantı hatası'
  return 'Hazır'
}

export function mountMultiplayerUI({ controller, onEnterGame, onCloseModal }) {
  const root = document.getElementById('mpRoot')
  const footer = document.getElementById('mpFooter')
  if (footer) {
    footer.innerHTML =
      `Orijinal oyun: Mnilax (AEGIS) — Bu sürüm ticari olmayan multiplayer fan modudur. ` +
      `Orijinal kaynak: <a href="${ATTRIBUTION_URL}" target="_blank" rel="noopener noreferrer">${ATTRIBUTION_URL}</a> · ` +
      `<a href="${AUTHOR_URL}" target="_blank" rel="noopener noreferrer">x.com/mnilax</a>`
  }

  root.innerHTML = `
    <div id="mpHudBadge" hidden aria-live="polite">
      <i class="mp-status-dot" id="mpHudDot"></i>
      <b id="mpHudMode">ONLINE</b>
      <span id="mpHudCount">1 oyuncu</span>
      <small id="mpHudPing"></small>
    </div>

    <div id="mpInviteToast" hidden role="alertdialog" aria-live="assertive">
      <div class="mp-invite-text" id="mpInviteText"></div>
      <div class="mp-invite-actions">
        <button type="button" class="mp-btn-accept" id="mpInviteAccept">Kabul Et</button>
        <button type="button" class="mp-btn-reject" id="mpInviteReject">Reddet</button>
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
              <span class="mp-brand-sub">Multiplayer &amp; LAN Fan Mod</span>
            </div>
          </div>
          <div class="mp-head-actions">
            <button type="button" class="mp-icon-btn" id="mpSettingsToggle" aria-pressed="false" title="Ayarlar (Tarayıcıda Kaydedilir)" aria-label="Multiplayer Ayarları">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M10 2h4l.6 2.8 1.8 1 2.7-.85 2 3.5-2.1 2v3.1l2.1 2-2 3.5-2.7-.85-1.8 1L14 22h-4l-.6-2.8-1.8-1-2.7.85-2-3.5 2.1-2v-3.1l-2.1-2 2-3.5 2.7.85 1.8-1Z"/></svg>
            </button>
            <button type="button" class="mp-icon-btn" id="mpCloseBtn" hidden title="Kapat" aria-label="Kapat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 5 14 14M5 19 19 5"/></svg>
            </button>
          </div>
        </div>

        <div class="mp-modes" role="tablist" aria-label="Oyun modu">
          <button type="button" role="tab" class="mp-mode-btn active" id="mpTabOnline" data-mp-mode="online" aria-selected="true">
            Online Oyna
            <small>Herkesle aynı dünyada</small>
          </button>
          <button type="button" role="tab" class="mp-mode-btn" id="mpTabLan" data-mp-mode="lan" aria-selected="false">
            LAN'da Oyna
            <small>Aynı ağ / oda &amp; davet</small>
          </button>
        </div>

        <div class="mp-notice" id="mpConnNotice">
          <div style="display:flex;align-items:center">
            <i class="mp-status-dot" id="mpConnDot"></i>
            <span id="mpConnText">Hazır</span>
          </div>
          <small id="mpConnPing" style="font-variant-numeric:tabular-nums"></small>
        </div>

        <form id="mpJoinForm" autocomplete="off">
          <div class="mp-field">
            <label class="mp-label" for="mpUsername">
              <span>Oyuncu İsmi</span>
              <span class="mp-hint">Sadece diğer oyuncular görür</span>
            </label>
            <input id="mpUsername" class="mp-input" type="text" maxlength="18" placeholder="Örn: DemirKartal" spellcheck="false" />
          </div>

          <div class="mp-field" id="mpLanRoomField" hidden>
            <div class="mp-row-2">
              <div>
                <label class="mp-label" for="mpLanRoom">
                  <span>LAN Oda Kodu</span>
                </label>
                <input id="mpLanRoom" class="mp-input" type="text" maxlength="24" placeholder="AEGIS-LAN" spellcheck="false" />
              </div>
              <div>
                <label class="mp-label" for="mpLanTransport">
                  <span>LAN Bağlantı Türü</span>
                </label>
                <select id="mpLanTransport" class="mp-select">
                  <option value="auto">Otomatik (En Uygun)</option>
                  <option value="supabase">Bulut Oda (Supabase)</option>
                  <option value="local">Yerel Sunucu (Node.js WS)</option>
                  <option value="local-tabs">Aynı Tarayıcı Test</option>
                </select>
              </div>
            </div>
          </div>

          <div class="mp-error" id="mpErrorBox" hidden role="alert"></div>

          <div class="mp-lan-panel" id="mpLanPanel" hidden>
            <div class="mp-roster-head">
              <span id="mpRosterTitle">Aynı Ağdaki Aktif Oyuncular</span>
              <button type="button" class="mp-invite-btn" id="mpRefreshBtn">Yenile</button>
            </div>
            <div class="mp-roster-list" id="mpRosterList">
              <div class="mp-roster-empty">Aktif oyuncu aranıyor...</div>
            </div>
          </div>

          <div class="mp-cta-row">
            <button type="submit" class="mp-primary-btn" id="mpJoinBtn">Oyuna Gir</button>
            <button type="button" class="mp-secondary-btn mp-danger-btn" id="mpLeaveBtn" hidden>Çıkış Yap</button>
          </div>
        </form>

        <div class="mp-settings-panel" id="mpSettingsPanel" hidden>
          <div class="mp-settings-title">
            <span>Tarayıcı Ayarları</span>
            <small id="mpSavedLabel">Tarayıcıda otomatik kaydedilir</small>
          </div>

          <label class="mp-toggle">
            <span>Diğer oyuncuların isimlerini göster</span>
            <input type="checkbox" id="mpOptNames" />
          </label>
          <label class="mp-toggle">
            <span>Oyun içi ağ &amp; ping göstergesi</span>
            <input type="checkbox" id="mpOptHud" />
          </label>
          <label class="mp-toggle">
            <span>Bina yıkımını senkronize et</span>
            <input type="checkbox" id="mpOptDestroy" />
          </label>
          <label class="mp-toggle">
            <span>Davet bildirim sesi</span>
            <input type="checkbox" id="mpOptSound" />
          </label>

          <div class="mp-settings-divider">Bağlantı Yapılandırması (İsteğe Bağlı)</div>
          <div class="mp-field">
            <label class="mp-label" for="mpLanServerUrl">Yerel LAN WebSocket Adresi</label>
            <input id="mpLanServerUrl" class="mp-input" type="text" placeholder="ws://192.168.1.10:4174/ws" spellcheck="false" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpSupaUrl">Özel Supabase Project URL</label>
            <input id="mpSupaUrl" class="mp-input" type="text" placeholder="https://xxxx.supabase.co" spellcheck="false" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpSupaKey">Özel Supabase Anon Key</label>
            <input id="mpSupaKey" class="mp-input" type="password" placeholder="eyJ..." spellcheck="false" autocomplete="new-password" />
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:6px">
            <button type="button" class="mp-secondary-btn" id="mpResetSettings">Ayarları Sıfırla</button>
          </div>
        </div>

        <div class="mp-attribution">
          Orijinal oyun: <strong>Mnilax (AEGIS)</strong> — Bu sürüm ticari olmayan multiplayer fan modudur.<br />
          Orijinal kaynak: <a href="${ATTRIBUTION_URL}" target="_blank" rel="noopener noreferrer">${ATTRIBUTION_URL}</a>
          &nbsp;·&nbsp; <a href="${AUTHOR_URL}" target="_blank" rel="noopener noreferrer">x.com/mnilax</a>
        </div>
      </div>
    </div>
  `

  const by = id => document.getElementById(id)
  const overlay = by('mpOverlay')
  const usernameInput = by('mpUsername')
  const roomInput = by('mpLanRoom')
  const transportSelect = by('mpLanTransport')
  const lanRoomField = by('mpLanRoomField')
  const lanPanel = by('mpLanPanel')
  const rosterList = by('mpRosterList')
  const rosterTitle = by('mpRosterTitle')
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
  const hudMode = by('mpHudMode')
  const hudCount = by('mpHudCount')
  const hudPing = by('mpHudPing')
  const inviteToast = by('mpInviteToast')
  const inviteText = by('mpInviteText')
  const toastWrap = by('mpToastWrap')

  const optNames = by('mpOptNames')
  const optHud = by('mpOptHud')
  const optDestroy = by('mpOptDestroy')
  const optSound = by('mpOptSound')
  const lanServerInput = by('mpLanServerUrl')
  const supaUrlInput = by('mpSupaUrl')
  const supaKeyInput = by('mpSupaKey')

  let selectedMode = controller.settings.mode || 'online'
  let modalOpen = true
  let settingsOpen = false

  function showError(msg) {
    errorBox.textContent = msg || ''
    errorBox.hidden = !msg
  }

  function showSavedFlash(ok) {
    savedLabel.textContent = ok ? 'Ayarlar tarayıcıda kaydedildi ✓' : 'Yalnızca bu oturumda geçerli'
  }

  function syncSettingsInputs(s) {
    if (document.activeElement !== usernameInput) usernameInput.value = s.username || ''
    if (document.activeElement !== roomInput) roomInput.value = s.lanRoomCode || 'AEGIS-LAN'
    transportSelect.value = s.lanTransport || 'auto'
    optNames.checked = !!s.showRemoteNames
    optHud.checked = !!s.showHudBadge
    optDestroy.checked = !!s.syncDestruction
    optSound.checked = !!s.inviteSounds
    if (document.activeElement !== lanServerInput) lanServerInput.value = s.lanServerUrl || ''
    if (document.activeElement !== supaUrlInput) supaUrlInput.value = s.customSupabaseUrl || ''
    if (document.activeElement !== supaKeyInput) supaKeyInput.value = s.customSupabaseAnonKey || ''
  }

  function applyModeTabs(mode) {
    selectedMode = mode
    const isLan = mode === 'lan'
    by('mpTabOnline').classList.toggle('active', !isLan)
    by('mpTabOnline').setAttribute('aria-selected', String(!isLan))
    by('mpTabLan').classList.toggle('active', isLan)
    by('mpTabLan').setAttribute('aria-selected', String(isLan))
    lanRoomField.hidden = !isLan
    lanPanel.hidden = !isLan
  }

  function renderRoster(snap) {
    if (selectedMode !== 'lan') return
    const items = snap.roster || []
    const room = normalizeRoomCode(snap.settings.lanRoomCode)
    rosterTitle.textContent = `Oda: ${room} (${items.length} aktif oyuncu)`
    if (!items.length) {
      rosterList.innerHTML = `<div class="mp-roster-empty">Bu odada henüz aktif oyuncu yok. Aynı oda kodunu veya yerel sunucuyu kullanan oyuncular burada canlı listelenir.</div>`
      return
    }
    rosterList.innerHTML = items.map(p => {
      const isMe = p.id === snap.clientId
      const suitHex = '#' + (suits[p.suit]?.color ?? 0x89e8ff).toString(16).padStart(6, '0')
      const pending = snap.pendingOutgoingInvite?.toId === p.id
      return `
        <div class="mp-roster-item">
          <div class="mp-roster-info">
            <i class="mp-nametag-dot" style="background:${suitHex};color:${suitHex}"></i>
            <span class="mp-roster-name">${esc(p.username)}</span>
            ${isMe ? '<span class="mp-roster-badge">Sen</span>' : ''}
            ${p.ip ? `<small style="color:#6c88a3;font-size:10.5px">${esc(p.ip)}</small>` : ''}
          </div>
          ${isMe ? '' : `<button type="button" class="mp-invite-btn" data-invite-id="${esc(p.id)}" ${pending ? 'disabled' : ''}>${pending ? 'Bekleniyor...' : 'İstek At'}</button>`}
        </div>
      `
    }).join('')

    rosterList.querySelectorAll('[data-invite-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = items.find(p => p.id === btn.dataset.inviteId)
        if (target) controller.sendInvite(target)
      })
    })
  }

  function render(snap) {
    syncSettingsInputs(snap.settings)
    if (!modalOpen) {
      // keep selectedMode synced when reopened
    }
    applyModeTabs(selectedMode)

    connDot.className = 'mp-status-dot ' + snap.connStatus
    connText.textContent = statusText(snap)
    connPing.textContent = snap.pingMs > 0 ? `${snap.pingMs} ms` : ''
    connNotice.classList.toggle('warn', !snap.supabaseConfigured && snap.transportKind === 'local-tabs')

    if (!snap.supabaseConfigured && snap.transportKind === 'local-tabs' && !snap.joined) {
      connText.textContent = 'Supabase ayarlı değil — aynı tarayıcı sekmelerinde anında test edebilirsiniz'
    }

    joinBtn.disabled = snap.joining
    joinBtn.textContent = snap.joining
      ? 'Kontrol ediliyor...'
      : snap.joined
        ? 'Oyuna Dön'
        : selectedMode === 'lan'
          ? 'LAN Odasına Katıl'
          : 'Online Oyuna Gir'

    leaveBtn.hidden = !snap.joined
    closeBtn.hidden = !snap.joined

    // In-game compact pill
    const showHud = snap.joined && snap.settings.showHudBadge
    hudBadge.hidden = !showHud
    if (showHud) {
      hudDot.className = 'mp-status-dot ' + snap.connStatus
      hudMode.textContent = snap.activeSessionRoom.startsWith('aegis-pair-')
        ? 'LAN ÖZEL'
        : snap.settings.mode === 'lan'
          ? `LAN · ${snap.settings.lanRoomCode}`
          : 'ONLINE'
      const total = Math.max(1, snap.roster.length)
      hudCount.textContent = `${total} oyuncu`
      hudPing.textContent = snap.pingMs > 0 ? `${snap.pingMs} ms` : ''
    }

    renderRoster(snap)
  }

  function open(focusInput = true) {
    modalOpen = true
    selectedMode = controller.settings.mode || 'online'
    showError('')
    overlay.hidden = false
    if (document.pointerLockElement) {
      try { document.exitPointerLock() } catch {}
    }
    render(controller.getSnapshot())
    controller.browseLobby()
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
    }, 3600)
  }

  function showInvite(inv) {
    if (!inv) {
      inviteToast.hidden = true
      return
    }
    inviteText.innerHTML = `<strong>${esc(inv.fromName)}</strong> kişisi seninle oynamak istiyor.`
    inviteToast.hidden = false
  }

  // Event bindings
  by('mpTabOnline').addEventListener('click', () => {
    selectedMode = 'online'
    showError('')
    showSavedFlash(controller.updateSettings({ mode: 'online' }))
    controller.browseLobby()
  })

  by('mpTabLan').addEventListener('click', () => {
    selectedMode = 'lan'
    showError('')
    showSavedFlash(controller.updateSettings({ mode: 'lan' }))
    controller.browseLobby()
  })

  usernameInput.addEventListener('input', () => {
    showError('')
    showSavedFlash(controller.updateSettings({ username: usernameInput.value }))
  })

  roomInput.addEventListener('change', () => {
    const code = normalizeRoomCode(roomInput.value)
    roomInput.value = code
    showSavedFlash(controller.updateSettings({ lanRoomCode: code }))
    controller.browseLobby()
  })

  transportSelect.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ lanTransport: transportSelect.value }))
    controller.browseLobby()
  })

  by('mpRefreshBtn').addEventListener('click', () => {
    controller.browseLobby()
    showToast('Oyuncu listesi güncelleniyor...', 'info')
  })

  settingsBtn.addEventListener('click', () => {
    settingsOpen = !settingsOpen
    settingsPanel.hidden = !settingsOpen
    settingsBtn.setAttribute('aria-pressed', String(settingsOpen))
  })

  for (const [el, key] of [
    [optNames, 'showRemoteNames'],
    [optHud, 'showHudBadge'],
    [optDestroy, 'syncDestruction'],
    [optSound, 'inviteSounds']
  ]) {
    el.addEventListener('change', () => {
      showSavedFlash(controller.updateSettings({ [key]: el.checked }))
    })
  }

  lanServerInput.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ lanServerUrl: lanServerInput.value.trim() || 'ws://127.0.0.1:4174/ws' }))
    if (selectedMode === 'lan') controller.browseLobby()
  })
  supaUrlInput.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ customSupabaseUrl: supaUrlInput.value.trim() }))
    controller.browseLobby()
  })
  supaKeyInput.addEventListener('change', () => {
    showSavedFlash(controller.updateSettings({ customSupabaseAnonKey: supaKeyInput.value.trim() }))
    controller.browseLobby()
  })

  by('mpResetSettings').addEventListener('click', () => {
    const s = controller.resetSettings()
    selectedMode = s.mode
    syncSettingsInputs(s)
    showSavedFlash(true)
    showToast('Multiplayer ayarları varsayılana sıfırlandı.', 'info')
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
    const res = await controller.join(usernameInput.value, selectedMode)
    if (!res.ok) {
      showError(res.error)
      return
    }
    showToast(`${res.username} olarak bağlanıldı!`, 'success')
    close()
    onEnterGame?.()
  })

  leaveBtn.addEventListener('click', () => {
    controller.leave()
    showError('')
    showToast('Oturumdan çıkıldı. İsminiz boşa düştü.', 'info')
    render(controller.getSnapshot())
  })

  closeBtn.addEventListener('click', () => close())
  by('mpInviteAccept').addEventListener('click', () => controller.respondToInvite(true))
  by('mpInviteReject').addEventListener('click', () => controller.respondToInvite(false))

  // Keep game shortcuts isolated while typing inside the modal.
  overlay.addEventListener('keydown', e => {
    if (e.key === 'Escape' && controller.joined) {
      e.preventDefault()
      close()
    }
    e.stopPropagation()
  })

  render(controller.getSnapshot())
  controller.browseLobby()

  return {
    get isOpen() { return modalOpen },
    open,
    close,
    render,
    showToast,
    showInvite
  }
}
