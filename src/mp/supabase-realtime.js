// Zero-dependency Supabase Realtime v2 (Phoenix Channels) + optional RPC client.
// Every async/Promise call is guarded with Promise.resolve(...) and try/catch so
// undefined return values can never throw "Cannot read properties of undefined (reading 'catch')".

function safeCatch(value, handler) {
  try {
    return Promise.resolve(value).catch(handler)
  } catch (err) {
    try { handler?.(err) } catch {}
    return Promise.resolve(undefined)
  }
}

function toWsUrl(httpUrl, anonKey) {
  const base = String(httpUrl || '').replace(/\/+$/, '')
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
  let rpcAvailable = null
  let connectPromise = null
  let isOpen = false
  let reconnectAttempt = 0
  let statusHandler = () => {}
  let rttMs = 0
  let pendingPingAt = 0

  const channels = new Map()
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
      send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: nextRef() })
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
      const finishResolve = () => {
        if (!settled) {
          settled = true
          connectPromise = null
          resolve()
        }
      }
      const finishReject = err => {
        if (!settled) {
          settled = true
          connectPromise = null
          reject(err instanceof Error ? err : new Error(String(err || 'Connection error')))
        }
      }

      let socket
      try {
        socket = new WebSocket(toWsUrl(cleanUrl, cleanKey))
      } catch (err) {
        statusHandler('error', err?.message || 'Unable to start WebSocket')
        finishReject(err)
        return
      }
      ws = socket

      const openTimeout = setTimeout(() => {
        try { socket.close() } catch {}
        statusHandler('error', 'Realtime connection timed out')
        finishReject(new Error('Supabase Realtime connection timed out.'))
      }, 10000)

      socket.addEventListener('open', () => {
        clearTimeout(openTimeout)
        isOpen = true
        reconnectAttempt = 0
        startHeartbeat()
        statusHandler('connected')
        for (const ch of channels.values()) joinChannelInternal(ch)
        finishResolve()
      })

      socket.addEventListener('message', ev => {
        let msg
        try {
          msg = JSON.parse(ev.data)
        } catch {
          return
        }
        const { topic, event, payload, ref } = msg || {}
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
            ch.onError?.(payload?.response?.reason || 'Failed to join channel')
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
        clearTimeout(openTimeout)
        statusHandler('error', 'Realtime connection error')
        finishReject(new Error('Could not connect to Supabase Realtime. Verify your URL and Anon Key.'))
      })

      socket.addEventListener('close', () => {
        clearTimeout(openTimeout)
        isOpen = false
        stopHeartbeat()
        for (const ch of channels.values()) ch.joined = false
        finishReject(new Error('Supabase Realtime connection closed.'))
        if (!manualClose && channels.size > 0) {
          scheduleReconnect()
        } else if (manualClose) {
          statusHandler('disconnected')
        }
      })
    })

    return connectPromise
  }

  function scheduleReconnect() {
    if (reconnectTimer || manualClose) return
    reconnectAttempt = Math.min(reconnectAttempt + 1, 6)
    const delay = Math.min(12000, 1000 * 2 ** (reconnectAttempt - 1))
    statusHandler('reconnecting', delay)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (!manualClose && channels.size > 0) {
        safeCatch(ensureSocket(), () => scheduleReconnect())
      }
    }, delay)
  }

  async function rpc(fnName, body, keepalive = false) {
    if (rpcAvailable === false || typeof fetch !== 'function') return { skipped: true }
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
      if (!res) return { skipped: true }
      if (res.status === 404) {
        rpcAvailable = false
        return { skipped: true }
      }
      if (!res.ok) {
        const text = typeof res.text === 'function'
          ? await safeCatch(res.text(), () => '')
          : ''
        if (String(text).includes('PGRST202') || String(text).includes('does not exist')) {
          rpcAvailable = false
          return { skipped: true }
        }
        return { error: text || `HTTP ${res.status}` }
      }
      rpcAvailable = true
      const data = typeof res.json === 'function'
        ? await safeCatch(res.json(), () => null)
        : null
      return { ok: true, data }
    } catch (err) {
      return { error: err?.message || 'Network error' }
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
          payload: { type: 'presence', event: 'track', payload: data },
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
          payload: { type: 'presence', event: 'untrack' },
          ref: nextRef(),
          join_ref: ch.joinRef
        })
      },
      broadcast(eventName, data) {
        if (!ch.joined) return false
        return send({
          topic: ch.topic,
          event: 'broadcast',
          payload: { type: 'broadcast', event: eventName, payload: data },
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
    onStatus(fn) { statusHandler = typeof fn === 'function' ? fn : () => {} },
    connect: () => safeCatch(ensureSocket(), err => { throw err }),
    createChannel,
    rpc,
    async claimUsername(clientId, username) {
      const res = await rpc('aegis_claim_username', {
        p_client_id: clientId,
        p_username: username,
        p_mode: 'online',
        p_room_code: 'ONLINE'
      })
      if (res.skipped || res.error) return { ok: true, usedDb: false }
      if (res.data === false || res.data?.ok === false) {
        return { ok: false, usedDb: true, reason: 'taken' }
      }
      return { ok: true, usedDb: true }
    },
    heartbeatUsername(clientId) {
      if (rpcAvailable !== true) return
      safeCatch(rpc('aegis_heartbeat_username', {
        p_client_id: clientId,
        p_room_code: 'ONLINE'
      }), () => {})
    },
    releaseUsername(clientId) {
      if (rpcAvailable !== true) return
      safeCatch(rpc('aegis_release_username', { p_client_id: clientId }, true), () => {})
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
