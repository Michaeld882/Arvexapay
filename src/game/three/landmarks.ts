import { BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, type Texture } from 'three'
import { CHECKPOINTS, TRACK_LENGTH } from '@/game/config'
import { halfWidthAt, sampleTrack, type Track } from '@/game/track'
import { groundHeight } from '@/game/three/roadMesh'
import { billboardTexture, checkeredTexture, chevronSign, gateTexture, speedSign, type BillboardKind } from '@/game/three/textures'

/** Signs, Arc billboards, overhead gantries and the start, checkpoint and finish gates. */
export interface Landmarks {
  group: Group
  /** Dims the checkpoint gates that have been passed. */
  setPassed: (count: number) => void
  dispose: () => void
}

const BILLBOARDS: ReadonlyArray<{ s: number; side: -1 | 1; kind: BillboardKind }> = [
  { s: 380, side: 1, kind: 'mark' },
  { s: 920, side: -1, kind: 'built' },
  { s: 1560, side: 1, kind: 'title' },
  { s: 2060, side: -1, kind: 'neon' },
  { s: 2900, side: 1, kind: 'mark' },
  { s: 3550, side: -1, kind: 'built' },
  { s: 4350, side: 1, kind: 'title' },
  { s: 5250, side: -1, kind: 'neon' },
  { s: 5900, side: 1, kind: 'mark' },
  { s: 6550, side: -1, kind: 'built' },
]
const GANTRIES = [700, 3300, 5400]
const SPEED_LIMITS = [
  { s: 500, limit: 120 },
  { s: 1900, limit: 100 },
  { s: 2500, limit: 80 },
  { s: 4900, limit: 100 },
  { s: 5600, limit: 120 },
]

export function buildLandmarks(track: Track, density: number): Landmarks {
  const group = new Group()
  const disposables: Array<{ dispose: () => void }> = []
  const own = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }
  const post = own(new CylinderGeometry(0.07, 0.09, 1, 8))
  const steel = own(new MeshLambertMaterial({ color: 0x59606a }))
  const dark = own(new MeshLambertMaterial({ color: 0x20242b }))

  const frame = (s: number) => {
    const point = sampleTrack(track, s)
    return { point, cos: Math.cos(point.heading), sin: Math.sin(point.heading) }
  }
  /** Puts an object beside the road and turns it to face the oncoming car. */
  const beside = (object: Group | Mesh, s: number, side: -1 | 1, outward: number, lift = 0) => {
    const { point, cos, sin } = frame(s)
    const offset = side * (halfWidthAt(s) + outward)
    object.position.set(point.x + cos * offset, point.y + lift + groundHeight(s, side, Math.min(64, outward)), point.z + sin * offset)
    object.rotation.y = -point.heading
    group.add(object)
  }

  const panel = (texture: Texture, width: number, height: number, unlit = true): Mesh => {
    const material = own(unlit ? new MeshBasicMaterial({ map: texture, side: DoubleSide }) : new MeshLambertMaterial({ map: texture, side: DoubleSide }))
    return new Mesh(own(new PlaneGeometry(width, height)), material)
  }

  // Speed limit signs
  for (const { s, limit } of SPEED_LIMITS) {
    const sign = new Group()
    const pole = new Mesh(post, steel)
    pole.scale.y = 2.6
    pole.position.y = 1.3
    const disc = new Mesh(own(new CircleGeometry(0.62, 20)), own(new MeshBasicMaterial({ map: own(speedSign(limit)), side: DoubleSide })))
    disc.position.y = 2.85
    sign.add(pole, disc)
    beside(sign, s, 1, 1.6)
  }

  // Chevron boards on the outside of the sharp mountain bends
  let lastChevron = -100
  for (let s = 2500; s < 5000; s += 10) {
    const { point } = frame(s)
    if (Math.abs(point.curvature) < 1 / 260 || s - lastChevron < 22 / Math.max(0.5, density)) continue
    lastChevron = s
    const outer: -1 | 1 = point.curvature > 0 ? -1 : 1
    const board = panel(chevronSign(), 1.5, 1.5)
    board.scale.x = outer === 1 ? -1 : 1
    const holder = new Group()
    board.position.y = 1.7
    holder.add(board)
    beside(holder, s, outer, 1.2, 0)
  }

  // Arc billboards
  for (const { s, side, kind } of BILLBOARDS) {
    const holder = new Group()
    const texture = own(billboardTexture(kind))
    const board = panel(texture, 13, 4.9)
    board.position.y = 7.4
    holder.add(board)
    for (const x of [-4.8, 4.8]) {
      const leg = new Mesh(post, steel)
      leg.scale.set(2.2, 5, 2.2)
      leg.position.set(x, 2.5, -0.1)
      holder.add(leg)
    }
    holder.rotation.y = side === 1 ? 0.18 : -0.18 // angled a little toward the road
    const wrapper = new Group()
    wrapper.add(holder)
    beside(wrapper, s, side, 9)
  }

  // Overhead gantries across the road
  for (const s of GANTRIES) {
    const holder = new Group()
    const half = halfWidthAt(s) + 1.2
    const beam = new Mesh(own(new BoxGeometry(half * 2 + 1, 0.6, 0.6)), dark)
    beam.position.y = 7.1
    const sign = panel(own(billboardTexture('neon')), 9, 3.3)
    sign.position.set(0, 5.1, 0.35)
    holder.add(beam, sign)
    for (const x of [-half, half]) {
      const leg = new Mesh(own(new BoxGeometry(0.5, 7.4, 0.5)), steel)
      leg.position.set(x, 3.7, 0)
      holder.add(leg)
    }
    beside(holder, s, 1, -halfWidthAt(s) - 0.0) // centred on the road
  }

  // Gates: start, checkpoints and the finish line
  const gates: Array<{ s: number; label: string; tone: string }> = [{ s: 14, label: 'START', tone: '#16a36f' }]
  CHECKPOINTS.forEach((s, index) => gates.push({ s, label: `CHECKPOINT ${index + 1}`, tone: '#1a7fd4' }))
  gates.push({ s: TRACK_LENGTH, label: 'FINISH', tone: '#c92a2a' })
  const checkpointMaterials: MeshBasicMaterial[] = []
  for (const gate of gates) {
    const holder = new Group()
    const half = halfWidthAt(gate.s) + 0.8
    for (const x of [-half, half]) {
      const leg = new Mesh(own(new BoxGeometry(0.8, 8.4, 0.8)), steel)
      leg.position.set(x, 4.2, 0)
      holder.add(leg)
    }
    const material = own(new MeshBasicMaterial({ map: own(gateTexture(gate.label, gate.tone)), side: DoubleSide }))
    if (gate.label.startsWith('CHECKPOINT')) checkpointMaterials.push(material)
    const banner = new Mesh(own(new PlaneGeometry(half * 2 + 0.8, 2.2)), material)
    banner.position.set(0, 8.6, 0)
    holder.add(banner)
    if (gate.label === 'FINISH') {
      const checks = checkeredTexture()
      checks.repeat.set(Math.max(2, Math.round(half)), 1)
      const strip = new Mesh(own(new PlaneGeometry(half * 2, 1.2)), own(new MeshBasicMaterial({ map: own(checks) })))
      strip.rotation.x = -Math.PI / 2
      strip.position.set(0, 0.06, 0)
      holder.add(strip)
    }
    beside(holder, gate.s, 1, -halfWidthAt(gate.s))
  }

  return {
    group,
    setPassed: (count) => checkpointMaterials.forEach((material, index) => material.color.setHex(index < count ? 0x667788 : 0xffffff)),
    dispose: () => disposables.forEach((item) => item.dispose()),
  }
}

