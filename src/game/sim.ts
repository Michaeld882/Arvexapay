import { CARS, CAR_LENGTH, CAR_WIDTH, CHECKPOINTS, CHECKPOINT_BONUS, MAX_UPGRADE_LEVEL, PHYSICS, START_TIME, TRACK_LENGTH, type UpgradeId } from '@/game/config'
import { clamp } from '@/game/rng'
import { halfWidthAt, sampleTrack, buildTrack, type Track, type TrackPoint } from '@/game/track'
import { buildPickups, buildTraffic, type Pickup, type TrafficCar } from '@/game/traffic'

export type Upgrades = Record<UpgradeId, number>
export const NO_UPGRADES: Upgrades = { speed: 0, handling: 0, acceleration: 0, nitro: 0 }

export interface CarStats {
  topSpeed: number
  accel: number
  handling: number
  nitroSpeed: number
  nitroUse: number
}

export function carStats(carId: string, upgrades: Upgrades): CarStats {
  const car = CARS.find((candidate) => candidate.id === carId) ?? CARS[0]
  const level = (id: UpgradeId) => clamp(Math.floor(upgrades[id] ?? 0), 0, MAX_UPGRADE_LEVEL)
  return {
    topSpeed: car.topSpeed * (1 + 0.04 * level('speed')),
    accel: car.accel * (1 + 0.07 * level('acceleration')),
    handling: car.handling * (1 + 0.06 * level('handling')),
    nitroSpeed: PHYSICS.nitroSpeedBoost + 0.025 * level('nitro'),
    nitroUse: PHYSICS.nitroUsePerSecond / (1 + 0.12 * level('nitro')),
  }
}

export interface Input {
  /** -1 (left) to 1 (right). */
  steer: number
  brake: boolean
  nitro: boolean
}
export const NO_INPUT: Input = { steer: 0, brake: false, nitro: false }

export type SimEvent =
  | { type: 'crash'; strength: number }
  | { type: 'scrape' }
  | { type: 'pickup' }
  | { type: 'checkpoint'; index: number; bonus: number }
  | { type: 'finish' }
  | { type: 'timeup' }

export interface CarState {
  /** Distance along the route (m). */
  s: number
  /** Sideways offset from the road centre (m), positive to the right. */
  d: number
  /** Speed along the route (m/s). */
  v: number
  steer: number
  slip: number
  yaw: number
  drifting: boolean
  boosting: boolean
  nitro: number
  invulnerable: number
  wall: boolean
}

export type RaceStatus = 'ready' | 'running' | 'won' | 'lost'

export interface RaceResult {
  won: boolean
  time: number
  distance: number
  topSpeed: number
  crashes: number
  checkpoints: number
}

const STEP = 1 / 60

/**
 * The whole race, with no graphics in it: the car, the traffic, the pickups, checkpoints and the clock. It is
 * stepped with a fixed time step so it behaves the same on every device, and it can be run without a screen.
 */
export class RaceSim {
  readonly track: Track
  stats: CarStats
  traffic: TrafficCar[] = []
  pickups: Pickup[] = []
  car!: CarState
  status: RaceStatus = 'ready'
  elapsed = 0
  timeLeft = START_TIME
  checkpointsPassed = 0
  crashes = 0
  topSpeed = 0
  private events: SimEvent[] = []
  private accumulator = 0
  private point: TrackPoint = { x: 0, y: 0, z: 0, heading: 0, curvature: 0 }

  constructor(stats: CarStats, track: Track = buildTrack()) {
    this.track = track
    this.stats = stats
    this.reset(stats)
  }

  reset(stats: CarStats = this.stats): void {
    this.stats = stats
    this.traffic = buildTraffic()
    this.pickups = buildPickups()
    this.car = { s: 0, d: 0, v: 0, steer: 0, slip: 0, yaw: 0, drifting: false, boosting: false, nitro: PHYSICS.nitroStart, invulnerable: 0, wall: false }
    this.status = 'ready'
    this.elapsed = 0
    this.timeLeft = START_TIME
    this.checkpointsPassed = 0
    this.crashes = 0
    this.topSpeed = 0
    this.events = []
    this.accumulator = 0
  }

  start(): void {
    if (this.status === 'ready') this.status = 'running'
  }

  /** What happened since the last call (crashes, pickups, checkpoints), for sound and effects. */
  drainEvents(): SimEvent[] {
    const out = this.events
    this.events = []
    return out
  }

  /** Real elapsed time goes in; the race advances in fixed steps. Returns how many steps ran. */
  advance(dt: number, input: Input): number {
    this.accumulator += Math.min(dt, 0.1)
    let steps = 0
    while (this.accumulator >= STEP) {
      this.step(STEP, input)
      this.accumulator -= STEP
      steps += 1
    }
    return steps
  }

  progress(): number {
    return clamp(this.car.s / TRACK_LENGTH, 0, 1)
  }

  result(): RaceResult {
    return { won: this.status === 'won', time: this.elapsed, distance: Math.min(this.car.s, TRACK_LENGTH), topSpeed: this.topSpeed, crashes: this.crashes, checkpoints: this.checkpointsPassed }
  }

  step(dt: number, input: Input): void {
    if (this.status !== 'running') return
    const car = this.car
    const stats = this.stats
    this.elapsed += dt
    this.timeLeft -= dt

    // Speed
    const brake = input.brake
    car.boosting = input.nitro && !brake && car.nitro > 0
    if (car.boosting) car.nitro = Math.max(0, car.nitro - stats.nitroUse * dt)
    const vmax = stats.topSpeed * (car.boosting ? stats.nitroSpeed : 1)
    const accel = stats.accel * (car.boosting ? PHYSICS.nitroAccelBoost : 1)
    const wantsDrift = brake && Math.abs(car.steer) > 0.35 && car.v > PHYSICS.driftMinSpeed
    car.drifting = wantsDrift
    if (brake) car.v -= (wantsDrift ? 15 : PHYSICS.brakeDecel) * dt
    else if (car.v < vmax) car.v += accel * (1 - Math.pow(car.v / vmax, 2) * 0.6) * dt
    if (car.v > vmax) car.v -= (car.v - vmax) * PHYSICS.coastDrag * dt
    car.v = Math.max(0, car.v)
    if (car.drifting) car.nitro = Math.min(100, car.nitro + PHYSICS.nitroDriftGain * dt)

    // Steering and sliding
    car.steer += (clamp(input.steer, -1, 1) - car.steer) * clamp(dt * PHYSICS.steerSmoothing, 0, 1)
    const grip = car.drifting ? PHYSICS.driftGrip : PHYSICS.slipGrip * stats.handling
    const curvature = sampleTrack(this.track, car.s, this.point).curvature
    car.slip += -curvature * car.v * car.v * (PHYSICS.curveGripFactor / stats.handling) * dt
    if (car.drifting) car.slip += car.steer * 15 * dt
    car.slip -= car.slip * grip * dt
    const authority = PHYSICS.steerSpeed * stats.handling * clamp(car.v / 12, 0, 1) * (0.6 + 0.4 * clamp(car.v / 35, 0, 1))
    const sideways = car.steer * authority + car.slip
    car.d += sideways * dt
    const yawTarget = car.steer * 0.17 + (car.drifting ? car.steer * 0.5 : 0) + clamp(car.slip * 0.03, -0.25, 0.25)
    car.yaw += (yawTarget - car.yaw) * clamp(dt * 8, 0, 1)

    car.s += car.v * dt
    this.topSpeed = Math.max(this.topSpeed, car.v)
    car.invulnerable = Math.max(0, car.invulnerable - dt)

    this.hitWalls(dt, sideways)
    this.hitTraffic(dt)
    this.collect()
    this.passCheckpoints()

    for (const other of this.traffic) other.s += other.speed * dt

    if (car.s >= TRACK_LENGTH) {
      this.status = 'won'
      this.events.push({ type: 'finish' })
    } else if (this.timeLeft <= 0) {
      this.timeLeft = 0
      this.status = 'lost'
      this.events.push({ type: 'timeup' })
    }
  }

  private hitWalls(dt: number, sideways: number): void {
    const car = this.car
    const limit = halfWidthAt(car.s) - CAR_WIDTH / 2 - 0.2
    if (Math.abs(car.d) <= limit) {
      car.wall = false
      return
    }
    const side = Math.sign(car.d)
    const impact = Math.max(0, sideways * side)
    car.d = side * limit
    car.slip = -car.slip * 0.3
    car.v = Math.max(0, car.v - PHYSICS.wallSpeedLoss * dt * (0.4 + car.v / 40))
    if (!car.wall) {
      car.wall = true
      if (impact > 5 && car.invulnerable <= 0) {
        car.v *= 0.82
        this.crashes += 1
        car.invulnerable = 0.6
        this.events.push({ type: 'crash', strength: clamp(impact / 12, 0.2, 1) })
      } else this.events.push({ type: 'scrape' })
    }
  }

  private hitTraffic(_dt: number): void {
    const car = this.car
    if (car.invulnerable > 0) return
    for (const other of this.traffic) {
      const gapS = Math.abs(other.s - car.s)
      if (gapS > 12) continue
      const overlapS = gapS < (CAR_LENGTH + other.length) / 2
      const overlapD = Math.abs(other.d - car.d) < (CAR_WIDTH + other.width) / 2 - 0.08
      if (!overlapS || !overlapD) continue
      // Traffic behind you never hits you: it fades through, so one crash cannot start a chain of them.
      if (other.s < car.s - 1) continue
      const closing = Math.max(0, car.v - other.speed)
      car.v = Math.min(car.v * PHYSICS.crashSpeedKeep, other.speed * 0.9)
      // Shove sideways, away from the other car.
      const away = Math.sign(car.d - other.d) || 1
      car.d += away * 0.9
      car.slip = away * 3.5
      car.invulnerable = PHYSICS.crashInvulnerable
      this.crashes += 1
      this.events.push({ type: 'crash', strength: clamp(0.35 + closing / 40, 0.35, 1) })
      return
    }
  }

  private collect(): void {
    const car = this.car
    for (const pickup of this.pickups) {
      if (pickup.taken || Math.abs(pickup.s - car.s) > 3) continue
      if (Math.abs(pickup.d - car.d) < 1.9) {
        pickup.taken = true
        car.nitro = Math.min(100, car.nitro + PHYSICS.nitroPickup)
        this.events.push({ type: 'pickup' })
      }
    }
  }

  private passCheckpoints(): void {
    const next = CHECKPOINTS[this.checkpointsPassed]
    if (next !== undefined && this.car.s >= next) {
      this.timeLeft += CHECKPOINT_BONUS
      this.events.push({ type: 'checkpoint', index: this.checkpointsPassed, bonus: CHECKPOINT_BONUS })
      this.checkpointsPassed += 1
    }
  }
}
