import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { AdditiveBlending, BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, Shape, type BufferGeometry, type Material, type Texture } from 'three'
import type { CarDef } from '@/game/config'
import type { TrafficKind } from '@/game/traffic'

/** Cars are built from a few simple shapes, so they stay light enough for phones. */

const WHEEL_Z = 1.4

function extrudeSide(shape: Shape, width: number): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 6 })
  geometry.translate(0, 0, -width / 2)
  geometry.rotateY(Math.PI / 2) // the profile's +x (the nose) now points to -z
  return geometry
}

interface BodyShape {
  body: Shape
  cabin: Shape
  width: number
  cabinWidth: number
  wing: 'duck' | 'tall' | 'wide'
  wheel: number
}

function shapes(style: CarDef['style']): BodyShape {
  const body = new Shape()
  const cabin = new Shape()
  if (style === 'coupe') {
    body.moveTo(-2.2, 0.28).lineTo(-2.25, 0.55).quadraticCurveTo(-2.2, 0.82, -1.7, 0.86).lineTo(-0.9, 0.92).lineTo(0.7, 0.9).quadraticCurveTo(1.8, 0.78, 2.2, 0.52).lineTo(2.25, 0.4).lineTo(2.1, 0.28).closePath()
    cabin.moveTo(-1.3, 0.88).lineTo(-0.75, 1.3).lineTo(0.3, 1.32).lineTo(0.95, 0.9).closePath()
    return { body, cabin, width: 1.84, cabinWidth: 1.5, wing: 'duck', wheel: 0.36 }
  }
  if (style === 'wedge') {
    body.moveTo(-2.25, 0.3).lineTo(-2.3, 0.6).lineTo(-1.5, 0.86).lineTo(0.5, 0.92).lineTo(2.0, 0.62).quadraticCurveTo(2.3, 0.5, 2.3, 0.42).lineTo(2.15, 0.3).closePath()
    cabin.moveTo(-1.1, 0.9).lineTo(-0.5, 1.26).lineTo(0.55, 1.22).lineTo(1.25, 0.92).closePath()
    return { body, cabin, width: 1.9, cabinWidth: 1.55, wing: 'tall', wheel: 0.37 }
  }
  body.moveTo(-2.3, 0.26).lineTo(-2.35, 0.5).quadraticCurveTo(-2.2, 0.78, -1.4, 0.84).lineTo(0.2, 0.86).quadraticCurveTo(1.7, 0.7, 2.3, 0.44).lineTo(2.3, 0.34).lineTo(2.15, 0.26).closePath()
  cabin.moveTo(-1.0, 0.84).lineTo(-0.35, 1.18).lineTo(0.6, 1.16).lineTo(1.3, 0.86).closePath()
  return { body, cabin, width: 1.98, cabinWidth: 1.6, wing: 'wide', wheel: 0.38 }
}

export interface CarLook {
  boosting: boolean
  braking: boolean
  /** -1 to 1. */
  steer: number
  /** Metres per second, used to spin the wheels. */
  speed: number
  night: number
}

export interface PlayerCar {
  group: Group
  setColor: (hex: number) => void
  update: (look: CarLook, dt: number) => void
  dispose: () => void
}

export function buildPlayerCar(def: CarDef, color: number, shadow: Texture, cheap = false): PlayerCar {
  const spec = shapes(def.style)
  const paint = cheap ? new MeshLambertMaterial({ color }) : new MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.28, envMapIntensity: 1.1 })
  const glass = new MeshStandardMaterial({ color: 0x10202e, metalness: 0.9, roughness: 0.08 })
  const dark = new MeshLambertMaterial({ color: 0x15171c })
  const tyre = new MeshLambertMaterial({ color: 0x0c0d10 })
  const rim = new MeshStandardMaterial({ color: 0xcfd6df, metalness: 0.9, roughness: 0.25 })
  const headlight = new MeshBasicMaterial({ color: 0xfff6d8 })
  const tail = new MeshBasicMaterial({ color: 0x8a0f14 })
  const owned: Array<{ dispose: () => void }> = [paint, glass, dark, tyre, rim, headlight, tail]
  const group = new Group()
  const add = (geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh => {
    owned.push(geometry)
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }

  add(extrudeSide(spec.body, spec.width), paint)
  add(extrudeSide(spec.cabin, spec.cabinWidth), glass)
  add(new BoxGeometry(spec.cabinWidth - 0.1, 0.05, 1.05), paint, 0, 1.31, -0.08)
  add(new BoxGeometry(spec.width + 0.04, 0.1, 0.5), dark, 0, 0.3, -2.12) // front splitter
  add(new BoxGeometry(spec.width + 0.04, 0.12, 0.4), dark, 0, 0.3, 2.12) // diffuser

  // Rear wing
  if (spec.wing === 'duck') add(new BoxGeometry(spec.width - 0.2, 0.06, 0.3), paint, 0, 0.98, 1.95)
  else {
    const high = spec.wing === 'tall' ? 1.3 : 1.08
    add(new BoxGeometry(spec.width + 0.1, 0.07, 0.5), paint, 0, high, 2.0)
    add(new BoxGeometry(0.07, high - 0.78, 0.2), dark, -0.5, (high + 0.78) / 2, 1.98)
    add(new BoxGeometry(0.07, high - 0.78, 0.2), dark, 0.5, (high + 0.78) / 2, 1.98)
  }

  // Lights
  add(new BoxGeometry(0.42, 0.1, 0.06), headlight, -0.6, 0.6, -2.27)
  add(new BoxGeometry(0.42, 0.1, 0.06), headlight, 0.6, 0.6, -2.27)
  const tailLight = add(new BoxGeometry(spec.width - 0.3, 0.1, 0.05), tail, 0, 0.7, 2.29)
  void tailLight

  // Wheels
  const wheels: Array<{ spin: Group; steer: Group; front: boolean }> = []
  const wheelGeometry = new CylinderGeometry(spec.wheel, spec.wheel, 0.3, cheap ? 12 : 18)
  wheelGeometry.rotateZ(Math.PI / 2)
  const rimGeometry = new CylinderGeometry(spec.wheel * 0.66, spec.wheel * 0.66, 0.32, cheap ? 8 : 10)
  rimGeometry.rotateZ(Math.PI / 2)
  owned.push(wheelGeometry, rimGeometry)
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const steer = new Group()
    steer.position.set(side * (spec.width / 2 - 0.02), spec.wheel, end * WHEEL_Z)
    const spin = new Group()
    spin.add(new Mesh(wheelGeometry, tyre), new Mesh(rimGeometry, rim))
    steer.add(spin)
    group.add(steer)
    wheels.push({ spin, steer, front: end < 0 })
  }

  // Underglow, flames and a soft shadow on the road
  const glowMaterial = new MeshBasicMaterial({ color: 0x2cf5a6, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false })
  const glowGeometry = new PlaneGeometry(spec.width + 1.2, 5.2)
  glowGeometry.rotateX(-Math.PI / 2)
  owned.push(glowMaterial, glowGeometry)
  add(glowGeometry, glowMaterial, 0, 0.06, 0)
  const shadowMaterial = new MeshBasicMaterial({ map: shadow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false })
  const shadowGeometry = new PlaneGeometry(spec.width + 1.1, 5.4)
  shadowGeometry.rotateX(-Math.PI / 2)
  owned.push(shadowMaterial, shadowGeometry)
  add(shadowGeometry, shadowMaterial, 0, 0.04, 0)

  const flameMaterial = new MeshBasicMaterial({ color: 0x66d4ff, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false })
  const flameGeometry = new ConeGeometry(0.15, 1, 8)
  flameGeometry.rotateX(Math.PI / 2)
  flameGeometry.translate(0, 0, 0.5)
  owned.push(flameMaterial, flameGeometry)
  const flames = [-0.36, 0.36].map((x) => add(flameGeometry, flameMaterial, x, 0.5, 2.3))
  flames.forEach((flame) => (flame.visible = false))

  let flicker = 0
  return {
    group,
    setColor: (hex) => paint.color.setHex(hex),
    update: (look, dt) => {
      flicker += dt * 40
      const roll = (look.speed / 0.36) * dt
      for (const wheel of wheels) {
        wheel.spin.rotation.x -= roll
        if (wheel.front) wheel.steer.rotation.y = -look.steer * 0.42
      }
      tail.color.setHex(look.braking ? 0xff2630 : 0x8a0f14)
      glowMaterial.opacity = 0.18 + look.night * 0.2 + (look.boosting ? 0.2 : 0)
      glowMaterial.color.setHex(look.boosting ? 0x4cc3ff : 0x2cf5a6)
      for (const flame of flames) {
        flame.visible = look.boosting
        if (look.boosting) {
          flame.scale.set(1, 1, 1.6 + Math.sin(flicker) * 0.5 + Math.random() * 0.4)
          flame.scale.x = flame.scale.y = 0.8 + Math.random() * 0.4
        }
      }
    },
    dispose: () => owned.forEach((item) => item.dispose()),
  }
}

/**
 * Cheap traffic cars: a handful of boxes merged into ONE mesh each (colours are baked in), so even a busy road
 * costs only a few dozen draw calls.
 */
const trafficMaterial = new MeshLambertMaterial({ vertexColors: true })
const cache = new Map<string, BufferGeometry>()

function colored(geometry: BufferGeometry, hex: number, x: number, y: number, z: number): BufferGeometry {
  const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  part.translate(x, y, z)
  const color = new Color(hex)
  const count = part.getAttribute('position').count
  const data = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) data.set([color.r, color.g, color.b], i * 3)
  part.setAttribute('color', new BufferAttribute(data, 3))
  part.deleteAttribute('uv')
  return part
}

const wheelShape = new CylinderGeometry(0.38, 0.38, 0.28, 8).rotateZ(Math.PI / 2)

function trafficGeometry(kind: TrafficKind, color: number): BufferGeometry {
  const parts: BufferGeometry[] = []
  const box = (width: number, height: number, depth: number, hex: number, x: number, y: number, z: number) => parts.push(colored(new BoxGeometry(width, height, depth), hex, x, y, z))
  const wheel = (x: number, z: number) => parts.push(colored(wheelShape, 0x0c0d10, x, 0.4, z))
  if (kind === 'truck') {
    box(2.3, 2.9, 6.4, 0xd8dce2, 0, 2.1, 1.1)
    box(2.3, 2.1, 2.2, color, 0, 1.65, -3.4)
    box(2.0, 0.8, 0.1, 0x1b2a3a, 0, 2.3, -4.52)
    box(2.2, 0.15, 0.1, 0xc4161c, 0, 0.8, 4.35)
    for (const z of [-3.2, 2.2, 3.7]) for (const x of [-1.1, 1.1]) wheel(x, z)
  } else {
    const tall = kind === 'van'
    const width = tall ? 2.0 : 1.82
    const length = tall ? 5.1 : kind === 'sport' ? 4.2 : 4.5
    box(width, tall ? 1.7 : 0.62, length, color, 0, tall ? 1.15 : 0.62, 0)
    if (!tall) {
      box(width - 0.3, 0.5, length * 0.5, 0x1b2a3a, 0, 1.18, kind === 'sport' ? 0.2 : 0.1)
      box(width - 0.35, 0.05, length * 0.36, color, 0, 1.45, kind === 'sport' ? 0.2 : 0.1)
    } else box(width - 0.1, 0.55, 0.1, 0x1b2a3a, 0, 1.5, -length / 2 + 0.05)
    box(width - 0.3, 0.12, 0.08, 0xc4161c, 0, 0.75, length / 2 + 0.01)
    for (const z of [-length * 0.3, length * 0.3]) for (const x of [-width / 2, width / 2]) wheel(x, z)
  }
  const merged = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  return merged
}

export function buildTrafficCar(kind: TrafficKind, color: number): Group {
  const key = `${kind}:${color}`
  let geometry = cache.get(key)
  if (!geometry) {
    geometry = trafficGeometry(kind, color)
    cache.set(key, geometry)
  }
  const group = new Group()
  group.add(new Mesh(geometry, trafficMaterial))
  return group
}

export function disposeTrafficCache(): void {
  cache.forEach((geometry) => geometry.dispose())
  cache.clear()
}
