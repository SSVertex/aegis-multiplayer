// Remote player renderer:
// - Spawns a real AEGIS hero rig for each remote player (with safe disposal on leave).
// - Smoothly interpolates position, velocity dead-reckoning (clamped), yaw & pitch.
// - Renders remote weapon effects (palm pulses, beams, shockwaves).
// - Projects floating name tags ONLY for OTHER players — local player's own name
//   is NEVER created or rendered on their own screen.

import * as T from 'three'
import { createHero } from '../hero.js'
import { suits } from '../suits.js'

const MAX_REMOTE_HEROES = 12
const STALE_PLAYER_MS = 12000
const V = T.Vector3

function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + diff * t
}

function disposeObjectTree(root) {
  const sharedTextures = new Set()
  root.traverse(obj => {
    if (obj.geometry && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose()
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const m of mats) {
      if (m && typeof m.dispose === 'function') {
        // Do NOT dispose shared module-level textures (e.g. titan finish grain map).
        for (const k of Object.keys(m)) {
          if (m[k]?.isTexture) sharedTextures.add(m[k])
        }
        m.dispose()
      }
    }
  })
  void sharedTextures
}

export function createRemotePlayersManager({ scene, localClientId, labelLayer, getSettings }) {
  const remotes = new Map() // id -> RemoteState
  const shotFX = [] // temporary pulse/beam/ring visuals
  const tmpPos = new V()
  const tmpProj = new V()
  const tmpDir = new V()

  const boltGeo = new T.CylinderGeometry(0.055, 0.055, 1, 6, 1, true)
  boltGeo.rotateX(Math.PI / 2)
  const ringGeo = new T.RingGeometry(0.75, 1.0, 28)
  ringGeo.rotateX(-Math.PI / 2)

  function makeLabel(username, suitIdx) {
    const el = document.createElement('div')
    el.className = 'mp-nametag'
    el.hidden = true
    const dot = document.createElement('i')
    dot.className = 'mp-nametag-dot'
    const colorHex = '#' + (suits[suitIdx]?.color ?? 0x89e8ff).toString(16).padStart(6, '0')
    dot.style.background = colorHex
    const name = document.createElement('span')
    name.className = 'mp-nametag-name'
    name.textContent = username
    const dist = document.createElement('small')
    dist.className = 'mp-nametag-dist'
    el.append(dot, name, dist)
    labelLayer.appendChild(el)
    return { el, dot, name, dist }
  }

  function ensureRemote(id, username, suit = 0) {
    // Hard rule: never instantiate or label the local player as a remote entity.
    if (!id || id === localClientId) return null
    let r = remotes.get(id)
    if (r) {
      if (username && r.username !== username) {
        r.username = username
        r.label.name.textContent = username
      }
      return r
    }
    const useHero = remotes.size < MAX_REMOTE_HEROES
    const hero = useHero ? createHero(scene) : null
    if (hero) {
      hero.setSuit(suit)
      hero.root.visible = false
    }
    const marker = !hero
      ? new T.Mesh(
          new T.OctahedronGeometry(0.9),
          new T.MeshBasicMaterial({ color: suits[suit]?.color ?? 0x89e8ff })
        )
      : null
    if (marker) {
      marker.visible = false
      scene.add(marker)
    }

    r = {
      id,
      username: username || 'Oyuncu',
      suit,
      hero,
      marker,
      label: makeLabel(username || 'Oyuncu', suit),
      hasState: false,
      lastPacketAt: performance.now(),
      lastRecvClock: Date.now(),
      pos: new V(0, 80, 320),
      targetPos: new V(0, 80, 320),
      vel: new V(),
      yaw: 0,
      targetYaw: 0,
      pitch: 0,
      targetPitch: 0,
      bank: 0,
      flying: true,
      landed: false,
      boost: 0,
      aim: 0,
      fire: 0,
      sprint: 0,
      strafe: 0,
      dive: 0,
      turn: 0,
      hand: 0,
      action: 'idle',
      phase: 0,
      time: 0
    }
    remotes.set(id, r)
    return r
  }

  function applyState(packet) {
    if (!packet?.id || packet.id === localClientId) return
    const r = ensureRemote(packet.id, packet.u || packet.username, packet.suit ?? 0)
    if (!r) return

    const now = performance.now()
    const [x, y, z] = Array.isArray(packet.p) ? packet.p : [0, 80, 320]
    const [vx, vy, vz] = Array.isArray(packet.v) ? packet.v : [0, 0, 0]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return

    if (!r.hasState) {
      r.pos.set(x, y, z)
      r.yaw = Number(packet.y) || 0
      r.pitch = Number(packet.pt) || 0
      r.hasState = true
    }
    r.targetPos.set(x, y, z)
    r.vel.set(Number(vx) || 0, Number(vy) || 0, Number(vz) || 0)
    r.targetYaw = Number(packet.y) || 0
    r.targetPitch = Number(packet.pt) || 0
    r.bank = Number(packet.bk) || 0
    r.flying = !!packet.fl
    r.landed = !!packet.ld
    r.boost = Number(packet.bo) || 0
    r.aim = Number(packet.ai) || 0
    r.fire = Number(packet.fi) || 0
    r.sprint = Number(packet.sp) || 0
    r.strafe = Number(packet.st) || 0
    r.dive = Number(packet.dv) || 0
    r.turn = Number(packet.tn) || 0
    r.hand = Number(packet.hd) || 0
    r.action = typeof packet.ac === 'string' ? packet.ac : 'idle'
    r.phase = Number(packet.ph) || 0

    const nextSuit = Number.isInteger(packet.suit) && suits[packet.suit] ? packet.suit : 0
    if (nextSuit !== r.suit) {
      r.suit = nextSuit
      r.hero?.setSuit(nextSuit)
      const colorHex = '#' + (suits[nextSuit]?.color ?? 0x89e8ff).toString(16).padStart(6, '0')
      r.label.dot.style.background = colorHex
      r.marker?.material?.color?.setHex?.(suits[nextSuit]?.color ?? 0x89e8ff)
    }

    r.lastPacketAt = now
    r.lastRecvClock = Date.now()
    if (r.hero) r.hero.root.visible = true
    if (r.marker) r.marker.visible = true
  }

  function spawnShot(packet) {
    if (!packet?.id || packet.id === localClientId) return
    const kind = packet.kind || 'pulse'
    const color = Number.isInteger(packet.color) ? packet.color : 0x89e8ff
    if (kind === 'shock' || kind === 'slam') {
      const mat = new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        side: T.DoubleSide,
        depthWrite: false
      })
      const mesh = new T.Mesh(ringGeo, mat)
      const [ox, oy, oz] = packet.from || [0, 0, 0]
      mesh.position.set(ox, oy, oz)
      mesh.scale.setScalar(1.2)
      scene.add(mesh)
      shotFX.push({ kind: 'ring', mesh, age: 0, maxAge: 0.55, radius: Number(packet.radius) || 14 })
      return
    }

    if (!Array.isArray(packet.from) || !Array.isArray(packet.to)) return
    const from = new V(...packet.from)
    const to = new V(...packet.to)
    const dist = from.distanceTo(to)
    if (dist < 0.2 || !Number.isFinite(dist)) return
    const len = Math.min(dist, 420)
    const mat = new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: kind === 'beam' ? 0.85 : 0.95,
      blending: T.AdditiveBlending,
      depthWrite: false
    })
    const mesh = new T.Mesh(boltGeo, mat)
    tmpDir.copy(to).sub(from).normalize()
    mesh.position.copy(from).addScaledVector(tmpDir, len * 0.5)
    mesh.lookAt(to)
    const thick = kind === 'beam' ? 1.7 : 1.0
    mesh.scale.set(thick, thick, len)
    scene.add(mesh)
    shotFX.push({ kind: 'beam', mesh, age: 0, maxAge: kind === 'beam' ? 0.14 : 0.18 })
  }

  function remove(id) {
    const r = remotes.get(id)
    if (!r) return
    if (r.hero) {
      scene.remove(r.hero.root)
      disposeObjectTree(r.hero.root)
    }
    if (r.marker) {
      scene.remove(r.marker)
      disposeObjectTree(r.marker)
    }
    r.label.el.remove()
    remotes.delete(id)
  }

  function clear() {
    for (const id of [...remotes.keys()]) remove(id)
    for (const fx of shotFX) {
      scene.remove(fx.mesh)
      fx.mesh.material.dispose()
    }
    shotFX.length = 0
  }

  function pruneMembers(activeMemberIds) {
    if (!activeMemberIds) return
    for (const id of [...remotes.keys()]) {
      if (!activeMemberIds.has(id)) {
        const r = remotes.get(id)
        if (r && Date.now() - r.lastRecvClock > 4000) remove(id)
      }
    }
  }

  function update(dt, camera, gameMode, simTime) {
    const nowPerf = performance.now()
    const nowClock = Date.now()
    const showTags = getSettings().showRemoteNames && gameMode === 'play'
    const smoothPos = 1 - Math.exp(-dt * 14)
    const smoothRot = 1 - Math.exp(-dt * 16)
    const width = window.innerWidth
    const height = window.innerHeight

    for (const [id, r] of [...remotes.entries()]) {
      if (nowClock - r.lastRecvClock > STALE_PLAYER_MS) {
        remove(id)
        continue
      }
      if (!r.hasState) {
        r.label.el.hidden = true
        continue
      }

      // Clamped dead-reckoning to keep fast flight silky smooth between 20Hz packets.
      const lagSec = Math.min(0.18, Math.max(0, (nowPerf - r.lastPacketAt) * 0.001))
      tmpPos.copy(r.targetPos).addScaledVector(r.vel, lagSec)
      const jumpSq = r.pos.distanceToSquared(tmpPos)
      if (jumpSq > 120 * 120) r.pos.copy(tmpPos) // teleport snap
      else r.pos.lerp(tmpPos, smoothPos)

      r.yaw = lerpAngle(r.yaw, r.targetYaw, smoothRot)
      r.pitch = r.pitch + (r.targetPitch - r.pitch) * smoothRot
      r.time = simTime

      if (r.hero) {
        r.hero.root.position.copy(r.pos)
        r.hero.root.rotation.y = r.yaw
        r.hero.root.visible = gameMode !== 'home'
        const horizSpeed = Math.hypot(r.vel.x, r.vel.z)
        const speed = r.vel.length()
        r.hero.update(dt, {
          time: simTime,
          suit: r.suit,
          fly: +r.flying,
          boost: r.boost,
          bank: r.bank,
          aim: r.aim,
          fire: r.fire,
          pitch: r.pitch,
          run: r.landed ? Math.min(1, horizSpeed / 7) : 0,
          speed,
          grounded: r.landed,
          sprint: r.sprint,
          turn: r.turn,
          vy: r.vel.y,
          hand: r.hand,
          strafe: r.strafe,
          dive: r.dive,
          vertical: Math.max(-1, Math.min(1, r.vel.y / 20)),
          action: r.action,
          phase: r.phase
        })
      } else if (r.marker) {
        r.marker.position.copy(r.pos).setY(r.pos.y + 1.1)
        r.marker.visible = gameMode !== 'home'
      }

      // Floating name tag ONLY for remote players (own player is never in this map).
      if (!showTags) {
        r.label.el.hidden = true
        continue
      }
      tmpProj.set(r.pos.x, r.pos.y + 2.38, r.pos.z)
      const distance = camera.position.distanceTo(tmpProj)
      if (distance > 650) {
        r.label.el.hidden = true
        continue
      }
      tmpProj.project(camera)
      if (tmpProj.z < -1 || tmpProj.z > 1) {
        r.label.el.hidden = true
        continue
      }
      const sx = (tmpProj.x * 0.5 + 0.5) * width
      const sy = (-tmpProj.y * 0.5 + 0.5) * height
      if (sx < -80 || sx > width + 80 || sy < -60 || sy > height + 60) {
        r.label.el.hidden = true
        continue
      }
      r.label.el.hidden = false
      r.label.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`
      r.label.el.style.opacity = distance > 350 ? String(Math.max(0.28, 1 - (distance - 350) / 300)) : '1'
      r.label.dist.textContent = distance > 32 ? `${Math.round(distance)} m` : ''
    }

    // Update remote weapon visuals
    for (let i = shotFX.length - 1; i >= 0; i--) {
      const fx = shotFX[i]
      fx.age += dt
      const t = fx.age / fx.maxAge
      if (t >= 1) {
        scene.remove(fx.mesh)
        fx.mesh.material.dispose()
        shotFX.splice(i, 1)
        continue
      }
      if (fx.kind === 'ring') {
        fx.mesh.scale.setScalar(1 + fx.radius * t)
        fx.mesh.material.opacity = (1 - t) * 0.7
      } else {
        fx.mesh.material.opacity = (1 - t) * 0.9
      }
    }
  }

  return {
    applyState,
    spawnShot,
    remove,
    clear,
    pruneMembers,
    update,
    get count() { return remotes.size }
  }
}
