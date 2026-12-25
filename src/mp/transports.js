// Unified multiplayer transports:
// 1. SupabaseRealtimeTransport  (Global Online + Cloud LAN rooms over Supabase)
// 2. LocalWebSocketTransport    (True offline/Wi-Fi LAN via server/lan-server.mjs)
// 3. BroadcastChannelTransport  (Instant zero-config multi-tab test in same browser)

import { createSupabaseClient } from './supabase-realtime.js'
import { nameKey } from './storage.js'

function waitFor(predicate, timeoutMs = 4500, stepMs = 50) {
  return new Promise(resolve => {
    const start = performance.now()
    const timer = setInterval(() => {
      if (predicate() || performance.now() - start >= timeoutMs) {
        clearInterval(timer)
        resolve(predicate())
      }
    }, stepMs)
  })
}

// ---------------------------------------------------------------------------
// 1. Supabase Realtime Transport
// ---------------------------------------------------------------------------
export function createSupabaseTransport({ url, anonKey, clientId, callbacks }) {
  const client = createSupabaseClient(url, anonKey)
  if (!client) return null

  let lobbyChannel = null
  let roomChannel = null
  let heartbeatDb = null
  let currentRoom = null
  let currentProfile = null

  client.onStatus((status, detail) => {
    if (status === 'ping') callbacks.onPing?.(detail)
    else callbacks.onStatus?.(status, detail)
  })

  function emitLobby(presenceMap) {
    const list = []
    for (const [key, meta] of presenceMap.entries()) {
      if (!meta?.username) continue
      list.push({
        id: meta.clientId || key,
        username: meta.username,
        mode: meta.mode || 'online',
        roomCode: meta.roomCode || '',
        suit: meta.suit ?? 0,
        sessionRoom: meta.sessionRoom || '',
        joinedAt: meta.joinedAt || 0
      })
    }
    callbacks.onRoster?.(list)
  }

  function emitRoomPresence(presenceMap) {
    const ids = new Set()
    for (const [key, meta] of presenceMap.entries()) {
      ids.add(meta?.clientId || key)
    }
    callbacks.onRoomMembers?.(ids, presenceMap)
  }

  async function joinLobby(mode, roomCode) {
    await client.connect()
    const topicName = mode === 'lan' ? `aegis-lan-${roomCode}` : 'aegis-online-lobby'
    if (lobbyChannel && lobbyChannel.name === topicName) return

    if (lobbyChannel) lobbyChannel.leave()
    let gotPresence = false
    lobbyChannel = client.createChannel(topicName, {
      presenceKey: clientId,
      onPresence(map) {
        gotPresence = true
        emitLobby(map)
      },
      onBroadcast(event, payload) {
        if (event === 'invite') callbacks.onInvite?.(payload)
        else if (event === 'invite_response') callbacks.onInviteResponse?.(payload)
        else if (event === 'player_left') callbacks.onPlayerLeft?.(payload?.id)
      }
    })
    await waitFor(() => lobbyChannel.joined, 5000)
    await waitFor(() => gotPresence, 1800)
  }

  async function joinRoom(roomName) {
    if (currentRoom === roomName && roomChannel) return
    if (roomChannel) {
      roomChannel.broadcast('leave', { id: clientId })
      roomChannel.leave()
      roomChannel = null
    }
    currentRoom = roomName
    roomChannel = client.createChannel(roomName, {
      presenceKey: clientId,
      onPresence: emitRoomPresence,
      onBroadcast(event, payload) {
        if (!payload || payload.id === clientId) return
        if (event === 'state') callbacks.onState?.(payload)
        else if (event === 'shot') callbacks.onShot?.(payload)
        else if (event === 'destroy') callbacks.onDestroy?.(payload)
        else if (event === 'leave') callbacks.onPlayerLeft?.(payload.id)
      }
    })
    await waitFor(() => roomChannel.joined, 5000)
    if (currentProfile) roomChannel.track(currentProfile)
  }

  return {
    kind: 'supabase',
    label: 'Supabase Realtime',
    async browseLobby(mode, roomCode) {
      await joinLobby(mode, roomCode)
    },
    async checkAndClaim(profile) {
      const targetMode = profile.mode
      const roomCode = profile.roomCode || 'AEGIS-LAN'
      await joinLobby(targetMode, roomCode)

      const wanted = nameKey(profile.username)
      const currentMap = lobbyChannel?.getPresenceMap() || new Map()
      for (const [key, meta] of currentMap.entries()) {
        const otherId = meta?.clientId || key
        if (otherId !== clientId && nameKey(meta?.username) === wanted) {
          return { ok: false, error: 'Bu isim kullanılıyor, başka bir isim seçin' }
        }
      }

      const dbClaim = await client.claimUsername(clientId, profile.username, targetMode, roomCode)
      if (!dbClaim.ok) {
        return { ok: false, error: 'Bu isim kullanılıyor, başka bir isim seçin' }
      }

      currentProfile = {
        ...profile,
        clientId,
        joinedAt: Date.now()
      }
      lobbyChannel.track(currentProfile)

      if (heartbeatDb) clearInterval(heartbeatDb)
      heartbeatDb = setInterval(() => {
        client.heartbeatUsername(clientId, roomCode)
      }, 15000)

      const playRoom = targetMode === 'online'
        ? 'aegis-world-online'
        : `aegis-lan-world-${roomCode}`
      await joinRoom(playRoom)
      return { ok: true, usedDb: dbClaim.usedDb }
    },
    async switchSessionRoom(sessionRoom) {
      if (currentProfile) {
        currentProfile = { ...currentProfile, sessionRoom }
        lobbyChannel?.track(currentProfile)
      }
      await joinRoom(sessionRoom)
    },
    updateProfile(patch) {
      if (!currentProfile) return
      currentProfile = { ...currentProfile, ...patch }
      lobbyChannel?.track(currentProfile)
      roomChannel?.track(currentProfile)
    },
    sendState(data) {
      roomChannel?.broadcast('state', { ...data, id: clientId })
    },
    sendShot(data) {
      roomChannel?.broadcast('shot', { ...data, id: clientId })
    },
    sendDestroy(data) {
      roomChannel?.broadcast('destroy', { ...data, id: clientId })
    },
    sendInvite(payload) {
      lobbyChannel?.broadcast('invite', payload)
    },
    sendInviteResponse(payload) {
      lobbyChannel?.broadcast('invite_response', payload)
    },
    leave() {
      if (heartbeatDb) {
        clearInterval(heartbeatDb)
        heartbeatDb = null
      }
      roomChannel?.broadcast('leave', { id: clientId })
      lobbyChannel?.broadcast('player_left', { id: clientId })
      client.releaseUsername(clientId)
      roomChannel?.leave()
      lobbyChannel?.leave()
      roomChannel = null
      lobbyChannel = null
      currentRoom = null
      currentProfile = null
      client.disconnect()
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Local Node.js WebSocket LAN Transport (server/lan-server.mjs)
// ---------------------------------------------------------------------------
export function createLocalWebSocketTransport({ serverUrl, clientId, callbacks }) {
  let ws = null
  let pingTimer = null
  let reconnectTimer = null
  let manualClose = false
  let opened = false
  let lastClaim = null
  let pendingClaimResolve = null
  let lastPingAt = 0

  function send(msg) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    try {
      ws.send(JSON.stringify(msg))
      return true
    } catch {
      return false
    }
  }

  function startPing() {
    stopPing()
    pingTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) {
        lastPingAt = performance.now()
        send({ type: 'ping', t: Date.now() })
      }
    }, 5000)
  }

  function stopPing() {
    if (pingTimer) {
      clearInterval(pingTimer)
      pingTimer = null
    }
  }

  function connect() {
    if (opened && ws?.readyState === WebSocket.OPEN) return Promise.resolve()
    manualClose = false
    callbacks.onStatus?.('connecting')
    return new Promise((resolve, reject) => {
      let settled = false
      let socket
      try {
        socket = new WebSocket(serverUrl)
      } catch (err) {
        callbacks.onStatus?.('error', 'Geçersiz sunucu adresi')
        reject(new Error('Geçersiz yerel sunucu adresi: ' + serverUrl))
        return
      }
      ws = socket
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true
          try { socket.close() } catch {}
          callbacks.onStatus?.('error', 'Yerel sunucuya ulaşılamadı')
          reject(new Error('Yerel LAN sunucusuna bağlanılamadı. "npm run lan" çalışıyor mu?'))
        }
      }, 6000)

      socket.addEventListener('open', () => {
        clearTimeout(timer)
        opened = true
        settled = true
        startPing()
        callbacks.onStatus?.('connected')
        if (lastClaim) send({ type: 'claim', ...lastClaim })
        resolve()
      })

      socket.addEventListener('message', ev => {
        let msg
        try { msg = JSON.parse(ev.data) } catch { return }
        switch (msg.type) {
          case 'pong':
            if (lastPingAt > 0) {
              callbacks.onPing?.(Math.max(1, Math.round(performance.now() - lastPingAt)))
              lastPingAt = 0
            }
            break
          case 'roster':
            callbacks.onRoster?.(Array.isArray(msg.players) ? msg.players : [])
            break
          case 'claim_ok':
            if (pendingClaimResolve) {
              pendingClaimResolve({ ok: true, usedDb: false })
              pendingClaimResolve = null
            }
            break
          case 'claim_err':
            if (pendingClaimResolve) {
              pendingClaimResolve({ ok: false, error: msg.error || 'Bu isim kullanılıyor, başka bir isim seçin' })
              pendingClaimResolve = null
            }
            break
          case 'room_members':
            callbacks.onRoomMembers?.(new Set(msg.ids || []))
            break
          case 'state':
            if (msg.data?.id !== clientId) callbacks.onState?.(msg.data)
            break
          case 'shot':
            if (msg.data?.id !== clientId) callbacks.onShot?.(msg.data)
            break
          case 'destroy':
            if (msg.data?.id !== clientId) callbacks.onDestroy?.(msg.data)
            break
          case 'player_left':
            callbacks.onPlayerLeft?.(msg.id)
            break
          case 'invite':
            callbacks.onInvite?.(msg.payload)
            break
          case 'invite_response':
            callbacks.onInviteResponse?.(msg.payload)
            break
        }
      })

      socket.addEventListener('error', () => {
        clearTimeout(timer)
        if (!settled) {
          settled = true
          callbacks.onStatus?.('error', 'Yerel sunucu hatası')
          reject(new Error('Yerel LAN sunucusuna bağlanılamadı (' + serverUrl + ').'))
        }
      })

      socket.addEventListener('close', () => {
        clearTimeout(timer)
        opened = false
        stopPing()
        if (pendingClaimResolve) {
          pendingClaimResolve({ ok: false, error: 'Sunucu bağlantısı koptu.' })
          pendingClaimResolve = null
        }
        if (!manualClose) {
          callbacks.onStatus?.('reconnecting')
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            if (!manualClose) connect().catch(() => {})
          }, 2500)
        } else {
          callbacks.onStatus?.('disconnected')
        }
      })
    })
  }

  return {
    kind: 'local',
    label: 'Yerel LAN Sunucusu',
    async browseLobby(mode, roomCode) {
      await connect()
      send({ type: 'browse', clientId, mode, roomCode })
    },
    async checkAndClaim(profile) {
      await connect()
      return new Promise(resolve => {
        lastClaim = {
          clientId,
          username: profile.username,
          mode: profile.mode,
          roomCode: profile.roomCode || 'AEGIS-LAN',
          suit: profile.suit ?? 0
        }
        pendingClaimResolve = resolve
        send({ type: 'claim', ...lastClaim })
        setTimeout(() => {
          if (pendingClaimResolve === resolve) {
            pendingClaimResolve = null
            resolve({ ok: false, error: 'Sunucu yanıt vermedi.' })
          }
        }, 5000)
      })
    },
    async switchSessionRoom(sessionRoom) {
      send({ type: 'join_room', clientId, room: sessionRoom })
    },
    updateProfile(patch) {
      if (lastClaim) lastClaim = { ...lastClaim, ...patch }
      send({ type: 'profile', clientId, patch })
    },
    sendState(data) {
      send({ type: 'state', data: { ...data, id: clientId } })
    },
    sendShot(data) {
      send({ type: 'shot', data: { ...data, id: clientId } })
    },
    sendDestroy(data) {
      send({ type: 'destroy', data: { ...data, id: clientId } })
    },
    sendInvite(payload) {
      send({ type: 'invite', payload })
    },
    sendInviteResponse(payload) {
      send({ type: 'invite_response', payload })
    },
    leave() {
      manualClose = true
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      stopPing()
      send({ type: 'leave', clientId })
      lastClaim = null
      try { ws?.close() } catch {}
      ws = null
      opened = false
      callbacks.onStatus?.('disconnected')
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Same-Browser Multi-Tab Transport (BroadcastChannel zero-config demo/test)
// ---------------------------------------------------------------------------
export function createBroadcastChannelTransport({ clientId, callbacks }) {
  if (typeof BroadcastChannel === 'undefined') return null
  let channel = null
  let heartbeat = null
  let reaper = null
  let currentRoom = 'aegis-tabs-default'
  let myProfile = null
  const peers = new Map() // id -> { ...meta, lastSeen }

  function emitRoster() {
    const list = []
    if (myProfile) list.push({ ...myProfile, id: clientId })
    for (const [id, p] of peers.entries()) {
      list.push({ ...p, id })
    }
    callbacks.onRoster?.(list)
    callbacks.onRoomMembers?.(new Set(list.filter(p => p.sessionRoom === currentRoom || !p.sessionRoom).map(p => p.id)))
  }

  function open(roomCode) {
    const name = `aegis-mp-${roomCode || 'AEGIS-LAN'}`
    if (channel && channel.name === name) return
    if (channel) {
      channel.postMessage({ type: 'leave', id: clientId })
      channel.close()
    }
    peers.clear()
    channel = new BroadcastChannel(name)
    channel.addEventListener('message', ev => {
      const msg = ev.data
      if (!msg || msg.id === clientId) return
      const now = Date.now()
      switch (msg.type) {
        case 'hello':
          peers.set(msg.id, { ...msg.profile, id: msg.id, lastSeen: now })
          if (myProfile) channel.postMessage({ type: 'pong_peer', id: clientId, profile: myProfile })
          emitRoster()
          break
        case 'pong_peer':
        case 'profile':
          peers.set(msg.id, { ...msg.profile, id: msg.id, lastSeen: now })
          emitRoster()
          break
        case 'leave':
          peers.delete(msg.id)
          emitRoster()
          callbacks.onPlayerLeft?.(msg.id)
          break
        case 'state':
          if (msg.data?.room === currentRoom) callbacks.onState?.(msg.data)
          break
        case 'shot':
          if (msg.data?.room === currentRoom) callbacks.onShot?.(msg.data)
          break
        case 'destroy':
          if (msg.data?.room === currentRoom) callbacks.onDestroy?.(msg.data)
          break
        case 'invite':
          callbacks.onInvite?.(msg.payload)
          break
        case 'invite_response':
          callbacks.onInviteResponse?.(msg.payload)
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
    label: 'Aynı Tarayıcı Modu (Demo / Sekme)',
    async browseLobby(mode, roomCode) {
      open(mode === 'lan' ? roomCode : 'ONLINE-LOCAL')
      await new Promise(r => setTimeout(r, 180))
      emitRoster()
    },
    async checkAndClaim(profile) {
      const roomCode = profile.mode === 'lan' ? (profile.roomCode || 'AEGIS-LAN') : 'ONLINE-LOCAL'
      open(roomCode)
      await new Promise(r => setTimeout(r, 220))
      const wanted = nameKey(profile.username)
      for (const p of peers.values()) {
        if (p.username && nameKey(p.username) === wanted) {
          return { ok: false, error: 'Bu isim kullanılıyor, başka bir isim seçin' }
        }
      }
      currentRoom = profile.mode === 'online' ? 'online-world' : `lan-${roomCode}`
      myProfile = { ...profile, clientId, sessionRoom: currentRoom, joinedAt: Date.now() }
      channel?.postMessage({ type: 'hello', id: clientId, profile: myProfile })
      emitRoster()
      return { ok: true, usedDb: false }
    },
    async switchSessionRoom(sessionRoom) {
      currentRoom = sessionRoom
      if (myProfile) {
        myProfile = { ...myProfile, sessionRoom }
        channel?.postMessage({ type: 'profile', id: clientId, profile: myProfile })
      }
      emitRoster()
    },
    updateProfile(patch) {
      if (!myProfile) return
      myProfile = { ...myProfile, ...patch }
      channel?.postMessage({ type: 'profile', id: clientId, profile: myProfile })
      emitRoster()
    },
    sendState(data) {
      channel?.postMessage({ type: 'state', id: clientId, data: { ...data, id: clientId, room: currentRoom } })
    },
    sendShot(data) {
      channel?.postMessage({ type: 'shot', id: clientId, data: { ...data, id: clientId, room: currentRoom } })
    },
    sendDestroy(data) {
      channel?.postMessage({ type: 'destroy', id: clientId, data: { ...data, id: clientId, room: currentRoom } })
    },
    sendInvite(payload) {
      channel?.postMessage({ type: 'invite', id: clientId, payload })
    },
    sendInviteResponse(payload) {
      channel?.postMessage({ type: 'invite_response', id: clientId, payload })
    },
    leave() {
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null }
      if (reaper) { clearInterval(reaper); reaper = null }
      if (channel) {
        channel.postMessage({ type: 'leave', id: clientId })
        channel.close()
        channel = null
      }
      peers.clear()
      myProfile = null
      callbacks.onStatus?.('disconnected')
    }
  }
}
