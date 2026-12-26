// Remote player renderer:
// - Spawns a real AEGIS hero rig for each remote player with safe disposal on leave.
// - Smoothly interpolates position, velocity dead-reckoning (clamped), yaw & pitch.
// - Syncs both suit index and cosmetic armor skin palette (no stat changes).
// - Projects floating name tags ONLY for OTHER players (local player never labeled).

import * as T from 'three'
import { createHero } from '../hero.js'
import { suits } from '../suits.js'
import { applySkinToHero, getSkinById } from './skins.js'

const MAX_REMOTE_HEROES = 12
const STALE_PLAYER_MS = 12000
const V = T.Vector3

function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + diff * t
}

function disposeObjectTree(root) {
  root.traverse(obj => {
    if (obj.geometry && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose()
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const m of mats) {
      if (m && typeof m.dispose === 'function') m.dispose()
    }
  })
}

export function createRemotePlayersManager({ scene, localClientId, labelLayer, getSettings }) {
  const remotes = new Map()
  const shotFX = []
  const tmpPos = new V()
  const tmpProj = new V()
  const tmpDir = new V()
  const tmpCenter = new V()
  const tmpOff = new V()
  const REMOTE_SPHERES = [[1.58, 0.34], [1.08, 0.42], [0.52, 0.34]]

  const boltGeo = new T.CylinderGeometry(0.055, 0.055, 1, 6, 1, true)
  boltGeo.rotateX(Math.PI / 2)
  const ringGeo = new T.RingGeometry(0.75, 1.0, 28)
  ringGeo.rotateX(-Math.PI / 2)

  function dotColorFor(suitIdx, skinId) {
    const skin = getSkinById(skinId)
    if (skin.palette) return skin.swatch
    return '#' + (suits[suitIdx]?.color ?? 0x89e8ff).toString(16).padStart(6, '0')
  }

  function paintPvp(r) {
    const on = r.pvp !== false
    r.label.pvp.className = 'mp-nametag-pvp ' + (on ? 'on' : 'off')
    r.label.pvpText.textContent = on ? 'PVP ON' : 'PVP OFF'
  }

  function makeLabel(username, suitIdx, skinId, pvp = true) {
    const el = document.createElement('div')
    el.className = 'mp-nametag'
    el.hidden = true
    const pvpBadge = document.createElement('span')
    pvpBadge.className = 'mp-nametag-pvp'
    const pvpDot = document.createElement('i')
    pvpDot.className = 'mp-pvp-dot'
    const pvpText = document.createElement('span')
    pvpText.className = 'mp-pvp-text'
    pvpBadge.append(pvpDot, pvpText)
    const dot = document.createElement('i')
    dot.className = 'mp-nametag-dot'
    dot.style.background = dotColorFor(suitIdx, skinId)
    const name = document.createElement('span')
    name.className = 'mp-nametag-name'
    name.textContent = username
    const dist = document.createElement('small')
    dist.className = 'mp-nametag-dist'
    el.append(pvpBadge, dot, name, dist)
    labelLayer.appendChild(el)
    return { el, dot, name, dist, pvp: pvpBadge, pvpText }
  }

  function ensureRemote(id, username, suit = 0, skin = 'default', pvp = true) {
    if (!id || id === localClientId) return null
    let r = remotes.get(id)
    if (r) {
      if (username && r.username !== username) {
        r.username = username
        r.label.name.textContent = username
      }
      if (pvp !== r.pvp) {
        r.pvp = pvp
        paintPvp(r)
      }
      return r
    }
    const useHero = remotes.size < MAX_REMOTE_HEROES
    const hero = useHero ? createHero(scene) : null
    if (hero) {
      hero.setSuit(suit)
      applySkinToHero(hero, skin, suit)
      hero.root.visible = false
    }
    const marker = !hero
      ? new T.Mesh(
          new T.OctahedronGeometry(0.9),
          new T.MeshBasicMaterial({ color: dotColorFor(suit, skin) })
        )
      : null
    if (marker) {
      marker.visible = false
      scene.add(marker)
    }

    r = {
      id,
      username: username || 'Pilot',
      suit,
      skin,
      hero,
      marker,
      label: makeLabel(username || 'Pilot', suit, skin, pvp),
      pvp: pvp !== false,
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
      hp: 100,
      eliminated: false
    }
    paintPvp(r)
    remotes.set(id, r)
    return r
  }

  function applyState(packet) {
    if (!packet?.id || packet.id === localClientId) return
    const nextSuit = Number.isInteger(packet.suit) && suits[packet.suit] ? packet.suit : 0
    const nextSkin = typeof packet.sk === 'string' ? packet.sk : 'default'
    const nextPvp = packet.pvp === undefined ? true : !!packet.pvp
    const r = ensureRemote(packet.id, packet.u || packet.username, nextSuit, nextSkin, nextPvp)
    if (!r) return
    if (r.pvp !== nextPvp) {
      r.pvp = nextPvp
      paintPvp(r)
    }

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
    const hp = Number(packet.hp)
    if (Number.isFinite(hp)) {
      r.hp = Math.max(0, Math.min(100, hp))
      if (r.hp > 0) r.eliminated = false
    }

    let styleChanged = false
    if (nextSuit !== r.suit) {
      r.suit = nextSuit
      r.hero?.setSuit(nextSuit)
      styleChanged = true
    }
    if (nextSkin !== r.skin) {
      r.skin = nextSkin
      styleChanged = true
    }
    if (styleChanged) {
      applySkinToHero(r.hero, r.skin, r.suit)
      const colorCss = dotColorFor(r.suit, r.skin)
      r.label.dot.style.background = colorCss
      r.marker?.material?.color?.set?.(colorCss)
    }

    r.lastPacketAt = now
    r.lastRecvClock = Date.now()
    const alive = !r.eliminated && r.hp > 0
    if (r.hero) r.hero.root.visible = alive
    if (r.marker) r.marker.visible = alive
    if (!alive) r.label.el.hidden = true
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
      shotFX.push({ kind: 'ring', mesh, age: 0, maxAge: 0.52, radius: Number(packet.radius) || 10 })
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
    const thick = kind === 'beam' ? 1.5 : 0.95
    mesh.scale.set(thick, thick, len)
    scene.add(mesh)
    shotFX.push({ kind: 'beam', mesh, age: 0, maxAge: kind === 'beam' ? 0.14 : 0.18 })
  }

  function spawnAbility(packet) {
    if (!packet || packet.id === localClientId) return
    const color = Number.isInteger(packet.color) ? packet.color : 0x89e8ff
    if (!Array.isArray(packet.from)) return
    if (packet.kind === 'arc' && Array.isArray(packet.to)) {
      spawnShot({ id: packet.id, kind: 'beam', from: packet.from, to: packet.to, color })
    }
    const from = new V(packet.from[0], packet.from[1], packet.from[2])
    if (!Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(from.z)) return
    const radius = Number(packet.radius) ||
      (packet.kind === 'shield' ? 4.5 : packet.kind === 'dash' || packet.kind === 'overdrive' ? 3.2 : 8)
    const rings = packet.kind === 'nova' || packet.kind === 'emp' ? 2 : 1
    for (let i = 0; i < rings; i++) {
      const mat = new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.78 - i * 0.22,
        side: T.DoubleSide,
        depthWrite: false,
        blending: T.AdditiveBlending
      })
      const mesh = new T.Mesh(ringGeo, mat)
      mesh.position.copy(from)
      mesh.scale.setScalar(0.6 + i * 0.35)
      scene.add(mesh)
      shotFX.push({ kind: 'ring', mesh, age: -i * 0.07, maxAge: 0.58 + i * 0.08, radius: radius * (1 - i * 0.18) })
    }
  }

  function applyRoster(list) {
    if (!Array.isArray(list)) return
    for (const p of list) {
      if (!p?.id || p.id === localClientId) continue
      const r = remotes.get(p.id)
      if (!r) continue
      const next = p.pvp !== false && p.pvp !== 0
      if (next !== r.pvp) {
        r.pvp = next
        paintPvp(r)
      }
    }
  }

  function markEliminated(id) {
    const r = remotes.get(id)
    if (!r) return
    r.hp = 0
    r.eliminated = true
    if (r.hero) r.hero.root.visible = false
    if (r.marker) r.marker.visible = false
    r.label.el.hidden = true
  }

  function ray(origin, dir, maxDistance, r = 0) {
    if (!origin || !dir) return null
    const d = tmpDir.copy(dir).normalize()
    let hit = null
    for (const [id, rp] of remotes.entries()) {
      if (!rp.hasState || rp.eliminated || rp.hp <= 0 || rp.pvp === false) continue
      for (const [h, rad] of REMOTE_SPHERES) {
        tmpCenter.copy(rp.pos)
        tmpCenter.y += h
        tmpOff.copy(tmpCenter).sub(origin)
        const along = tmpOff.dot(d)
        if (along < 0) continue
        const radius = rad + r
        const disc = along * along - tmpOff.lengthSq() + radius * radius
        if (disc < 0) continue
        const distance = Math.max(0, along - Math.sqrt(disc))
        if (distance > maxDistance) continue
        const point = origin.clone().addScaledVector(d, distance)
        const normal = point.clone().sub(tmpCenter)
        if (normal.lengthSq() < 0.0001) normal.copy(d).negate()
        else normal.normalize()
        maxDistance = distance
        hit = { distance, point, normal, player: true, targetId: id }
      }
    }
    return hit
  }

  function target(origin, dir, len, cone = 0.52) {
    if (!origin || !dir) return null
    const d = tmpDir.copy(dir).normalize()
    let best = null
    let score = -Infinity
    for (const rp of remotes.values()) {
      if (!rp.hasState || rp.eliminated || rp.hp <= 0 || rp.pvp === false) continue
      tmpCenter.copy(rp.pos)
      tmpCenter.y += 1.08
      tmpOff.copy(tmpCenter).sub(origin)
      const dist = tmpOff.length()
      if (dist > len || dist < 0.01) continue
      const dot = tmpOff.multiplyScalar(1 / dist).dot(d)
      if (dot < cone) continue
      const s = dot * 0.7 + 0.3 * (1 - dist / len)
      if (s <= score) continue
      score = s
      best = tmpCenter.clone()
    }
    return best
  }

  function splash(center, radius) {
    const hits = []
    if (!center || !(radius > 0)) return hits
    for (const [id, rp] of remotes.entries()) {
      if (!rp.hasState || rp.eliminated || rp.hp <= 0 || rp.pvp === false) continue
      tmpCenter.copy(rp.pos)
      tmpCenter.y += 1.08
      if (tmpCenter.distanceTo(center) <= radius + 0.72) {
        hits.push({ id, point: tmpCenter.clone() })
      }
    }
    return hits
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
      if (r.eliminated || r.hp <= 0) {
        if (r.hero) r.hero.root.visible = false
        if (r.marker) r.marker.visible = false
        r.label.el.hidden = true
        continue
      }

      const lagSec = Math.min(0.18, Math.max(0, (nowPerf - r.lastPacketAt) * 0.001))
      tmpPos.copy(r.targetPos).addScaledVector(r.vel, lagSec)
      if (r.pos.distanceToSquared(tmpPos) > 120 * 120) r.pos.copy(tmpPos)
      else r.pos.lerp(tmpPos, smoothPos)

      r.yaw = lerpAngle(r.yaw, r.targetYaw, smoothRot)
      r.pitch = r.pitch + (r.targetPitch - r.pitch) * smoothRot

      if (r.hero) {
        r.hero.root.position.copy(r.pos)
        r.hero.root.rotation.y = r.yaw
        r.hero.root.visible = gameMode !== 'home'
        const horizSpeed = Math.hypot(r.vel.x, r.vel.z)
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
          speed: r.vel.length(),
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
    applyRoster,
    spawnShot,
    remove,
    clear,
    pruneMembers,
    update,
    markEliminated,
    spawnAbility,
    ray,
    target,
    splash,
    get count() { return remotes.size }
  }
}
