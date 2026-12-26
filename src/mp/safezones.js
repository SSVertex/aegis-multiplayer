// Safe Zone definitions & checks.
// Players inside a Safe Zone cannot deal damage to other players or destroy/damage the environment.
// Damage originating outside targeting a point inside a Safe Zone is also blocked.

const STATIC_SAFE_ZONES = [
  { x: 0, z: 324, radius: 48 },     // Launch deck plaza
  { x: 0, z: 0, radius: 44 },       // Central harbor overlook
  { x: -208, z: -987, radius: 54 }  // Northstar pier entrance
]

const CARRIER_DECK_RADIUS = 50

// Shared definitions for the ground rings. The same radii drive the damage
// and shield checks in isPointInSafeZone.
export function getStaticSafeZones() {
  return STATIC_SAFE_ZONES.map(z => ({ ...z }))
}

export function getCarrierDeckRadius() {
  return CARRIER_DECK_RADIUS
}

export function isPointInSafeZone(point, carrierPos = null) {
  if (!point) return false
  const px = point.x ?? point[0]
  const py = point.y ?? point[1] ?? 0
  const pz = point.z ?? point[2]
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return false

  for (const z of STATIC_SAFE_ZONES) {
    const dx = px - z.x
    const dz = pz - z.z
    if (dx * dx + dz * dz <= z.radius * z.radius) return true
  }

  if (carrierPos && Number.isFinite(carrierPos.x) && Number.isFinite(carrierPos.z)) {
    const dx = px - carrierPos.x
    const dz = pz - carrierPos.z
    const dy = Math.abs(py - carrierPos.y)
    if (dx * dx + dz * dz <= CARRIER_DECK_RADIUS * CARRIER_DECK_RADIUS && dy <= 42) {
      return true
    }
  }

  return false
}

export function isActionBlockedBySafeZone(actorPos, targetPos, carrierPos = null) {
  if (actorPos && isPointInSafeZone(actorPos, carrierPos)) return true
  if (targetPos && isPointInSafeZone(targetPos, carrierPos)) return true
  return false
}

export const WORLD_RESET_INTERVAL_SEC = 300

export function formatCountdown(seconds) {
  const s = Math.max(0, Math.ceil(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}
