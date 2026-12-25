// Zero-dependency Local LAN HTTP + RFC 6455 WebSocket server for AEGIS Multiplayer & LAN.
// Run with: npm run lan
// Serves dist/AEGIS.html on http://<LAN-IP>:4174 and accepts WebSocket connections on /ws.

import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const PORT = Number(process.env.LAN_PORT || process.env.PORT || 4174)
const HOST = process.env.LAN_HOST || '0.0.0.0'
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const DIST_HTML = resolve(fileURLToPath(new URL('../dist/AEGIS.html', import.meta.url)))
const LAB_HTML = resolve(fileURLToPath(new URL('../dist/Motion Lab.html', import.meta.url)))

const clients = new Map() // socket -> ClientState
const nameToClient = new Map() // normalizedName -> ClientState

function normName(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 18)
}
function nameKey(raw) {
  return normName(raw).toLocaleLowerCase('tr-TR')
}
function normRoom(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24) || 'AEGIS-LAN'
}

function getLanAddresses() {
  const ips = []
  const nets = networkInterfaces()
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address)
    }
  }
  return ips
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length
  let header
  if (len < 126) {
    header = Buffer.allocUnsafe(2)
    header[0] = 0x80 | opcode
    header[1] = len
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.allocUnsafe(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payloadBuf])
}

function sendRaw(socket, opcode, buf) {
  if (!socket || socket.destroyed || !socket.writable) return
  try {
    socket.write(encodeFrame(opcode, buf))
  } catch {}
}

function sendJson(socket, obj) {
  sendRaw(socket, 0x1, Buffer.from(JSON.stringify(obj), 'utf8'))
}

function getLobbyKey(mode, roomCode) {
  return mode === 'online' ? 'lobby:online' : `lobby:lan:${normRoom(roomCode)}`
}

function broadcastRoster(lobbyKey) {
  const players = []
  for (const c of clients.values()) {
    if (c.claimed && c.lobbyKey === lobbyKey) {
      players.push({
        id: c.clientId,
        username: c.username,
        mode: c.mode,
        roomCode: c.roomCode,
        suit: c.suit,
        sessionRoom: c.sessionRoom,
        joinedAt: c.joinedAt,
        ip: c.ip
      })
    }
  }
  const msg = { type: 'roster', players }
  for (const c of clients.values()) {
    if (c.lobbyKey === lobbyKey) sendJson(c.socket, msg)
  }
}

function broadcastRoomMembers(room) {
  if (!room) return
  const ids = []
  for (const c of clients.values()) {
    if (c.claimed && c.sessionRoom === room) ids.push(c.clientId)
  }
  const msg = { type: 'room_members', ids }
  for (const c of clients.values()) {
    if (c.claimed && c.sessionRoom === room) sendJson(c.socket, msg)
  }
}

function relayToRoom(sender, msg) {
  if (!sender.sessionRoom) return
  for (const c of clients.values()) {
    if (c !== sender && c.claimed && c.sessionRoom === sender.sessionRoom) {
      sendJson(c.socket, msg)
    }
  }
}

function findByClientId(id) {
  for (const c of clients.values()) {
    if (c.clientId === id) return c
  }
  return null
}

function removeClient(state) {
  if (!clients.has(state.socket)) return
  clients.delete(state.socket)

  if (state.claimed && state.nameKey && nameToClient.get(state.nameKey) === state) {
    nameToClient.delete(state.nameKey)
  }

  const oldLobby = state.lobbyKey
  const oldRoom = state.sessionRoom
  if (state.claimed && oldRoom) {
    for (const c of clients.values()) {
      if (c.sessionRoom === oldRoom) {
        sendJson(c.socket, { type: 'player_left', id: state.clientId })
      }
    }
    broadcastRoomMembers(oldRoom)
  }
  if (oldLobby) broadcastRoster(oldLobby)
  if (state.claimed) {
    console.log(`[-] Ayrıldı: ${state.username} (${state.ip})`)
  }
}

function handleMessage(state, text) {
  let msg
  try { msg = JSON.parse(text) } catch { return }
  state.lastSeen = Date.now()

  switch (msg.type) {
    case 'ping':
      sendJson(state.socket, { type: 'pong', t: msg.t })
      return

    case 'browse': {
      state.clientId = String(msg.clientId || state.clientId)
      state.mode = msg.mode === 'online' ? 'online' : 'lan'
      state.roomCode = normRoom(msg.roomCode)
      state.lobbyKey = getLobbyKey(state.mode, state.roomCode)
      broadcastRoster(state.lobbyKey)
      return
    }

    case 'claim': {
      const clientId = String(msg.clientId || state.clientId)
      const username = normName(msg.username)
      const key = nameKey(username)
      if (username.length < 2) {
        sendJson(state.socket, { type: 'claim_err', error: 'Oyuncu ismi en az 2 karakter olmalıdır.' })
        return
      }
      const existing = nameToClient.get(key)
      if (existing && existing !== state && existing.clientId !== clientId) {
        sendJson(state.socket, { type: 'claim_err', error: 'Bu isim kullanılıyor, başka bir isim seçin' })
        return
      }
      if (state.nameKey && state.nameKey !== key && nameToClient.get(state.nameKey) === state) {
        nameToClient.delete(state.nameKey)
      }
      state.clientId = clientId
      state.username = username
      state.nameKey = key
      state.mode = msg.mode === 'online' ? 'online' : 'lan'
      state.roomCode = normRoom(msg.roomCode)
      state.suit = Number.isInteger(msg.suit) ? msg.suit : 0
      state.lobbyKey = getLobbyKey(state.mode, state.roomCode)
      state.sessionRoom = state.mode === 'online'
        ? 'aegis-world-online'
        : `aegis-lan-world-${state.roomCode}`
      state.claimed = true
      state.joinedAt = Date.now()
      nameToClient.set(key, state)

      sendJson(state.socket, { type: 'claim_ok', room: state.sessionRoom })
      broadcastRoster(state.lobbyKey)
      broadcastRoomMembers(state.sessionRoom)
      console.log(`[+] Katıldı: ${state.username} [${state.mode.toUpperCase()} / ${state.roomCode}] (${state.ip})`)
      return
    }

    case 'join_room': {
      if (!state.claimed) return
      const oldRoom = state.sessionRoom
      const nextRoom = String(msg.room || '').trim().slice(0, 64)
      if (!nextRoom) return
      state.sessionRoom = nextRoom
      if (oldRoom && oldRoom !== nextRoom) {
        for (const c of clients.values()) {
          if (c.sessionRoom === oldRoom) sendJson(c.socket, { type: 'player_left', id: state.clientId })
        }
        broadcastRoomMembers(oldRoom)
      }
      broadcastRoomMembers(nextRoom)
      broadcastRoster(state.lobbyKey)
      return
    }

    case 'profile': {
      if (!state.claimed || !msg.patch) return
      if (Number.isInteger(msg.patch.suit)) state.suit = msg.patch.suit
      if (typeof msg.patch.sessionRoom === 'string') state.sessionRoom = msg.patch.sessionRoom
      broadcastRoster(state.lobbyKey)
      return
    }

    case 'state':
      if (!state.claimed || !msg.data) return
      relayToRoom(state, { type: 'state', data: { ...msg.data, id: state.clientId, u: state.username } })
      return

    case 'shot':
      if (!state.claimed || !msg.data) return
      relayToRoom(state, { type: 'shot', data: { ...msg.data, id: state.clientId } })
      return

    case 'destroy':
      if (!state.claimed || !msg.data) return
      relayToRoom(state, { type: 'destroy', data: { ...msg.data, id: state.clientId } })
      return

    case 'invite': {
      const payload = msg.payload
      if (!payload?.toId) return
      const target = findByClientId(payload.toId)
      if (target) sendJson(target.socket, { type: 'invite', payload })
      return
    }

    case 'invite_response': {
      const payload = msg.payload
      if (!payload?.toId) return
      const target = findByClientId(payload.toId)
      if (target) sendJson(target.socket, { type: 'invite_response', payload })
      return
    }

    case 'leave':
      removeClient(state)
      return
  }
}

function attachWebSocket(socket, req) {
  const key = req.headers['sec-websocket-key']
  if (!key) {
    socket.destroy()
    return
  }
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64')
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  )
  socket.setNoDelay(true)

  const remoteIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '') || 'local'
  const state = {
    socket,
    clientId: 'tmp_' + Math.random().toString(36).slice(2),
    ip: remoteIp,
    claimed: false,
    username: '',
    nameKey: '',
    mode: 'lan',
    roomCode: 'AEGIS-LAN',
    lobbyKey: '',
    sessionRoom: '',
    suit: 0,
    joinedAt: 0,
    lastSeen: Date.now()
  }
  clients.set(socket, state)

  let buf = Buffer.alloc(0)
  let fragments = []

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk])
    while (buf.length >= 2) {
      const first = buf[0]
      const second = buf[1]
      const fin = (first & 0x80) !== 0
      const opcode = first & 0x0f
      const masked = (second & 0x80) !== 0
      let len = second & 0x7f
      let offset = 2

      if (len === 126) {
        if (buf.length < 4) return
        len = buf.readUInt16BE(2)
        offset = 4
      } else if (len === 127) {
        if (buf.length < 10) return
        const bigLen = buf.readBigUInt64BE(2)
        if (bigLen > 1024n * 1024n) {
          socket.destroy()
          return
        }
        len = Number(bigLen)
        offset = 10
      }

      const maskLen = masked ? 4 : 0
      if (buf.length < offset + maskLen + len) return
      const mask = masked ? buf.subarray(offset, offset + 4) : null
      const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len))
      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      }
      buf = buf.subarray(offset + maskLen + len)

      if (opcode === 0x8) { // close
        sendRaw(socket, 0x8, Buffer.alloc(0))
        socket.end()
        removeClient(state)
        return
      }
      if (opcode === 0x9) { // ping
        state.lastSeen = Date.now()
        sendRaw(socket, 0xA, payload)
        continue
      }
      if (opcode === 0xA) { // pong
        state.lastSeen = Date.now()
        continue
      }
      if (opcode === 0x1 || opcode === 0x0) {
        fragments.push(payload)
        if (fin) {
          const full = Buffer.concat(fragments).toString('utf8')
          fragments = []
          handleMessage(state, full)
        }
      }
    }
  })

  socket.on('close', () => removeClient(state))
  socket.on('error', () => removeClient(state))
}

const server = createServer(async (req, res) => {
  const path = (req.url || '/').split('?')[0]
  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: true, players: nameToClient.size }))
    return
  }
  const target = path === '/lab' || path === '/Motion%20Lab.html' ? LAB_HTML : DIST_HTML
  if (!['/', '/index.html', '/AEGIS.html', '/lab', '/Motion%20Lab.html'].includes(path)) {
    res.writeHead(404).end('Not found')
    return
  }
  try {
    const data = await readFile(target)
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control': 'no-store'
    })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Önce "npm run build" çalıştırarak oyunu derleyin.')
  }
})

server.on('upgrade', (req, socket) => {
  const path = (req.url || '').split('?')[0]
  if (path === '/ws') attachWebSocket(socket, req)
  else socket.destroy()
})

// Heartbeat / stale ghost player cleanup every 10s
const sweep = setInterval(() => {
  const cutoff = Date.now() - 25000
  for (const state of [...clients.values()]) {
    if (state.lastSeen < cutoff) {
      try { state.socket.destroy() } catch {}
      removeClient(state)
    } else {
      sendRaw(state.socket, 0x9, Buffer.alloc(0))
    }
  }
}, 10000)
sweep.unref?.()

server.listen(PORT, HOST, () => {
  const ips = getLanAddresses()
  console.log('\n=== AEGIS Multiplayer & LAN Sunucusu ===')
  console.log(`Yerel adres : http://127.0.0.1:${PORT}/  (WS: ws://127.0.0.1:${PORT}/ws)`)
  for (const ip of ips) {
    console.log(`Ağ (LAN)    : http://${ip}:${PORT}/  (WS: ws://${ip}:${PORT}/ws)`)
  }
  console.log('Aynı Wi-Fi ağındaki cihazlardan yukarıdaki Ağ (LAN) adresini açın.\n')
})
