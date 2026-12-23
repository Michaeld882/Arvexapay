import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, Quaternion, Vector3, type Texture } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SAMPLE_STEP, TRACK_LENGTH, type QualityProfile } from '@/game/config'
import { mulberry32 } from '@/game/rng'
import { halfWidthAt, zoneWeight, type Track } from '@/game/track'
import { groundHeight } from '@/game/three/roadMesh'

/** Trees, mountains, buildings and street lights. Everything is placed once and drawn in batches (instancing). */
export interface Scenery {
  group: Group
  /** `night` is 0 (day) to 1 (dark). */
  update: (night: number, tint: Color) => void
  dispose: () => void
}

const BUCKET = 600

interface Placement {
  s: number
  matrix: Matrix4
  color?: Color
}

const up = new Vector3(0, 1, 0)
const quaternion = new Quaternion()
const scaleVector = new Vector3()
const position = new Vector3()

function place(x: number, y: number, z: number, rotation: number, sx: number, sy: number, sz: number): Matrix4 {
  quaternion.setFromAxisAngle(up, rotation)
  return new Matrix4().compose(position.set(x, y, z), quaternion, scaleVector.set(sx, sy, sz))
}

/** Groups placements into one batch per 600 m of road, so batches far from the car are skipped entirely. */
function batches(geometry: BufferGeometry, material: MeshLambertMaterial | MeshBasicMaterial, items: Placement[]): InstancedMesh[] {
  const buckets = new Map<number, Placement[]>()
  for (const item of items) {
    const key = Math.floor(item.s / BUCKET)
    buckets.set(key, [...(buckets.get(key) ?? []), item])
  }
  return [...buckets.values()].map((list) => {
    const mesh = new InstancedMesh(geometry, material, list.length)
    list.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix)
      if (item.color) mesh.setColorAt(i, item.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    return mesh
  })
}

function tint(geometry: BufferGeometry, hex: number): BufferGeometry {
  const color = new Color(hex)
  const count = geometry.getAttribute('position').count
  const data = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) data.set([color.r, color.g, color.b], i * 3)
  geometry.setAttribute('color', new BufferAttribute(data, 3))
  return geometry
}

function pine(): BufferGeometry {
  const trunk = tint(new CylinderGeometry(0.22, 0.3, 1.8, 6).translate(0, 0.9, 0), 0x5a3b22)
  const low = tint(new ConeGeometry(2.1, 3.6, 7).translate(0, 3.4, 0), 0x1f6b3a)
  const high = tint(new ConeGeometry(1.5, 3.2, 7).translate(0, 5.4, 0), 0x2a8247)
  return mergeGeometries([trunk, low, high].map((g) => g.toNonIndexed()))
}

function roundTree(): BufferGeometry {
  const trunk = tint(new CylinderGeometry(0.25, 0.35, 2.2, 6).translate(0, 1.1, 0), 0x6a4a2c)
  const crown = tint(new IcosahedronGeometry(2.2, 0).translate(0, 3.9, 0), 0x4d9c3f)
  return mergeGeometries([trunk, crown].map((g) => g.toNonIndexed()))
}

function mountainShape(): BufferGeometry {
  const body = new ConeGeometry(1, 1, 7, 3).translate(0, 0.5, 0).toNonIndexed()
  const cap = new ConeGeometry(0.34, 0.34, 7, 1).translate(0, 0.83, 0).toNonIndexed()
  const colorize = (geometry: BufferGeometry, low: number, high: number) => {
    const a = new Color(low)
    const b = new Color(high)
    const positions = geometry.getAttribute('position')
    const data = new Float32Array(positions.count * 3)
    for (let i = 0; i < positions.count; i += 1) {
      const c = a.clone().lerp(b, Math.min(1, Math.max(0, positions.getY(i) / 0.9)))
      data.set([c.r, c.g, c.b], i * 3)
    }
    geometry.setAttribute('color', new BufferAttribute(data, 3))
    return geometry
  }
  return mergeGeometries([colorize(body, 0x2c4a45, 0x7d8794), colorize(cap, 0xe8eef5, 0xffffff)])
}

export function buildScenery(track: Track, quality: QualityProfile, windows: Texture): Scenery {
  const rng = mulberry32(4242)
  const group = new Group()
  const disposables: Array<{ dispose: () => void }> = []
  const at = (s: number, side: -1 | 1, outward: number) => {
    const i = Math.min(track.count - 2, Math.floor(s / SAMPLE_STEP))
    const heading = track.heading[i]
    const offset = side * (halfWidthAt(s) + outward)
    return { x: track.x[i] + Math.cos(heading) * offset, z: track.z[i] + Math.sin(heading) * offset, y: track.y[i] + groundHeight(s, side, Math.min(outward, 64)), heading }
  }
  const add = (meshes: InstancedMesh[]) => meshes.forEach((mesh) => group.add(mesh))

  // Trees, along the highway and the mountain road (not in the city centre)
  const leaf = new MeshLambertMaterial({ vertexColors: true })
  const pineGeometry = pine()
  const roundGeometry = roundTree()
  disposables.push(leaf, pineGeometry, roundGeometry)
  const pines: Placement[] = []
  const rounds: Placement[] = []
  for (let s = 30; s < TRACK_LENGTH; s += 15 / quality.density) {
    for (const side of [-1, 1] as const) {
      if (rng() > 0.8) continue
      const city = zoneWeight('city', s)
      if (city > 0.75 && rng() < 0.85) continue
      const outward = 3 + rng() * 32
      const p = at(s + rng() * 10, side, outward)
      const scale = 0.8 + rng() * 0.9
      const mountain = zoneWeight('mountain', s)
      const target = rng() < 0.35 + mountain * 0.45 ? pines : rounds
      target.push({ s, matrix: place(p.x, p.y - 0.1, p.z, rng() * 6.28, scale, scale * (0.9 + rng() * 0.4), scale), color: new Color().setHSL(0.27 + rng() * 0.08, 0.5, 0.6 + rng() * 0.4) })
    }
  }
  add(batches(pineGeometry, leaf, pines))
  add(batches(roundGeometry, leaf, rounds))

  // Mountains in the distance. They ignore fog so the silhouettes stay readable.
  const mountainGeometry = mountainShape()
  const mountainMaterial = new MeshBasicMaterial({ vertexColors: true, fog: false })
  disposables.push(mountainGeometry, mountainMaterial)
  const mountains: Placement[] = []
  for (let s = -200; s < TRACK_LENGTH + 400; s += 170 / Math.max(0.5, quality.density)) {
    const side: -1 | 1 = rng() < 0.5 ? -1 : 1
    const weight = 0.5 + zoneWeight('mountain', s) * 0.9
    const radius = (130 + rng() * 150) * weight
    const height = (170 + rng() * 230) * weight
    const p = at(Math.max(0, s), side, 160 + rng() * 380)
    mountains.push({ s: Math.max(0, s), matrix: place(p.x, p.y - 40, p.z, rng() * 6.28, radius, height, radius) })
  }
  add(batches(mountainGeometry, mountainMaterial, mountains))

  // Buildings: a dense city at the end, a few low ones near the highway
  const heights = [34, 52, 76, 104]
  const windowMaterial = new MeshLambertMaterial({ map: windows, emissive: new Color(0xffe2a0), emissiveMap: windows, emissiveIntensity: 0.1 })
  disposables.push(windowMaterial)
  const city: Placement[][] = heights.map(() => [])
  for (let s = 4800; s < TRACK_LENGTH + 100; s += 48 / quality.density) {
    for (const side of [-1, 1] as const) {
      const weight = zoneWeight('city', s)
      if (rng() > 0.35 + weight * 0.6) continue
      const height = Math.floor(rng() * heights.length)
      const p = at(s + rng() * 14, side, 26 + rng() * 60)
      city[height].push({ s, matrix: place(p.x, p.y - 2, p.z, -p.heading + (rng() - 0.5) * 0.15, 0.9 + rng() * 0.6, 1, 0.9 + rng() * 0.6) })
    }
  }
  heights.forEach((height, index) => {
    const geometry = new BoxGeometry(24, height, 24).translate(0, height / 2, 0)
    const uv = geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * (height / 12))
    disposables.push(geometry)
    add(batches(geometry, windowMaterial, city[index]))
  })

  // Street lights, on both sides of the city and highway
  const poleGeometry = new BoxGeometry(0.22, 9, 0.22).translate(0, 4.5, 0)
  const poleMaterial = new MeshLambertMaterial({ color: 0x4b5058 })
  const lampGeometry = new BoxGeometry(0.9, 0.2, 0.5).translate(0, 9.1, 0)
  const lampMaterial = new MeshBasicMaterial({ color: 0xfff1c8 })
  disposables.push(poleGeometry, poleMaterial, lampGeometry, lampMaterial)
  const poles: Placement[] = []
  for (let s = 100; s < TRACK_LENGTH; s += 64 / Math.max(0.5, quality.density)) {
    if (zoneWeight('mountain', s) > 0.6) continue
    for (const side of [-1, 1] as const) {
      const p = at(s, side, 1.4)
      poles.push({ s, matrix: place(p.x, p.y, p.z, -p.heading, 1, 1, 1) })
    }
  }
  add(batches(poleGeometry, poleMaterial, poles))
  add(batches(lampGeometry, lampMaterial, poles))

  const base = new Color(0xffffff)
  return {
    group,
    update: (night, color) => {
      windowMaterial.emissiveIntensity = 0.08 + night * 1.15
      lampMaterial.color.setHex(0xfff1c8).multiplyScalar(0.55 + night * 0.75)
      mountainMaterial.color.copy(base).lerp(color, 0.55)
    },
    dispose: () => disposables.forEach((item) => item.dispose()),
  }
}

