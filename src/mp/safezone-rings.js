// Ground rings for the Safe Zones.
// The radii come from safezones.js so the visible circle matches the exact
// damage and shield boundary used by isPointInSafeZone.

import * as T from 'three'
import { getStaticSafeZones, getCarrierDeckRadius } from './safezones.js'

const DOWN = new T.Vector3(0, -1, 0)
const GREEN = new T.Color(0x35f08a)

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float edge = smoothstep(0.972, 0.99, d) * (1.0 - smoothstep(0.994, 1.0, d));
    float inner = 0.055 * (1.0 - smoothstep(0.1, 0.97, d));
    float alpha = clamp(edge * 0.82 + inner, 0.0, 1.0) * uOpacity;
    gl_FragColor = vec4(uColor * (0.86 + 0.14 * edge), alpha);
  }
`

export function createSafeZoneRings({ scene, trace, carrier }) {
  const geometry = new T.CircleGeometry(1, 96)
  geometry.rotateX(-Math.PI / 2)
  const material = new T.ShaderMaterial({
    uniforms: {
      uColor: { value: GREEN },
      uOpacity: { value: 0.92 }
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  })

  function addRing(x, y, z, radius) {
    const mesh = new T.Mesh(geometry, material)
    mesh.name = 'Safe Zone ring'
    mesh.position.set(x, y, z)
    mesh.scale.setScalar(radius)
    mesh.renderOrder = 2
    scene.add(mesh)
    return mesh
  }

  const fixed = getStaticSafeZones().map(zone => {
    const probe = trace(new T.Vector3(zone.x, 220, zone.z), DOWN, 220, 0, true, false, true)
    const y = probe?.point?.y ?? 0
    const mesh = addRing(zone.x, y + 0.07, zone.z, zone.radius)
    return { mesh, zone }
  })

  const carrierRing = addRing(0, 0, 0, getCarrierDeckRadius())
  carrierRing.visible = false

  function update() {
    const p = carrier?.root?.position
    const live = !!(p && carrier.root.visible !== false && !carrier.wrecked)
    carrierRing.visible = live
    if (live) carrierRing.position.set(p.x, p.y + 0.07, p.z)
  }

  function dispose() {
    for (const ring of [...fixed.map(f => f.mesh), carrierRing]) scene.remove(ring)
    geometry.dispose()
    material.dispose()
  }

  update()
  return { update, dispose, get rings() { return [...fixed.map(f => f.mesh), carrierRing] } }
}
