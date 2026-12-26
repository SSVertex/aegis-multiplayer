// Online-only multiplayer transports (LAN mode removed):
// 1. SupabaseRealtimeTransport  (Global Online multiplayer via Supabase Realtime)
// 2. BroadcastChannelTransport  (Same-browser multi-tab fallback when Supabase is not configured)

import { createSupabaseClient } from './supabase-realtime.js'
import { nameKey } from './storage.js'

function waitFor(predicate, timeoutMs = 4500, stepMs = 50) {
  return new Promise(resolve => {
    const start = performance.now()
    const timer = setInterval(() => {
      let ok = false
      try { ok = !!predicate() } catch {}
      if (ok || performance.now() - start >= timeoutMs) {
        clearInterval(timer)
        resolve(ok)
      }
    }, stepMs)
  })
}

// ---------------------------------------------------------------------------
// 1. Supabase Realtime Transport (Global Online)
// ---------------------------------------------------------------------------
export function createSupabaseTransport({ url, anonKey, clientId, callbacks }) {
  const client = createSupabaseClient(url, anonKey)
  if (!client) return null

  let lobbyChannel = null
  let worldChannel = null
  let heartbeatDb = null
  let currentProfile = null

  client.onStatus((status, detail) => {
    if (status === 'ping') callbacks.onPing?.(detail)
    else callbacks.onStatus?.(status, detail)
  })

  function emitRoster(presenceMap) {
    const list = []
    for (const [key, meta] of presenceMap.entries()) {
      if (!meta?.username) continue
      list.push({
        id: meta.clientId || key,
        username: meta.username,
        suit: meta.suit ?? 0,
        skin: meta.skin || 'default',
        pvp: meta.pvp !== false && meta.pvp !== 0,
        joinedAt: meta.joinedAt || 0
      })
    }
    callbacks.onRoster?.(list)
  }

  function emitMembers(presenceMap) {
    const ids = new Set()
    for (const [key, meta] of presenceMap.entries()) {
      ids.add(meta?.clientId || key)
    }
    callbacks.onRoomMembers?.(ids)
  }

  async function ensureChannels() {
    await Promise.resolve(client.connect())

    if (!lobbyChannel) {
      let gotPresence = false
      lobbyChannel = client.createChannel('aegis-online-lobby', {
        presenceKey: clientId,
        onPresence(map) {
          gotPresence = true
          emitRoster(map)
        },
        onBroadcast(event, payload) {
          if (event === 'player_left') callbacks.onPlayerLeft?.(payload?.id)
        }
      })
      await waitFor(() => lobbyChannel?.joined, 5000)
      await waitFor(() => gotPresence, 1800)
    }

    if (!worldChannel) {
      worldChannel = client.createChannel('aegis-world-online', {
        presenceKey: clientId,
        onPresence: emitMembers,
        onBroadcast(event, payload) {
          if (!payload || payload.id === clientId) return
          if (event === 'state') callbacks.onState?.(payload)
          else if (event === 'shot') callbacks.onShot?.(payload)
          else if (event === 'destroy') callbacks.onDestroy?.(payload)
          else if (event === 'damage') callbacks.onDamage?.(payload)
          else if (event === 'death') callbacks.onDeath?.(payload)
          else if (event === 'ability') callbacks.onAbility?.(payload)
          else if (event === 'world_reset') callbacks.onWorldReset?.(payload)
          else if (event === 'leave') callbacks.onPlayerLeft?.(payload.id)
        }
      })
      await waitFor(() => worldChannel?.joined, 5000)
    }
  }

  return {
    kind: 'supabase',
    label: 'Online Multiplayer',
    async browseLobby() {
      await ensureChannels()
    },
    async checkAndClaim(profile) {
      await ensureChannels()

      const wanted = nameKey(profile.username)
      const currentMap = lobbyChannel?.getPresenceMap() || new Map()
      for (const [key, meta] of currentMap.entries()) {
        const otherId = meta?.clientId || key
        if (otherId !== clientId && nameKey(meta?.username) === wanted) {
          return { ok: false, error: 'That username is already in use. Please choose another.' }
        }
      }

      const dbClaim = await client.claimUsername(clientId, profile.username)
      if (!dbClaim.ok) {
        return { ok: false, error: 'That username is already in use. Please choose another.' }
      }

      currentProfile = {
        username: profile.username,
        suit: profile.suit ?? 0,
        skin: profile.skin || 'default',
        pvp: profile.pvp !== false,
        clientId,
        joinedAt: Date.now()
      }
      lobbyChannel?.track(currentProfile)
      worldChannel?.track(currentProfile)

      if (heartbeatDb) clearInterval(heartbeatDb)
      heartbeatDb = setInterval(() => {
        client.heartbeatUsername(clientId)
      }, 15000)

      return { ok: true, usedDb: dbClaim.usedDb }
    },
    updateProfile(patch) {
      if (!currentProfile) return
      currentProfile = { ...currentProfile, ...patch }
      lobbyChannel?.track(currentProfile)
      worldChannel?.track(currentProfile)
    },
    sendState(data) {
      worldChannel?.broadcast('state', { ...data, id: clientId })
    },
    sendShot(data) {
      worldChannel?.broadcast('shot', { ...data, id: clientId })
    },
    sendDestroy(data) {
      worldChannel?.broadcast('destroy', { ...data, id: clientId })
    },
    sendDamage(data) {
      worldChannel?.broadcast('damage', { ...data, id: clientId })
    },
    sendDeath(data) {
      worldChannel?.broadcast('death', { ...data, id: clientId })
    },
    sendAbility(data) {
      worldChannel?.broadcast('ability', { ...data, id: clientId })
    },
    sendWorldReset(data) {
      worldChannel?.broadcast('world_reset', { ...data, id: clientId })
    },
    leave() {
      if (heartbeatDb) {
        clearInterval(heartbeatDb)
        heartbeatDb = null
      }
      worldChannel?.broadcast('leave', { id: clientId })
      lobbyChannel?.broadcast('player_left', { id: clientId })
      client.releaseUsername(clientId)
      worldChannel?.leave()
      lobbyChannel?.leave()
      worldChannel = null
      lobbyChannel = null
      currentProfile = null
      client.disconnect()
    }
  }
}

// ---------------------------------------------------------------------------
// 2. BroadcastChannel Fallback (same-browser multi-tab testing without backend)
// ---------------------------------------------------------------------------
export function createBroadcastChannelTransport({ clientId, callbacks }) {
  if (typeof BroadcastChannel === 'undefined') return null
  let channel = null
  let heartbeat = null
  let reaper = null
  let myProfile = null
  const peers = new Map()

  function emitRoster() {
    const list = []
    if (myProfile) list.push({ ...myProfile, id: clientId })
    for (const [id, p] of peers.entries()) {
      list.push({ ...p, id })
    }
    callbacks.onRoster?.(list)
    callbacks.onRoomMembers?.(new Set(list.map(p => p.id)))
  }

  function ensureOpen() {
    if (channel) return
    peers.clear()
    channel = new BroadcastChannel('aegis-online-local')
    channel.addEventListener('message', ev => {
      const msg = ev.data
      if (!msg || msg.id === clientId) return
      const now = Date.now()
      switch (msg.type) {
        case 'hello':
          if (msg.profile) peers.set(msg.id, { ...msg.profile, id: msg.id, lastSeen: now })
          if (myProfile) channel.postMessage({ type: 'pong_peer', id: clientId, profile: myProfile })
          emitRoster()
          break
        case 'pong_peer':
        case 'profile':
          if (msg.profile) peers.set(msg.id, { ...msg.profile, id: msg.id, lastSeen: now })
          emitRoster()
          break
        case 'leave':
          peers.delete(msg.id)
          emitRoster()
          callbacks.onPlayerLeft?.(msg.id)
          break
        case 'state':
          callbacks.onState?.(msg.data)
          break
        case 'shot':
          callbacks.onShot?.(msg.data)
          break
        case 'destroy':
          callbacks.onDestroy?.(msg.data)
          break
        case 'damage':
          callbacks.onDamage?.(msg.data)
          break
        case 'death':
          callbacks.onDeath?.(msg.data)
          break
        case 'ability':
          callbacks.onAbility?.(msg.data)
          break
        case 'world_reset':
          callbacks.onWorldReset?.(msg.data)
          break
      }
    })
    channel.postMessage({ type: 'hello', id: clientId, profile: myProfile })
    callbacks.onStatus?.('connected')
    callbacks.onPing?.(1)

    if (heartbeat) clearInterval(heartbeat)
    heartbeat = setInterval(() => {
      if (myProfile && channel) channel.postMessage({ type: 'profile', id: clientId, profile: myProfile })
    }, 2000)

    if (reaper) clearInterval(reaper)
    reaper = setInterval(() => {
      const cutoff = Date.now() - 7000
      let changed = false
      for (const [id, p] of peers.entries()) {
        if (p.lastSeen < cutoff) {
          peers.delete(id)
          callbacks.onPlayerLeft?.(id)
          changed = true
        }
      }
      if (changed) emitRoster()
    }, 2000)
  }

  return {
    kind: 'local-tabs',
    label: 'Local Browser Tabs',
    async browseLobby() {
      ensureOpen()
      await new Promise(r => setTimeout(r, 140))
      emitRoster()
    },
    async checkAndClaim(profile) {
      ensureOpen()
      await new Promise(r => setTimeout(r, 180))
      const wanted = nameKey(profile.username)
      for (const p of peers.values()) {
        if (p.username && nameKey(p.username) === wanted) {
          return { ok: false, error: 'That username is already in use. Please choose another.' }
        }
      }
      myProfile = {
        username: profile.username,
        suit: profile.suit ?? 0,
        skin: profile.skin || 'default',
        pvp: profile.pvp !== false,
        clientId,
        joinedAt: Date.now()
      }
      channel?.postMessage({ type: 'hello', id: clientId, profile: myProfile })
      emitRoster()
      return { ok: true, usedDb: false }
    },
    updateProfile(patch) {
      if (!myProfile) return
      myProfile = { ...myProfile, ...patch }
      channel?.postMessage({ type: 'profile', id: clientId, profile: myProfile })
      emitRoster()
    },
    sendState(data) {
      channel?.postMessage({ type: 'state', id: clientId, data: { ...data, id: clientId } })
    },
    sendShot(data) {
      channel?.postMessage({ type: 'shot', id: clientId, data: { ...data, id: clientId } })
    },
    sendDestroy(data) {
      channel?.postMessage({ type: 'destroy', id: clientId, data: { ...data, id: clientId } })
    },
    sendDamage(data) {
      channel?.postMessage({ type: 'damage', id: clientId, data: { ...data, id: clientId } })
    },
    sendDeath(data) {
      channel?.postMessage({ type: 'death', id: clientId, data: { ...data, id: clientId } })
    },
    sendAbility(data) {
      channel?.postMessage({ type: 'ability', id: clientId, data: { ...data, id: clientId } })
    },
    sendWorldReset(data) {
      channel?.postMessage({ type: 'world_reset', id: clientId, data: { ...data, id: clientId } })
    },
    leave() {
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null }
      if (reaper) { clearInterval(reaper); reaper = null }
      if (channel) {
        try { channel.postMessage({ type: 'leave', id: clientId }) } catch {}
        try { channel.close() } catch {}
        channel = null
      }
      peers.clear()
      myProfile = null
      callbacks.onStatus?.('disconnected')
    }
  }
}
