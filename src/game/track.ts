import { CHECKPOINTS, LANE_WIDTH, SAMPLE_STEP, TRACK_LENGTH, TRANSITION, ZONES, type Zone, type ZoneId } from '@/game/config'
import { clamp, lerp, mulberry32, smoothstep } from '@/game/rng'

/**
 * The route, built once from a fixed seed. Positions are stored every SAMPLE_STEP metres. The world is x (right),
 * y (up) and z; at heading 0 the car faces -z. A positive curvature turns right. d is the sideways offset from the
 * road centre, positive to the right.
 */
export interface Track {
  length: number
  count: number
  x: Float32Array
  y: Float32Array
  z: Float32Array
  heading: Float32Array
  curvature: Float32Array
}

export interface TrackPoint {
  x: number
  y: number
  z: number
  heading: number
  curvature: number
}

export const zoneAt = (s: number): Zone => ZONES.find((zone) => s < zone.to) ?? ZONES[ZONES.length - 1]
export const zoneIdAt = (s: number): ZoneId => zoneAt(s).id

/** Number of lanes at a distance, with a straight taper between zones (a fraction while it changes). */
export function lanesAt(s: number): number {
  for (let i = 1; i < ZONES.length; i += 1) {
    const edge = ZONES[i].from
    const before = ZONES[i - 1].lanes
    const after = ZONES[i].lanes
    if (s > edge - TRANSITION / 2 && s < edge + TRANSITION / 2) return lerp(before, after, smoothstep(edge - TRANSITION / 2, edge + TRANSITION / 2, s))
  }
  return zoneAt(s).lanes
}

/** Half the road width in metres at a distance. */
export const halfWidthAt = (s: number): number => (lanesAt(s) * LANE_WIDTH) / 2

/** True while the road is changing width. Traffic is never placed here. */
export const inTransition = (s: number): boolean => ZONES.slice(1).some((zone) => Math.abs(s - zone.from) < TRANSITION / 2 + 40)

/** How strongly an environment applies at a distance (0 to 1), fading across the zone edges. */
export function zoneWeight(id: ZoneId, s: number): number {
  const zone = ZONES.find((candidate) => candidate.id === id) as Zone
  const fade = TRANSITION
  return smoothstep(zone.from - fade / 2, zone.from + fade / 2, s) * (1 - smoothstep(zone.to - fade / 2, zone.to + fade / 2, s))
}

const MAX_CURVATURE: Record<ZoneId, number> = { highway: 1 / 650, mountain: 1 / 125, city: 1 / 420 }
const TURN_LENGTH: Record<ZoneId, [number, number]> = { highway: [350, 800], mountain: [140, 320], city: [260, 520] }

/** A curvature profile made of smooth turns, alternating left and right. Straight for the first 260 m. */
function buildCurvature(count: number, rng: () => number): Float32Array {
  const curvature = new Float32Array(count)
  let s = 260
  let sign = rng() < 0.5 ? 1 : -1
  while (s < TRACK_LENGTH - 300) {
    const zone = zoneAt(s)
    const [minLength, maxLength] = TURN_LENGTH[zone.id]
    const length = lerp(minLength, maxLength, rng())
    const peak = MAX_CURVATURE[zone.id] * lerp(0.35, 1, rng()) * sign
    for (let i = Math.floor(s / SAMPLE_STEP); i < Math.min(count, Math.floor((s + length) / SAMPLE_STEP)); i += 1) {
      const t = (i * SAMPLE_STEP - s) / length
      curvature[i] += peak * Math.sin(Math.PI * t) ** 2
    }
    s += length + lerp(40, zone.id === 'mountain' ? 90 : 260, rng())
    sign = rng() < 0.78 ? -sign : sign
  }
  return curvature
}

/** The ground height along the route: a climb into the mountains and back down to the city. */
export function elevationAt(s: number): number {
  const climb = 58 * Math.sin(Math.PI * clamp((s - 1900) / 3500, 0, 1)) ** 2
  const ripples = 2.2 * Math.sin(s / 310) + 3.4 * Math.sin(s / 95) * zoneWeight('mountain', s)
  return climb + ripples * smoothstep(0, 200, s)
}

let cached: Track | undefined

export function buildTrack(): Track {
  if (cached) return cached
  const count = Math.floor(TRACK_LENGTH / SAMPLE_STEP) + 120 // a little road past the finish
  const curvature = buildCurvature(count, mulberry32(20260)) // fixed seed: the same route every time
  const x = new Float32Array(count)
  const y = new Float32Array(count)
  const z = new Float32Array(count)
  const heading = new Float32Array(count)
  let px = 0
  let pz = 0
  let theta = 0
  for (let i = 0; i < count; i += 1) {
    x[i] = px
    z[i] = pz
    y[i] = elevationAt(i * SAMPLE_STEP)
    heading[i] = theta
    // forward = (sin theta, -cos theta); a positive curvature turns right
    px += Math.sin(theta) * SAMPLE_STEP
    pz -= Math.cos(theta) * SAMPLE_STEP
    theta += curvature[i] * SAMPLE_STEP
  }
  cached = { length: TRACK_LENGTH, count, x, y, z, heading, curvature }
  return cached
}

/** The route at any distance, smoothly interpolated between stored points. */
export function sampleTrack(track: Track, s: number, out: TrackPoint = { x: 0, y: 0, z: 0, heading: 0, curvature: 0 }): TrackPoint {
  const f = clamp(s / SAMPLE_STEP, 0, track.count - 1.001)
  const i = Math.floor(f)
  const t = f - i
  out.x = lerp(track.x[i], track.x[i + 1], t)
  out.y = lerp(track.y[i], track.y[i + 1], t)
  out.z = lerp(track.z[i], track.z[i + 1], t)
  out.heading = lerp(track.heading[i], track.heading[i + 1], t)
  out.curvature = lerp(track.curvature[i], track.curvature[i + 1], t)
  return out
}

/** The world position of a point d metres to the right of the centre line at distance s. */
export function worldAt(track: Track, s: number, d: number, out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const p = sampleTrack(track, s, SCRATCH)
  out.x = p.x + Math.cos(p.heading) * d
  out.z = p.z + Math.sin(p.heading) * d
  out.y = p.y
  return out
}
const SCRATCH: TrackPoint = { x: 0, y: 0, z: 0, heading: 0, curvature: 0 }

export const checkpointDistances = (): readonly number[] => CHECKPOINTS
export const laneCenter = (lane: number, lanes: number): number => (lane + 0.5) * LANE_WIDTH - (lanes * LANE_WIDTH) / 2
