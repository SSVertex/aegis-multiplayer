// Core Multiplayer & LAN session controller.
// Handles unique username locking, automatic disconnect cleanup, reconnection,
// live LAN roster, invite / accept / reject handshake, state throttling, and
// remote destruction sync.

import {
  getClientId,
  loadMpSettings,
  saveMpSettings,
  resetMpSettings,
  validateUsername,
  normalizeRoomCode,
  nameKey
} from './storage.js'
import {
  createSupabaseTransport,
  createLocalWebSocketTransport,
  createBroadcastChannelTransport
} from './transports.js'
import { createRemotePlayersManager } from './remote-players.js'

const STATE_SEND_ACTIVE_MS = 50 // 20 Hz while moving/playing
const STATE_SEND_IDLE_MS = 450  // ~2.2 Hz heartbeat while idle

export function getBuildConfig() {
  const cfg = typeof __AEGIS_MP_CONFIG__ !== 'undefined' ? __AEGIS_MP_CONFIG__ : {}
  return {
    supabaseUrl: String(cfg.supabaseUrl || '').trim(),
    supabaseAnonKey: String(cfg.supabaseAnonKey || '').trim(),
    lanDefaultUrl: String(cfg.lanDefaultUrl || '').trim()
  }
}

export function createMultiplayerController({
  scene,
  labelLayer,
  getLocalState,
  applyRemoteBreak,
  onUiChange,
  onToast,
  onInviteReceived,
  playInviteCue
}) {
  const buildCfg = getBuildConfig()
  const clientId = getClientId()
  let settings = loadMpSettings()

  const remotes = createRemotePlayersManager({
    scene,
    localClientId: clientId,
    labelLayer,
    getSettings: () => settings
  })

  let transport = null
  let activeTransportKind = null
  let joined = false
  let joining = false
  let connStatus = 'idle' // 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error' | 'disconnected'
  let connDetail = ''
  let pingMs = 0
  let roster = []
  let activeSessionRoom = ''
  let lastSendAt = 0
  let lastSentKey = ''
  let lastDestroyKey = ''
  let lastDestroyAt = 0
  let pendingOutgoingInvite = null
  let activeIncomingInvite = null
  let incomingExpireTimer = null
  let remoteBreakDepth = 0

  function effectiveSupabase() {
    const url = settings.customSupabaseUrl || buildCfg.supabaseUrl
    const anonKey = settings.customSupabaseAnonKey || buildCfg.supabaseAnonKey
    return { url, anonKey, configured: Boolean(url && anonKey) }
  }

  function resolveTransportChoice(mode = settings.mode) {
    const supa = effectiveSupabase()
    if (mode === 'online') {
      return supa.configured ? 'supabase' : 'local-tabs'
    }
    // LAN mode
    if (settings.lanTransport === 'supabase') return supa.configured ? 'supabase' : 'local-tabs'
    if (settings.lanTransport === 'local') return 'local'
    if (settings.lanTransport === 'local-tabs') return 'local-tabs'
    // 'auto'
    if (supa.configured) return 'supabase'
    return 'local-tabs'
  }

  const callbacks = {
    onStatus(status, detail = '') {
      connStatus = status
      connDetail = detail
      notifyUi()
    },
    onPing(ms) {
      pingMs = ms
      notifyUi()
    },
    onRoster(players) {
      roster = Array.isArray(players)
        ? players.filter(p => p && p.username)
        : []
      notifyUi()
    },
    onRoomMembers(ids) {
      remotes.pruneMembers(ids)
      notifyUi()
    },
    onState(packet) {
      if (!joined) return
      remotes.applyState(packet)
    },
    onShot(packet) {
      if (!joined) return
      remotes.spawnShot(packet)
    },
    onDestroy(packet) {
      if (!joined || !settings.syncDestruction) return
      if (!Array.isArray(packet?.p)) return
      remoteBreakDepth++
      try {
        applyRemoteBreak?.(packet)
      } finally {
        remoteBreakDepth--
      }
    },
    onPlayerLeft(id) {
      if (id && id !== clientId) remotes.remove(id)
      notifyUi()
    },
    onInvite(payload) {
      if (!payload || payload.toId !== clientId || payload.fromId === clientId) return
      if (incomingExpireTimer) clearTimeout(incomingExpireTimer)
      activeIncomingInvite = {
        ...payload,
        expiresAt: Date.now() + 30000
      }
      if (settings.inviteSounds) playInviteCue?.()
      onInviteReceived?.(activeIncomingInvite)
      incomingExpireTimer = setTimeout(() => {
        activeIncomingInvite = null
        incomingExpireTimer = null
        onInviteReceived?.(null)
        notifyUi()
      }, 30000)
      notifyUi()
    },
    onInviteResponse(payload) {
      if (!payload || payload.toId !== clientId) return
      if (pendingOutgoingInvite && payload.inviteId !== pendingOutgoingInvite.inviteId) return
      pendingOutgoingInvite = null
      if (payload.accepted && payload.sessionRoom) {
        activeSessionRoom = payload.sessionRoom
        remotes.clear()
        transport?.switchSessionRoom(payload.sessionRoom)
        onToast?.(`${payload.fromName} davetinizi kabul etti! Aynı odaya bağlanıldı.`, 'success')
      } else {
        onToast?.(`${payload.fromName} oyun davetinizi reddetti.`, 'warn')
      }
      notifyUi()
    }
  }

  function ensureTransport(kind) {
    if (transport && activeTransportKind === kind) return transport
    if (transport) {
      transport.leave()
      transport = null
    }
    remotes.clear()
    roster = []
    if (kind === 'supabase') {
      const { url, anonKey } = effectiveSupabase()
      transport = createSupabaseTransport({ url, anonKey, clientId, callbacks })
    } else if (kind === 'local') {
      const serverUrl = settings.lanServerUrl || buildCfg.lanDefaultUrl || 'ws://127.0.0.1:4174/ws'
      transport = createLocalWebSocketTransport({ serverUrl, clientId, callbacks })
    } else {
      transport = createBroadcastChannelTransport({ clientId, callbacks })
    }
    activeTransportKind = kind
    return transport
  }

  function notifyUi() {
    onUiChange?.(getSnapshot())
  }

  function getSnapshot() {
    const supa = effectiveSupabase()
    return {
      clientId,
      settings: { ...settings },
      supabaseConfigured: supa.configured,
      usingEnvSupabase: Boolean(buildCfg.supabaseUrl && buildCfg.supabaseAnonKey),
      transportKind: activeTransportKind || resolveTransportChoice(),
      transportLabel: transport?.label || '',
      joined,
      joining,
      connStatus,
      connDetail,
      pingMs,
      roster: roster.slice().sort((a, b) => {
        if (a.id === clientId) return -1
        if (b.id === clientId) return 1
        return (a.username || '').localeCompare(b.username || '', 'tr')
      }),
      otherPlayersCount: roster.filter(p => p.id !== clientId).length,
      visibleRemotes: remotes.count,
      activeSessionRoom,
      pendingOutgoingInvite,
      activeIncomingInvite
    }
  }

  function updateSettings(patch) {
    settings = {
      ...settings,
      ...patch,
      lanRoomCode: normalizeRoomCode(patch.lanRoomCode ?? settings.lanRoomCode)
    }
    const saved = saveMpSettings(settings)
    if (joined && typeof patch.suit === 'number') {
      transport?.updateProfile({ suit: patch.suit })
    }
    notifyUi()
    return saved
  }

  function resetSettings() {
    settings = resetMpSettings()
    notifyUi()
    return settings
  }

  async function browseLobby() {
    const kind = resolveTransportChoice(settings.mode)
    const t = ensureTransport(kind)
    if (!t) return
    try {
      await t.browseLobby(settings.mode, normalizeRoomCode(settings.lanRoomCode))
    } catch (err) {
      connStatus = 'error'
      connDetail = err?.message || 'Bağlantı kurulamadı'
      notifyUi()
    }
  }

  async function join(rawUsername, modeOverride) {
    const mode = modeOverride || settings.mode
    const check = validateUsername(rawUsername)
    if (!check.ok) {
      return { ok: false, error: check.error }
    }
    const username = check.value
    const roomCode = normalizeRoomCode(settings.lanRoomCode)

    updateSettings({ username, mode, lanRoomCode: roomCode })
    joining = true
    connDetail = ''
    notifyUi()

    try {
      const kind = resolveTransportChoice(mode)
      const t = ensureTransport(kind)
      if (!t) {
        joining = false
        notifyUi()
        return { ok: false, error: 'Ağ katmanı başlatılamadı.' }
      }

      // Check local cached roster immediately before server roundtrip for instant feedback
      const localDup = roster.some(p => p.id !== clientId && nameKey(p.username) === nameKey(username))
      if (localDup) {
        joining = false
        notifyUi()
        return { ok: false, error: 'Bu isim kullanılıyor, başka bir isim seçin' }
      }

      const localState = getLocalState?.() || { suit: 0 }
      const res = await t.checkAndClaim({
        username,
        mode,
        roomCode,
        suit: localState.suit ?? 0
      })

      if (!res.ok) {
        joining = false
        notifyUi()
        return { ok: false, error: res.error || 'Bu isim kullanılıyor, başka bir isim seçin' }
      }

      joined = true
      joining = false
      activeSessionRoom = mode === 'online' ? 'aegis-world-online' : `aegis-lan-world-${roomCode}`
      lastSendAt = 0
      lastSentKey = ''
      notifyUi()
      return { ok: true, username, mode, transportKind: kind }
    } catch (err) {
      joining = false
      connStatus = 'error'
      connDetail = err?.message || 'Bağlantı hatası'
      notifyUi()
      return { ok: false, error: err?.message || 'Sunucuya bağlanılamadı.' }
    }
  }

  function leave() {
    joined = false
    joining = false
    activeSessionRoom = ''
    pendingOutgoingInvite = null
    if (incomingExpireTimer) {
      clearTimeout(incomingExpireTimer)
      incomingExpireTimer = null
    }
    activeIncomingInvite = null
    onInviteReceived?.(null)
    remotes.clear()
    transport?.leave()
    transport = null
    activeTransportKind = null
    roster = []
    pingMs = 0
    connStatus = 'disconnected'
    notifyUi()
  }

  function sendInvite(targetPlayer) {
    if (!targetPlayer || targetPlayer.id === clientId || !transport) return
    if (!joined) {
      onToast?.('Davet göndermek için önce bir isimle giriş yapın.', 'warn')
      return
    }
    const inviteId = 'inv_' + Math.random().toString(36).slice(2, 10)
    const sessionRoom = `aegis-pair-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36).slice(-4)}`
    const payload = {
      inviteId,
      fromId: clientId,
      fromName: settings.username,
      toId: targetPlayer.id,
      toName: targetPlayer.username,
      sessionRoom,
      ts: Date.now()
    }
    pendingOutgoingInvite = payload
    transport.sendInvite(payload)
    onToast?.(`${targetPlayer.username} kişisine oyun isteği gönderildi.`, 'info')
    notifyUi()
    setTimeout(() => {
      if (pendingOutgoingInvite?.inviteId === inviteId) {
        pendingOutgoingInvite = null
        notifyUi()
      }
    }, 30000)
  }

  function respondToInvite(accepted) {
    const inv = activeIncomingInvite
    if (!inv || !transport) return
    if (incomingExpireTimer) {
      clearTimeout(incomingExpireTimer)
      incomingExpireTimer = null
    }
    activeIncomingInvite = null
    onInviteReceived?.(null)

    transport.sendInviteResponse({
      inviteId: inv.inviteId,
      fromId: clientId,
      fromName: settings.username || 'Oyuncu',
      toId: inv.fromId,
      accepted: !!accepted,
      sessionRoom: inv.sessionRoom
    })

    if (accepted && inv.sessionRoom) {
      activeSessionRoom = inv.sessionRoom
      remotes.clear()
      transport.switchSessionRoom(inv.sessionRoom)
      onToast?.(`${inv.fromName} ile aynı oturuma bağlanıldı!`, 'success')
    } else {
      onToast?.(`${inv.fromName} daveti reddedildi.`, 'info')
    }
    notifyUi()
  }

  function emitShot(payload) {
    if (!joined || !transport) return
    transport.sendShot(payload)
  }

  function emitDestroy(point, radius, dir, continuous = false) {
    if (!joined || !settings.syncDestruction || !transport || remoteBreakDepth > 0) return
    const now = performance.now()
    const key = `${Math.round(point.x)},${Math.round(point.y)},${Math.round(point.z)},${Math.round(radius)}`
    if (key === lastDestroyKey && now - lastDestroyAt < 180) return
    lastDestroyKey = key
    lastDestroyAt = now
    transport.sendDestroy({
      p: [+point.x.toFixed(2), +point.y.toFixed(2), +point.z.toFixed(2)],
      r: +Number(radius).toFixed(2),
      d: dir ? [+dir.x.toFixed(3), +dir.y.toFixed(3), +dir.z.toFixed(3)] : [0, 1, 0],
      c: !!continuous
    })
  }

  function syncSuit(suit) {
    if (joined && transport) transport.updateProfile({ suit })
  }

  function tick(dt, camera, gameMode, simTime) {
    remotes.update(dt, camera, gameMode, simTime)

    if (!joined || !transport || gameMode !== 'play') return
    const now = performance.now()
    const s = getLocalState?.()
    if (!s) return

    const key = `${s.p[0].toFixed(2)},${s.p[1].toFixed(2)},${s.p[2].toFixed(2)},${s.y.toFixed(2)},${s.pt.toFixed(2)},${s.suit},${s.fi},${s.ac}`
    const interval = key === lastSentKey ? STATE_SEND_IDLE_MS : STATE_SEND_ACTIVE_MS
    if (now - lastSendAt < interval) return
    lastSendAt = now
    lastSentKey = key

    transport.sendState({
      u: settings.username,
      ...s
    })
  }

  // Always release username and disconnect cleanly when tab closes or navigates away.
  const handleExit = () => {
    if (transport) {
      try { transport.leave() } catch {}
    }
  }
  window.addEventListener('pagehide', handleExit)
  window.addEventListener('beforeunload', handleExit)

  return {
    get clientId() { return clientId },
    get joined() { return joined },
    get settings() { return settings },
    getSnapshot,
    updateSettings,
    resetSettings,
    browseLobby,
    join,
    leave,
    sendInvite,
    respondToInvite,
    emitShot,
    emitDestroy,
    syncSuit,
    tick,
    dispose() {
      window.removeEventListener('pagehide', handleExit)
      window.removeEventListener('beforeunload', handleExit)
      leave()
    }
  }
}
