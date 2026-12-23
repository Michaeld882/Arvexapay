import { CHECKPOINTS, TRACK_LENGTH } from '@/game/config'
import { mulberry32 } from '@/game/rng'
import { inTransition, laneCenter, zoneAt } from '@/game/track'

export type TrafficKind = 'sedan' | 'sport' | 'van' | 'truck'

export interface TrafficCar {
  id: number
  kind: TrafficKind
  color: number
  length: number
  width: number
  /** Distance along the route, in metres. It moves forward every step. */
  s: number
  /** Sideways offset from the road centre. Fixed: traffic never changes lane. */
  d: number
  lane: number
  speed: number
}

export interface Pickup {
  id: number
  s: number
  d: number
  taken: boolean
}

const SIZES: Record<TrafficKind, { length: number; width: number }> = {
  sedan: { length: 4.5, width: 1.85 },
  sport: { length: 4.2, width: 1.85 },
  van: { length: 5.2, width: 2.05 },
  truck: { length: 9, width: 2.5 },
}
const COLORS = [0xd9dee5, 0x2b2f38, 0xa7412f, 0x2f6fb5, 0xe4c13d, 0x5a8f5a, 0x7a5aa6, 0xc9ccd2]

/** Each lane has its own speed, so cars in a lane never catch up with each other. The left lane is the fast one. */
export const laneSpeed = (lane: number, lanes: number): number => 31 - (lane / Math.max(1, lanes - 1)) * 12

/**
 * Every car on the route, placed in rows. Each row leaves at least one lane open, and the open lane moves at most
 * one lane between rows, so there is always a way through.
 */
export function buildTraffic(): TrafficCar[] {
  const rng = mulberry32(7007)
  const cars: TrafficCar[] = []
  let s = 230
  let open = 1
  let id = 0
  while (s < TRACK_LENGTH - 80) {
    if (inTransition(s) || CHECKPOINTS.some((cp) => Math.abs(s - cp) < 45)) {
      s += 30
      continue
    }
    const lanes = zoneAt(s).lanes
    const difficulty = Math.min(1, s / TRACK_LENGTH + 0.25)
    open = Math.min(lanes - 1, Math.max(0, open + (rng() < 0.45 ? (rng() < 0.5 ? -1 : 1) : 0)))
    const blocked = Math.min(lanes - 1, Math.round(lanes * 0.2 + difficulty * 1.4 * rng()))
    const candidates = Array.from({ length: lanes }, (_, lane) => lane).filter((lane) => lane !== open)
    for (let n = 0; n < blocked && candidates.length > 0; n += 1) {
      const lane = candidates.splice(Math.floor(rng() * candidates.length), 1)[0]
      const slow = lane >= lanes - 1
      const kind: TrafficKind = slow && rng() < 0.3 ? 'truck' : rng() < 0.18 ? 'van' : rng() < 0.4 ? 'sport' : 'sedan'
      cars.push({ id: id++, kind, color: COLORS[Math.floor(rng() * COLORS.length)], ...SIZES[kind], s: s + (rng() - 0.5) * 10, d: laneCenter(lane, lanes), lane, speed: laneSpeed(lane, lanes) })
    }
    s += 62 + rng() * 48 - difficulty * 18
  }
  return cars
}

/** Nitro canisters on the road, about one every 250 metres. */
export function buildPickups(): Pickup[] {
  const rng = mulberry32(31337)
  const pickups: Pickup[] = []
  let id = 0
  for (let s = 340; s < TRACK_LENGTH - 150; s += 230 + rng() * 60) {
    if (inTransition(s)) continue
    const lanes = zoneAt(s).lanes
    pickups.push({ id: id++, s, d: laneCenter(Math.floor(rng() * lanes), lanes), taken: false })
  }
  return pickups
}
