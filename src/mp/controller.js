// Online-only multiplayer controller (LAN mode removed).
// Handles unique username locking, automatic disconnect cleanup, reconnection,
// cosmetic armor skin syncing, PvP opt-in state, 5-minute world reset sync,
// and state/destruction broadcasting with safe Promise guards.

import {
  getClientId,
  loadMpSettings,
  saveMpSettings,
  resetMpSettings,
  validateUsername,
  nameKey
} from './storage.js'
import {
  createSupabaseTransport,
  createBroadcastChannelTransport
} from './transports.js'
import { createRemotePlayersManager } from './remote-players.js'
import { WORLD_RESET_INTERVAL_SEC } from './world-reset.js'

const STATE_SEND_ACTIVE_MS = 50 // 20 Hz while moving
const STATE_SEND_IDLE_MS = 450  // ~2.2 Hz heartbeat while idle

export function getBuildConfig() {
  const cfg = typeof __AEGIS_MP_CONFIG__ !== 'undefined' ? __AEGIS_MP_CONFIG__ : {}
  return {
    supabaseUrl: String(cfg.supabaseUrl || '').trim(),
    supabaseAnonKey: String(cfg.supabaseAnonKey || '').trim()
  }
}

export function createMultiplayerController({
  scene,
  labelLayer,
  getLocalState,
  applyRemoteBreak,
  applyWorldReset,
  onIncomingDamage,
  onAbility,
  onSkinChanged,
  onUiChange,
  onToast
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
  let connStatus = 'idle'
  let connDetail = ''
  let pingMs = 0
  let roster = []
  let lastSendAt = 0
  let lastSentKey = ''
  let lastDestroyKey = ''
  let lastDestroyAt = 0
  let remoteBreakDepth = 0
  const resetPeriodMs = WORLD_RESET_INTERVAL_SEC * 1000
  const resetClock = (now = Date.now()) => {
    const cycle = Math.floor(now / resetPeriodMs)
    return { cycle, remaining: (resetPeriodMs - (now % resetPeriodMs)) / 1000 }
  }
  const initialClock = resetClock()
  let worldCycle = initialClock.cycle
  let worldResetRemaining = initialClock.remaining
  let lastResetCycle = initialClock.cycle
  let lastResetSecond = -1
  let lastWarnedReset = 0

  function effectiveSupabase() {
    const url = settings.customSupabaseUrl || buildCfg.supabaseUrl
    const anonKey = settings.customSupabaseAnonKey || buildCfg.supabaseAnonKey
    return { url, anonKey, configured: Boolean(url && anonKey) }
  }

  function resolveTransportKind() {
    return effectiveSupabase().configured ? 'supabase' : 'local-tabs'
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
      roster = Array.isArray(players) ? players.filter(p => p && p.username) : []
      remotes.applyRoster(roster)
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
      if (Number.isInteger(packet?.w) && packet.w !== lastResetCycle) return
      remoteBreakDepth++
      try {
        applyRemoteBreak?.(packet)
      } finally {
        remoteBreakDepth--
      }
    },
    onDamage(packet) {
      if (!joined || !packet || packet.target !== clientId) return
      try { onIncomingDamage?.(packet) } catch {}
    },
    onDeath(packet) {
      if (!joined || !packet || packet.id === clientId) return
      remotes.markEliminated(packet.id)
      onToast?.((packet.u || 'A pilot') + ' was eliminated.', 'warn')
      notifyUi()
    },
    onAbility(packet) {
      if (!joined || !packet || packet.id === clientId) return
      remotes.spawnAbility(packet)
      try { onAbility?.(packet) } catch {}
    },
    onWorldReset(packet) {
      const now = Date.now()
      const ts = Number(packet?.ts) || now
      const cycle = Number.isInteger(packet?.cycle) ? packet.cycle : Math.floor(ts / resetPeriodMs)
      if (!Number.isFinite(cycle) || cycle <= lastResetCycle) return
      lastResetCycle = cycle
      lastWarnedReset = 0
      worldResetRemaining = Math.max(0, (cycle + 1) * resetPeriodMs - now) / 1000
      try { applyWorldReset?.(true) } catch {}
      notifyUi()
    },
    onPlayerLeft(id) {
      if (id && id !== clientId) remotes.remove(id)
      notifyUi()
    }
  }

  function ensureTransport(kind) {
    if (transport && activeTransportKind === kind) return transport
    if (transport) {
      try { transport.leave() } catch {}
      transport = null
    }
    remotes.clear()
    roster = []
    if (kind === 'supabase') {
      const { url, anonKey } = effectiveSupabase()
      transport = createSupabaseTransport({ url, anonKey, clientId, callbacks })
    } else {
      transport = createBroadcastChannelTransport({ clientId, callbacks })
    }
    activeTransportKind = kind
    return transport
  }

  function notifyUi() {
    try { onUiChange?.(getSnapshot()) } catch {}
  }

  function getSnapshot() {
    const supa = effectiveSupabase()
    return {
      clientId,
      settings: { ...settings },
      supabaseConfigured: supa.configured,
      transportKind: activeTransportKind || resolveTransportKind(),
      joined,
      joining,
      connStatus,
      connDetail,
      pingMs,
      roster: roster.slice().sort((a, b) => {
        if (a.id === clientId) return -1
        if (b.id === clientId) return 1
        return (a.username || '').localeCompare(b.username || '')
      }),
      visibleRemotes: remotes.count,
      worldResetRemaining
    }
  }

  function updateSettings(patch) {
    settings = { ...settings, ...patch }
    const saved = saveMpSettings(settings)
    if (Object.prototype.hasOwnProperty.call(patch, 'skin')) {
      try { onSkinChanged?.(settings.skin) } catch {}
      if (joined) {
        try { transport?.updateProfile({ skin: settings.skin }) } catch {}
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'pvp') && joined) {
      try { transport?.updateProfile({ pvp: !!settings.pvp }) } catch {}
    }
    notifyUi()
    return saved
  }

  function resetSettings() {
    settings = resetMpSettings()
    try { onSkinChanged?.(settings.skin) } catch {}
    notifyUi()
    return settings
  }

  async function browseLobby() {
    const t = ensureTransport(resolveTransportKind())
    if (!t || typeof t.browseLobby !== 'function') return
    try {
      await Promise.resolve(t.browseLobby())
    } catch (err) {
      connStatus = 'error'
      connDetail = err?.message || 'Unable to reach online service'
      notifyUi()
    }
  }

  async function join(rawUsername) {
    const check = validateUsername(rawUsername)
    if (!check.ok) return { ok: false, error: check.error }
    const username = check.value
    updateSettings({ username })

    joining = true
    connDetail = ''
    notifyUi()

    try {
      const kind = resolveTransportKind()
      const t = ensureTransport(kind)
      if (!t || typeof t.checkAndClaim !== 'function') {
        joining = false
        notifyUi()
        return { ok: false, error: 'Network layer could not initialize.' }
      }

      const dup = roster.some(p => p.id !== clientId && nameKey(p.username) === nameKey(username))
      if (dup) {
        joining = false
        notifyUi()
        return { ok: false, error: 'That username is already in use. Please choose another.' }
      }

      const localState = getLocalState?.() || { suit: 0 }
      const res = await Promise.resolve(t.checkAndClaim({
        username,
        suit: localState.suit ?? 0,
        skin: settings.skin || 'default',
        pvp: !!settings.pvp
      }))

      if (!res?.ok) {
        joining = false
        notifyUi()
        return { ok: false, error: res?.error || 'That username is already in use. Please choose another.' }
      }

      joined = true
      joining = false
      lastSendAt = 0
      lastSentKey = ''
      notifyUi()
      return { ok: true, username, transportKind: kind }
    } catch (err) {
      joining = false
      connStatus = 'error'
      connDetail = err?.message || 'Connection failed'
      notifyUi()
      return { ok: false, error: err?.message || 'Could not connect to server. Retrying...' }
    }
  }

  function leave() {
    joined = false
    joining = false
    remotes.clear()
    try { transport?.leave() } catch {}
    transport = null
    activeTransportKind = null
    roster = []
    pingMs = 0
    connStatus = 'disconnected'
    notifyUi()
  }

  function emitShot(payload) {
    if (!joined || !transport) return
    try { transport.sendShot(payload) } catch {}
  }

  function emitDestroy(point, radius, dir, continuous = false) {
    if (!joined || !settings.syncDestruction || !transport || remoteBreakDepth > 0) return
    const now = performance.now()
    const key = `${Math.round(point.x)},${Math.round(point.y)},${Math.round(point.z)},${Math.round(radius)}`
    if (key === lastDestroyKey && now - lastDestroyAt < 180) return
    lastDestroyKey = key
    lastDestroyAt = now
    try {
      transport.sendDestroy({
        p: [+point.x.toFixed(2), +point.y.toFixed(2), +point.z.toFixed(2)],
        r: +Number(radius).toFixed(2),
        d: dir ? [+dir.x.toFixed(3), +dir.y.toFixed(3), +dir.z.toFixed(3)] : [0, 1, 0],
        c: !!continuous,
        w: lastResetCycle
      })
    } catch {}
  }

  function emitDamage(data) {
    if (!joined || !transport || !data?.target) return
    try {
      transport.sendDamage({
        target: data.target,
        amount: Number(data.amount) || 0,
        dir: Array.isArray(data.dir) ? data.dir : [0, -1, 0],
        kind: data.kind || 'pulse',
        pvp: settings.pvp ? 1 : 0,
        u: settings.username
      })
    } catch {}
  }

  function emitDeath() {
    if (!joined || !transport) return
    try { transport.sendDeath({ u: settings.username }) } catch {}
  }

  function emitAbility(data) {
    if (!joined || !transport || !data) return
    try { transport.sendAbility({ ...data, u: settings.username }) } catch {}
  }

  function syncSuit(suit) {
    if (joined && transport) {
      try { transport.updateProfile({ suit, skin: settings.skin, pvp: !!settings.pvp }) } catch {}
    }
  }

  // One deterministic cycle anchored to UTC time. Every client derives the
  // same countdown and resets on the same 300 s boundary.
  function tickWorldReset() {
    const now = Date.now()
    const clock = resetClock(now)
    worldResetRemaining = clock.remaining
    const nextSec = Math.ceil(worldResetRemaining)
    if (clock.cycle !== worldCycle) {
      worldCycle = clock.cycle
      if (clock.cycle > lastResetCycle) {
        lastResetCycle = clock.cycle
        lastWarnedReset = 0
        try { applyWorldReset?.(false) } catch {}
        if (joined) {
          try { transport?.sendWorldReset({ ts: now, cycle: clock.cycle }) } catch {}
        }
        notifyUi()
      }
      lastResetSecond = nextSec
      return
    }

    if (nextSec === 30 && lastWarnedReset !== 30) {
      lastWarnedReset = 30
      onToast?.('World reset in 30 seconds.', 'warn')
    } else if (nextSec === 10 && lastWarnedReset !== 10) {
      lastWarnedReset = 10
      onToast?.('World reset in 10 seconds.', 'warn')
    }

    if (nextSec !== lastResetSecond) {
      lastResetSecond = nextSec
      notifyUi()
    }
  }

  function tick(dt, camera, gameMode, simTime) {
    remotes.update(dt, camera, gameMode, simTime)

    if (gameMode === 'play' || gameMode === 'pause') {
      tickWorldReset()
    }

    if (!joined || !transport || (gameMode !== 'play' && gameMode !== 'pause')) return
    const now = performance.now()
    const s = getLocalState?.()
    if (!s) return

    const key = `${s.p[0].toFixed(2)},${s.p[1].toFixed(2)},${s.p[2].toFixed(2)},${s.y.toFixed(2)},${s.pt.toFixed(2)},${s.suit},${s.sk},${s.fi},${s.ac},${s.hp ?? 100},${settings.pvp ? 1 : 0}`
    const interval = key === lastSentKey ? STATE_SEND_IDLE_MS : STATE_SEND_ACTIVE_MS
    if (now - lastSendAt < interval) return
    lastSendAt = now
    lastSentKey = key

    try {
      transport.sendState({
        u: settings.username,
        ...s,
        sk: settings.skin || 'default',
        pvp: settings.pvp ? 1 : 0
      })
    } catch {}
  }

  const handleExit = () => {
    try { transport?.leave() } catch {}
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
    emitShot,
    emitDestroy,
    emitDamage,
    emitDeath,
    emitAbility,
    remoteRay: (...args) => remotes.ray(...args),
    remoteTarget: (...args) => remotes.target(...args),
    remoteSplash: (...args) => remotes.splash(...args),
    syncSuit,
    tick,
    dispose() {
      window.removeEventListener('pagehide', handleExit)
      window.removeEventListener('beforeunload', handleExit)
      leave()
    }
  }
}
