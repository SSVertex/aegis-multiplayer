// Zero-dependency Supabase Realtime v2 (Phoenix Channels) + optional RPC client.
// Uses WebSocket Presence for live player discovery & automatic disconnect cleanup,
// Broadcast for low-latency state/event sync, and optional Postgres RPC for global
// unique username locking when supabase/schema.sql has been applied.

function toWsUrl(httpUrl, anonKey) {
  const base = httpUrl.replace(/\/+$/, '')
  const wsBase = base.startsWith('https://')
    ? 'wss://' + base.slice('https://'.length)
    : base.startsWith('http://')
      ? 'ws://' + base.slice('http://'.length)
      : base
  return `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`
}

export function createSupabaseClient(url, anonKey) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '')
  const cleanKey = String(anonKey || '').trim()
  if (!cleanUrl || !cleanKey) return null

  let ws = null
  let refCounter = 1
  let heartbeatTimer = null
  let reconnectTimer = null
  let manualClose = false
  let rpcAvailable = null // null = unknown, true/false after first probe
  let connectPromise = null
  let isOpen = false
  let reconnectAttempt = 0
  let statusHandler = () => {}
  let rttMs = 0
  let pendingPingAt = 0

  const channels = new Map() // topic -> ChannelState

  const nextRef = () => String(refCounter++)

  function send(msg) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    try {
      ws.send(JSON.stringify(msg))
      return true
    } catch {
      return false
    }
  }

  function startHeartbeat() {
    stopHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (!isOpen) return
      pendingPingAt = performance.now()
      send({
        topic: 'phoenix',
        event: 'heartbeat',
        payload: {},
        ref: nextRef()
      })
    }, 20000)
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  function flattenPresence(state) {
    const out = new Map()
    for (const [key, entry] of Object.entries(state || {})) {
      const metas = entry?.metas
      if (Array.isArray(metas) && metas.length > 0) {
        out.set(key, metas[metas.length - 1])
      }
    }
    return out
  }

  function joinChannelInternal(ch) {
    if (!isOpen) return
    ch.joinRef = nextRef()
    ch.joined = false
    send({
      topic: ch.topic,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: ch.presenceKey || '' }
        }
      },
      ref: ch.joinRef,
      join_ref: ch.joinRef
    })
  }

  function ensureSocket() {
    if (isOpen && ws?.readyState === WebSocket.OPEN) return Promise.resolve()
    if (connectPromise) return connectPromise

    manualClose = false
    statusHandler(reconnectAttempt > 0 ? 'reconnecting' : 'connecting')

    connectPromise = new Promise((resolve, reject) => {
      let settled = false
      const wsUrl = toWsUrl(cleanUrl, cleanKey)
      let socket
      try {
        socket = new WebSocket(wsUrl)
      } catch (err) {
        connectPromise = null
        statusHandler('error', err?.message || 'WebSocket başlatılamadı')
        reject(err)
        return
      }
      ws = socket

      const openTimeout = setTimeout(() => {
        if (!settled) {
          settled = true
          connectPromise = null
          try { socket.close() } catch {}
          statusHandler('error', 'Supabase Realtime zaman aşımı')
          reject(new Error('Supabase Realtime bağlantısı zaman aşımına uğradı.'))
        }
      }, 10000)

      socket.addEventListener('open', () => {
        clearTimeout(openTimeout)
        isOpen = true
        reconnectAttempt = 0
        startHeartbeat()
        statusHandler('connected')
        for (const ch of channels.values()) joinChannelInternal(ch)
        if (!settled) {
          settled = true
          connectPromise = null
          resolve()
        }
      })

      socket.addEventListener('message', ev => {
        let msg
        try {
          msg = JSON.parse(ev.data)
        } catch {
          return
        }
        const { topic, event, payload, ref } = msg
        if (topic === 'phoenix' && event === 'phx_reply' && pendingPingAt > 0) {
          rttMs = Math.max(1, Math.round(performance.now() - pendingPingAt))
          pendingPingAt = 0
          statusHandler('ping', rttMs)
          return
        }
        const ch = channels.get(topic)
        if (!ch) return

        if (event === 'phx_reply' && ref === ch.joinRef) {
          if (payload?.status === 'ok') {
            ch.joined = true
            if (ch.lastPresence) ch.track(ch.lastPresence)
            ch.onJoin?.()
          } else {
            ch.onError?.(payload?.response?.reason || 'Kanala bağlanılamadı')
          }
          return
        }

        if (event === 'presence_state') {
          ch.presenceState = payload && typeof payload === 'object' ? { ...payload } : {}
          ch.onPresence?.(flattenPresence(ch.presenceState))
          return
        }

        if (event === 'presence_diff') {
          const joins = payload?.joins || {}
          const leaves = payload?.leaves || {}
          for (const key of Object.keys(leaves)) {
            const leftRefs = new Set((leaves[key]?.metas || []).map(m => m.phx_ref))
            const existing = ch.presenceState[key]?.metas || []
            const remaining = existing.filter(m => !leftRefs.has(m.phx_ref))
            if (remaining.length) ch.presenceState[key] = { metas: remaining }
            else delete ch.presenceState[key]
          }
          for (const [key, entry] of Object.entries(joins)) {
            const existing = ch.presenceState[key]?.metas || []
            const added = entry?.metas || []
            ch.presenceState[key] = { metas: existing.concat(added) }
          }
          ch.onPresence?.(flattenPresence(ch.presenceState))
          return
        }

        if (event === 'broadcast' && payload?.event) {
          ch.onBroadcast?.(payload.event, payload.payload)
        }
      })

      socket.addEventListener('error', () => {
        if (!settled) {
          clearTimeout(openTimeout)
          settled = true
          connectPromise = null
          statusHandler('error', 'Supabase bağlantı hatası')
          reject(new Error('Supabase Realtime bağlantısı kurulamadı. URL ve Anon Key değerlerini kontrol edin.'))
        }
      })

      socket.addEventListener('close', () => {
        clearTimeout(openTimeout)
        isOpen = false
        stopHeartbeat()
        for (const ch of channels.values()) ch.joined = false
        connectPromise = null
        if (!settled) {
          settled = true
          reject(new Error('Supabase Realtime bağlantısı kapandı.'))
        }
        if (!manualClose && channels.size > 0) {
          scheduleReconnect()
        } else if (manualClose) {
          statusHandler('disconnected')
        }
      })
    })
  }

  function scheduleReconnect() {
    if (reconnectTimer || manualClose) return
    reconnectAttempt = Math.min(reconnectAttempt + 1, 6)
    const delay = Math.min(12000, 1000 * 2 ** (reconnectAttempt - 1))
    statusHandler('reconnecting', delay)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!manualClose && channels.size > 0) {
        ensureSocket().catch(() => scheduleReconnect())
      }
    }, delay)
  }

  async function rpc(fnName, body, keepalive = false) {
    if (rpcAvailable === false) return { skipped: true }
    try {
      const res = await fetch(`${cleanUrl}/rest/v1/rpc/${fnName}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`
        },
        body: JSON.stringify(body),
        keepalive
      })
      if (res.status === 404) {
        rpcAvailable = false
        return { skipped: true }
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        if (text.includes('PGRST202') || text.includes('does not exist')) {
          rpcAvailable = false
          return { skipped: true }
        }
        return { error: text || `HTTP ${res.status}` }
      }
      rpcAvailable = true
      const data = await res.json().catch(() => null)
      return { ok: true, data }
    } catch (err) {
      return { error: err?.message || 'Ağ hatası' }
    }
  }

  function createChannel(name, { presenceKey, onPresence, onBroadcast, onJoin, onError } = {}) {
    const topic = `realtime:${name}`
    const existing = channels.get(topic)
    if (existing) existing.leave()

    const ch = {
      name,
      topic,
      presenceKey,
      joinRef: null,
      joined: false,
      presenceState: {},
      lastPresence: null,
      onPresence,
      onBroadcast,
      onJoin,
      onError,
      track(data) {
        ch.lastPresence = data
        if (!ch.joined) return false
        return send({
          topic: ch.topic,
          event: 'presence',
          payload: {
            type: 'presence',
            event: 'track',
            payload: data
          },
          ref: nextRef(),
          join_ref: ch.joinRef
        })
      },
      untrack() {
        ch.lastPresence = null
        if (!ch.joined) return false
        return send({
          topic: ch.topic,
          event: 'presence',
          payload: {
            type: 'presence',
            event: 'untrack'
          },
          ref: nextRef(),
          join_ref: ch.joinRef
        })
      },
      broadcast(eventName, data) {
        if (!ch.joined) return false
        return send({
          topic: ch.topic,
          event: 'broadcast',
          payload: {
            type: 'broadcast',
            event: eventName,
            payload: data
          },
          ref: nextRef(),
          join_ref: ch.joinRef
        })
      },
      getPresenceMap() {
        return flattenPresence(ch.presenceState)
      },
      leave() {
        if (ch.joined) {
          ch.untrack()
          send({
            topic: ch.topic,
            event: 'phx_leave',
            payload: {},
            ref: nextRef(),
            join_ref: ch.joinRef
          })
        }
        channels.delete(topic)
      }
    }

    channels.set(topic, ch)
    if (isOpen) joinChannelInternal(ch)
    return ch
  }

  return {
    get url() { return cleanUrl },
    get ping() { return rttMs },
    get connected() { return isOpen },
    onStatus(fn) { statusHandler = fn },
    connect: ensureSocket,
    createChannel,
    rpc,
    async claimUsername(clientId, username, mode, roomCode) {
      const res = await rpc('aegis_claim_username', {
        p_client_id: clientId,
        p_username: username,
        p_mode: mode,
        p_room_code: roomCode
      })
      if (res.skipped) return { ok: true, usedDb: false }
      if (res.error) return { ok: true, usedDb: false, warning: res.error }
      if (res.data === false || res.data?.ok === false) {
        return { ok: false, usedDb: true, reason: 'taken' }
      }
      return { ok: true, usedDb: true }
    },
    heartbeatUsername(clientId, roomCode) {
      if (rpcAvailable !== true) return
      rpc('aegis_heartbeat_username', {
        p_client_id: clientId,
        p_room_code: roomCode
      })
    },
    releaseUsername(clientId) {
      if (rpcAvailable !== true) return
      rpc('aegis_release_username', { p_client_id: clientId }, true)
    },
    disconnect() {
      manualClose = true
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      stopHeartbeat()
      for (const ch of [...channels.values()]) ch.leave()
      channels.clear()
      if (ws) {
        try { ws.close() } catch {}
        ws = null
      }
      isOpen = false
      statusHandler('disconnected')
    }
  }
}
