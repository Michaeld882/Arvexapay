import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, LineBasicMaterial, LineSegments, NormalBlending, Points, ShaderMaterial, type Blending, type Camera, type Texture } from 'three'

/** Particles (smoke, sparks, flames) and the streaks that appear at high speed. */

const VERTEX = `
attribute float size;
attribute float alpha;
attribute vec3 tint;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vAlpha = alpha;
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * (260.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}`
const FRAGMENT = `
uniform sampler2D map;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vTint, t.a * vAlpha);
}`

interface Particle {
  life: number
  max: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  size: number
  grow: number
  color: Color
}

export class ParticleSystem {
  readonly points: Points
  private readonly particles: Particle[]
  private readonly geometry = new BufferGeometry()
  private readonly material: ShaderMaterial
  private cursor = 0
  private readonly position: Float32Array
  private readonly size: Float32Array
  private readonly alpha: Float32Array
  private readonly tint: Float32Array

  constructor(count: number, texture: Texture, blending: Blending, private readonly gravity: number) {
    this.particles = Array.from({ length: count }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 0, color: new Color() }))
    this.position = new Float32Array(count * 3)
    this.size = new Float32Array(count)
    this.alpha = new Float32Array(count)
    this.tint = new Float32Array(count * 3)
    this.geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(35048))
    this.geometry.setAttribute('size', new BufferAttribute(this.size, 1).setUsage(35048))
    this.geometry.setAttribute('alpha', new BufferAttribute(this.alpha, 1).setUsage(35048))
    this.geometry.setAttribute('tint', new BufferAttribute(this.tint, 3).setUsage(35048))
    this.material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { map: { value: texture } }, transparent: true, depthWrite: false, blending })
    this.points = new Points(this.geometry, this.material)
    this.points.frustumCulled = false
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, color: number): void {
    const p = this.particles[this.cursor]
    this.cursor = (this.cursor + 1) % this.particles.length
    Object.assign(p, { life, max: life, x, y, z, vx, vy, vz, size, grow })
    p.color.setHex(color)
  }

  update(dt: number): void {
    this.particles.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt
        p.vy -= this.gravity * dt
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.z += p.vz * dt
        p.size += p.grow * dt
      }
      const live = p.life > 0
      this.position.set([p.x, p.y, p.z], i * 3)
      this.size[i] = live ? p.size : 0
      this.alpha[i] = live ? Math.min(1, (p.life / p.max) * 1.6) : 0
      this.tint.set([p.color.r, p.color.g, p.color.b], i * 3)
    })
    for (const name of ['position', 'size', 'alpha', 'tint']) this.geometry.getAttribute(name).needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

/** Streaks that rush past the camera. They fade in with speed and turn blue during nitro. */
export class SpeedLines {
  readonly lines: LineSegments
  private readonly geometry = new BufferGeometry()
  private readonly material = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false })
  private readonly seeds: Float32Array
  private readonly positions: Float32Array
  private time = 0

  constructor(private readonly count: number) {
    this.seeds = new Float32Array(count * 3)
    this.positions = new Float32Array(count * 6)
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2
      const radius = 2.2 + Math.random() * 5
      this.seeds.set([Math.cos(angle) * radius, Math.sin(angle) * radius * 0.65, Math.random()], i * 3)
    }
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3))
    this.lines = new LineSegments(this.geometry, this.material)
    this.lines.frustumCulled = false
  }

  attach(camera: Camera): void {
    camera.add(this.lines)
  }

  /** `amount` is 0 to 1. Lines live in camera space, so they always point down the view. */
  update(dt: number, amount: number, nitro: boolean): void {
    this.time += dt * (2.2 + amount * 3)
    this.material.opacity = amount * 0.55
    this.material.color.setHex(nitro ? 0x7fd8ff : 0xffffff)
    this.lines.visible = amount > 0.02
    if (!this.lines.visible) return
    const length = 1.5 + amount * 7
    for (let i = 0; i < this.count; i += 1) {
      const depth = (((this.seeds[i * 3 + 2] + this.time) % 1) * 38) + 2
      const x = this.seeds[i * 3]
      const y = this.seeds[i * 3 + 1]
      this.positions.set([x, y, -depth, x, y, -depth - length], i * 6)
    }
    this.geometry.getAttribute('position').needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

export class Effects {
  readonly group = new Group()
  readonly smoke: ParticleSystem
  readonly fire: ParticleSystem
  readonly lines: SpeedLines

  constructor(particles: number, texture: Texture) {
    this.smoke = new ParticleSystem(particles, texture, NormalBlending, -0.4)
    this.fire = new ParticleSystem(Math.ceil(particles * 0.7), texture, AdditiveBlending, 9)
    this.lines = new SpeedLines(40)
    this.group.add(this.smoke.points, this.fire.points)
  }

  dispose(): void {
    this.smoke.dispose()
    this.fire.dispose()
    this.lines.dispose()
  }
}
