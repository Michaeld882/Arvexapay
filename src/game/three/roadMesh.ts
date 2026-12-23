import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshLambertMaterial, SRGBColorSpace, type Texture } from 'three'
import { SAMPLE_STEP, ZONES } from '@/game/config'
import { clamp, lerp } from '@/game/rng'
import { halfWidthAt, inTransition, zoneWeight, type Track } from '@/game/track'

/**
 * The road and the ground beside it, built once as short pieces (80 m each) so the phone only draws what is near.
 * Rows run across the road every few metres; each row is a list of (sideways offset, height, colour) points.
 */
export const CHUNK_SAMPLES = 40

type Side = -1 | 1
/** Distance outward from the road edge (m). */
const OUTWARD = [0, 0.6, 3.4, 9, 20, 36, 64]
const FLAT = [0, 0, -0.1, -0.35, -0.1, 0.8, 2.6]
const CLIFF = [0, 0, 0.8, 8, 24, 46, 70]
const DROP = [0, 0, -0.7, -10, -28, -46, -62]

/** How high the ground is at an outward distance from the road edge, for one side of the road. */
export function groundHeight(s: number, side: Side, outward: number): number {
  const mountain = zoneWeight('mountain', s)
  const target = side === -1 ? CLIFF : DROP
  for (let i = 1; i < OUTWARD.length; i += 1) {
    if (outward <= OUTWARD[i]) {
      const t = (outward - OUTWARD[i - 1]) / (OUTWARD[i] - OUTWARD[i - 1])
      return lerp(lerp(FLAT[i - 1], FLAT[i], t), lerp(target[i - 1], target[i], t), mountain)
    }
  }
  return lerp(FLAT[FLAT.length - 1], target[target.length - 1], mountain)
}

/** Colours are written the way they look on screen (sRGB) and converted for the renderer. */
const linear = (r: number, g: number, b: number): [number, number, number] => {
  const color = new Color().setRGB(r, g, b, SRGBColorSpace)
  return [color.r, color.g, color.b]
}
const GRASS = linear(0.3, 0.62, 0.28)
const DRY = linear(0.58, 0.62, 0.36)
const ROCK = linear(0.5, 0.47, 0.44)
const KERB = linear(0.66, 0.66, 0.68)
const CITY = linear(0.38, 0.41, 0.42)
const LIGHT = linear(0.8, 0.82, 0.84)
const TOP = linear(0.97, 0.97, 0.97)
const LOW = linear(0.52, 0.54, 0.57)
const POST = linear(0.32, 0.34, 0.38)
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

function groundColor(s: number, index: number, shade: number): [number, number, number] {
  if (index <= 1) return mix(KERB, KERB, 0)
  const mountain = zoneWeight('mountain', s)
  const city = zoneWeight('city', s)
  const base = mix(GRASS, DRY, 0.35 + 0.3 * Math.sin(s / 300))
  const rocky = mix(base, ROCK, clamp(mountain * (0.25 + index * 0.13), 0, 1))
  const urban = mix(rocky, CITY, city * (index < 4 ? 0.9 : 0.55))
  return [urban[0] * shade, urban[1] * shade, urban[2] * shade]
}

interface Row {
  x: number
  y: number
  z: number
  cos: number
  sin: number
  s: number
}

function row(track: Track, i: number): Row {
  const heading = track.heading[i]
  return { x: track.x[i], y: track.y[i], z: track.z[i], cos: Math.cos(heading), sin: Math.sin(heading), s: i * SAMPLE_STEP }
}

/** Builds a strip from rows of points. `point(row, k)` gives [offset, height, r, g, b, u] for the k-th point of each row. */
function strip(track: Track, i0: number, i1: number, columns: number, point: (r: Row, k: number) => [number, number, number, number, number, number]): BufferGeometry {
  const rows = i1 - i0 + 1
  const position = new Float32Array(rows * columns * 3)
  const color = new Float32Array(rows * columns * 3)
  const uv = new Float32Array(rows * columns * 2)
  const index: number[] = []
  for (let r = 0; r < rows; r += 1) {
    const base = row(track, i0 + r)
    for (let k = 0; k < columns; k += 1) {
      const [offset, height, red, green, blue, u] = point(base, k)
      const v = (r * columns + k) * 3
      position[v] = base.x + base.cos * offset
      position[v + 1] = base.y + height
      position[v + 2] = base.z + base.sin * offset
      color[v] = red
      color[v + 1] = green
      color[v + 2] = blue
      uv[(r * columns + k) * 2] = u
      uv[(r * columns + k) * 2 + 1] = base.s / 24
      if (r < rows - 1 && k < columns - 1) {
        const a = r * columns + k
        const b = a + 1
        const c = a + columns
        index.push(a, b, c, b, c + 1, c)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('color', new BufferAttribute(color, 3))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

/** A thin vertical wall along one edge of the road with a post every few metres. */
function barrier(track: Track, i0: number, i1: number, side: Side): BufferGeometry {
  const rows = i1 - i0 + 1
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const push = (x: number, y: number, z: number, c: [number, number, number]) => {
    positions.push(x, y, z)
    colors.push(...c)
    return positions.length / 3 - 1
  }
  let previous: [number, number, number] | undefined
  for (let r = 0; r < rows; r += 1) {
    const a = row(track, i0 + r)
    const offset = side * (halfWidthAt(a.s) + 0.4)
    const x = a.x + a.cos * offset
    const z = a.z + a.sin * offset
    const light = LIGHT
    const top = TOP
    const low = LOW
    const v0 = push(x, a.y + 0.05, z, low)
    const v1 = push(x, a.y + 0.55, z, light)
    const v2 = push(x, a.y + 0.95, z, top)
    if (previous) {
      const [p0, p1, p2] = previous
      indices.push(p0, p1, v0, v0, p1, v1, p1, p2, v1, v1, p2, v2)
    }
    previous = [v0, v1, v2]
    // posts every 4 m
    if ((i0 + r) % 2 === 0) {
      const wx = a.cos * 0.07
      const wz = a.sin * 0.07
      const base = push(x - wx, a.y, z - wz, POST)
      push(x + wx, a.y, z + wz, POST)
      push(x - wx, a.y + 1.05, z - wz, POST)
      push(x + wx, a.y + 1.05, z + wz, POST)
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

export interface RoadTextures {
  lanes4: Texture
  lanes3: Texture
  plain: Texture
}

export function buildRoad(track: Track, textures: RoadTextures): { group: Group; dispose: () => void } {
  const group = new Group()
  const geometries: BufferGeometry[] = []
  const asphalt = (map: Texture) => new MeshLambertMaterial({ map })
  const road4 = asphalt(textures.lanes4)
  const road3 = asphalt(textures.lanes3)
  const roadPlain = asphalt(textures.plain)
  const ground = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const rails = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const last = track.count - 1
  for (let i0 = 0; i0 < last; i0 += CHUNK_SAMPLES) {
    const i1 = Math.min(last, i0 + CHUNK_SAMPLES)
    const mid = ((i0 + i1) / 2) * SAMPLE_STEP
    const zone = ZONES.find((z) => mid < z.to) ?? ZONES[ZONES.length - 1]
    const material = inTransition(mid) ? roadPlain : zone.lanes === 3 ? road3 : road4
    const road = strip(track, i0, i1, 2, (r, k) => [(k === 0 ? -1 : 1) * halfWidthAt(r.s), 0.03, 1, 1, 1, k])
    geometries.push(road)
    group.add(new Mesh(road, material))
    for (const side of [-1, 1] as const) {
      const verge = strip(track, i0, i1, OUTWARD.length, (r, k) => {
        // Shade in bands so the grass has some texture without any image.
        const shade = 0.92 + 0.08 * Math.sin(r.s / 17 + k * 1.7)
        const [red, green, blue] = groundColor(r.s, k, shade)
        return [side * (halfWidthAt(r.s) + OUTWARD[k]), groundHeight(r.s, side, OUTWARD[k]), red, green, blue, 0]
      })
      geometries.push(verge)
      group.add(new Mesh(verge, ground))
      const wall = barrier(track, i0, i1, side)
      geometries.push(wall)
      group.add(new Mesh(wall, rails))
    }
  }
  return {
    group,
    dispose: () => {
      geometries.forEach((geometry) => geometry.dispose())
      ;[road4, road3, roadPlain, ground, rails].forEach((material) => material.dispose())
    },
  }
}
