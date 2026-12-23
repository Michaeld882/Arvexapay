import { BackSide, BufferAttribute, Color, DirectionalLight, Fog, HemisphereLight, Mesh, MeshBasicMaterial, SphereGeometry, type Scene } from 'three'
import { lerp } from '@/game/rng'

/** The sky, fog and light colours through the race: day on the highway, golden on the mountain, dusk in the city. */
interface Look {
  top: number
  horizon: number
  sun: number
  sunPower: number
  ground: number
  night: number
}
const KEYS: ReadonlyArray<[number, Look]> = [
  [0, { top: 0x2f86e0, horizon: 0xcfe9ff, sun: 0xfff3d6, sunPower: 2.3, ground: 0x6f8f5a, night: 0 }],
  [0.35, { top: 0x4a86d4, horizon: 0xffe2b0, sun: 0xffd9a0, sunPower: 2.1, ground: 0x7a7550, night: 0.05 }],
  [0.65, { top: 0x39478f, horizon: 0xff9d6b, sun: 0xff9a5c, sunPower: 1.5, ground: 0x6a5a58, night: 0.35 }],
  [1, { top: 0x0f1636, horizon: 0x5a3f7a, sun: 0x9aa8ff, sunPower: 0.8, ground: 0x2c3150, night: 0.85 }],
]

const a = new Color()
const b = new Color()

function blend(progress: number): { top: Color; horizon: Color; sun: Color; ground: Color; sunPower: number; night: number } {
  let i = 0
  while (i < KEYS.length - 2 && progress > KEYS[i + 1][0]) i += 1
  const [p0, k0] = KEYS[i]
  const [p1, k1] = KEYS[i + 1]
  const t = Math.min(1, Math.max(0, (progress - p0) / (p1 - p0)))
  const mix = (x: number, y: number) => new Color(a.setHex(x).lerp(b.setHex(y), t))
  return { top: mix(k0.top, k1.top), horizon: mix(k0.horizon, k1.horizon), sun: mix(k0.sun, k1.sun), ground: mix(k0.ground, k1.ground), sunPower: lerp(k0.sunPower, k1.sunPower, t), night: lerp(k0.night, k1.night, t) }
}

export class Sky {
  readonly dome: Mesh
  readonly hemi = new HemisphereLight(0xffffff, 0x556644, 1.2)
  readonly sun = new DirectionalLight(0xffffff, 2)
  readonly fog: Fog
  private readonly colors: Float32Array
  private readonly geometry = new SphereGeometry(1, 16, 10)
  readonly horizon = new Color()
  night = 0

  constructor(scene: Scene, drawDistance: number) {
    this.colors = new Float32Array(this.geometry.getAttribute('position').count * 3)
    this.geometry.setAttribute('color', new BufferAttribute(this.colors, 3))
    this.dome = new Mesh(this.geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }))
    this.dome.scale.setScalar(1500)
    this.dome.renderOrder = -10
    this.fog = new Fog(0xcfe9ff, drawDistance * 0.35, drawDistance)
    this.sun.position.set(-0.5, 0.8, 0.4).multiplyScalar(100)
    scene.add(this.dome, this.hemi, this.sun)
    scene.fog = this.fog
    this.apply(0)
  }

  /** `progress` runs from 0 at the start to 1 at the finish. */
  apply(progress: number): void {
    const look = blend(progress)
    this.night = look.night
    this.horizon.copy(look.horizon)
    this.fog.color.copy(look.horizon)
    const position = this.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i += 1) {
      const height = Math.max(0, position.getY(i))
      const color = look.horizon.clone().lerp(look.top, Math.pow(height, 0.7))
      this.colors.set([color.r, color.g, color.b], i * 3)
    }
    this.geometry.getAttribute('color').needsUpdate = true
    this.hemi.color.copy(look.top).lerp(look.horizon, 0.6)
    this.hemi.groundColor.copy(look.ground)
    this.hemi.intensity = lerp(1.25, 0.55, look.night)
    this.sun.color.copy(look.sun)
    this.sun.intensity = look.sunPower
  }

  dispose(): void {
    this.geometry.dispose()
    ;(this.dome.material as MeshBasicMaterial).dispose()
  }
}
